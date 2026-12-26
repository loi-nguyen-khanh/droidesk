//! Google Drive uploads over the REST API, with the OAuth "installed app" flow.

use crate::process::home;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use url::Url;

const REDIRECT_PORT: u16 = 8585;
const REDIRECT_URI: &str = "http://localhost:8585/oauth2callback";
const SCOPES: &str =
    "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.metadata.readonly";
const AUTH_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const PROGRESS_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub is_authenticated: bool,
    pub has_client_secret: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub current_file: String,
    pub bytes_uploaded: u64,
    pub total_bytes: u64,
    pub percentage: u64,
    pub status: &'static str,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UploadResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub share_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone)]
pub struct Drive(Arc<Inner>);

struct Inner {
    path: PathBuf,
    api: String,
    token_url: String,
    /// The credentials file as JSON, in the format the Electron version wrote.
    config: Mutex<Map<String, Value>>,
    /// Incremented for every sign-in attempt; a listener stops when it is no longer current.
    attempt: AtomicU64,
    http: ureq::Agent,
}

impl Drive {
    pub fn new() -> Self {
        Self::with(
            home().join(".config/droiddesk/drive_credentials.json"),
            "https://www.googleapis.com",
            "https://oauth2.googleapis.com/token",
        )
    }

    fn with(path: PathBuf, api: &str, token_url: &str) -> Self {
        let config = fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let http = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(30)))
            .build()
            .into();
        Self(Arc::new(Inner {
            path,
            api: api.into(),
            token_url: token_url.into(),
            config: Mutex::new(config),
            attempt: AtomicU64::new(0),
            http,
        }))
    }

    pub fn status(&self) -> Status {
        let config = self.0.config.lock().unwrap();
        let has = |v: Option<&Value>| v.and_then(Value::as_str).is_some_and(|s| !s.is_empty());
        let has_client_secret = has(config.get("clientId")) && has(config.get("clientSecret"));
        let is_authenticated = has_client_secret && has(config.get("tokens").and_then(|t| t.get("access_token")));
        Status { is_authenticated, has_client_secret }
    }

    pub fn save_credentials(&self, client_id: &str, client_secret: &str) -> Result<(), String> {
        self.update(|c| {
            c.insert("clientId".into(), client_id.trim().into());
            c.insert("clientSecret".into(), client_secret.trim().into());
        })
    }

    pub fn logout(&self) -> Result<(), String> {
        self.update(|c| {
            c.remove("tokens");
        })
    }

    fn update(&self, change: impl FnOnce(&mut Map<String, Value>)) -> Result<(), String> {
        let mut config = self.0.config.lock().unwrap();
        change(&mut config);
        let write = || -> io::Result<()> {
            if let Some(dir) = self.0.path.parent() {
                fs::create_dir_all(dir)?;
            }
            let mut options = File::options();
            options.write(true).create(true).truncate(true).mode(0o600);
            options.open(&self.0.path)?.write_all(&serde_json::to_vec_pretty(&*config)?)
        };
        write().map_err(|e| format!("Cannot save Drive credentials: {e}"))
    }

    fn client(&self) -> Result<(String, String), String> {
        let config = self.0.config.lock().unwrap();
        let get = |k: &str| config.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from);
        get("clientId")
            .zip(get("clientSecret"))
            .ok_or_else(|| "Google OAuth Client ID & Secret must be configured first.".into())
    }

    /// Starts listening for the OAuth redirect and returns the consent page URL.
    pub fn start_auth(&self, on_success: impl FnOnce(Status) + Send + 'static) -> Result<String, String> {
        let (client_id, _) = self.client()?;
        let attempt = self.0.attempt.fetch_add(1, Ordering::SeqCst) + 1;
        let listener = bind_redirect_port()?;
        let state = random_token().map_err(|e| e.to_string())?;
        let auth_url = Url::parse_with_params(
            "https://accounts.google.com/o/oauth2/v2/auth",
            &[
                ("access_type", "offline"),
                ("prompt", "consent"),
                ("scope", SCOPES),
                ("response_type", "code"),
                ("client_id", &client_id),
                ("redirect_uri", REDIRECT_URI),
                ("state", &state),
            ],
        )
        .map_err(|e| e.to_string())?;

        let drive = self.clone();
        std::thread::spawn(move || {
            let deadline = Instant::now() + AUTH_TIMEOUT;
            while drive.0.attempt.load(Ordering::SeqCst) == attempt && Instant::now() < deadline {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if drive.handle_redirect(stream, &state).unwrap_or(false) {
                            on_success(drive.status());
                            return;
                        }
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(100)),
                }
            }
        });
        Ok(auth_url.into())
    }

    /// Answers one browser request; true once sign-in is complete.
    fn handle_redirect(&self, mut stream: TcpStream, state: &str) -> io::Result<bool> {
        stream.set_nonblocking(false)?;
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        let mut request = String::new();
        BufReader::new((&stream).take(16 * 1024)).read_line(&mut request)?;
        let target = request.split_whitespace().nth(1).unwrap_or("/");
        let url = Url::parse("http://localhost").and_then(|u| u.join(target)).map_err(io::Error::other)?;
        if url.path() != "/oauth2callback" {
            respond(&mut stream, "404 Not Found", "Not found")?;
            return Ok(false);
        }
        let param = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
        if param("state").as_deref() != Some(state) {
            respond(&mut stream, "400 Bad Request", "This sign-in link has expired. Start again from DroidDesk.")?;
            return Ok(false);
        }
        let Some(code) = param("code") else {
            respond(&mut stream, "400 Bad Request", "Google did not authorize access. Try again from DroidDesk.")?;
            return Ok(false);
        };
        match self.request_tokens(&[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", REDIRECT_URI),
        ]) {
            Ok(_) => {
                respond(&mut stream, "200 OK", SUCCESS_PAGE)?;
                Ok(true)
            }
            Err(e) => {
                eprintln!("Drive sign-in: {e}");
                respond(&mut stream, "500 Internal Server Error", "Sign-in failed. Try again from DroidDesk.")?;
                Ok(false)
            }
        }
    }

    /// Calls the token endpoint and merges the response into the stored tokens.
    fn request_tokens(&self, params: &[(&str, &str)]) -> Result<String, String> {
        let (id, secret) = self.client()?;
        let mut form = vec![("client_id", id.as_str()), ("client_secret", secret.as_str())];
        form.extend_from_slice(params);
        let mut tokens = read_json(self.0.http.post(&self.0.token_url).send_form(form))?;
        let access = tokens["access_token"].as_str().ok_or("Google returned no access token")?.to_string();
        let expires_in = tokens["expires_in"].as_i64().unwrap_or(3600);
        let fields = tokens.as_object_mut().expect("indexed as an object above");
        fields.remove("expires_in");
        fields.insert("expiry_date".into(), (chrono::Utc::now().timestamp_millis() + expires_in * 1000).into());
        let fields = std::mem::take(fields);
        self.update(|c| match c.get_mut("tokens").and_then(Value::as_object_mut) {
            Some(existing) => existing.extend(fields),
            None => drop(c.insert("tokens".into(), fields.into())),
        })?;
        Ok(access)
    }

    /// A bearer header that stays valid for at least another minute.
    fn bearer(&self) -> Result<String, String> {
        let tokens = self.0.config.lock().unwrap().get("tokens").cloned();
        let tokens = tokens.ok_or("Not authenticated with Google Drive")?;
        let expiry = tokens["expiry_date"].as_i64().unwrap_or(0);
        let token = match (tokens["access_token"].as_str(), tokens["refresh_token"].as_str()) {
            (Some(access), _) if expiry > chrono::Utc::now().timestamp_millis() + 60_000 => access.to_string(),
            (_, Some(refresh)) => {
                self.request_tokens(&[("grant_type", "refresh_token"), ("refresh_token", refresh)])?
            }
            _ => return Err("Google Drive session expired. Log out and authorize again.".into()),
        };
        Ok(format!("Bearer {token}"))
    }

    pub fn upload_folder(
        &self,
        folder: &Path,
        name: &str,
        parent: Option<&str>,
        on_progress: impl Fn(Progress),
    ) -> UploadResult {
        match self.try_upload(folder, name, parent, on_progress) {
            Ok((folder_id, share_url)) => {
                UploadResult { success: true, share_url: Some(share_url), folder_id: Some(folder_id), error: None }
            }
            Err(e) => UploadResult { error: Some(e), ..UploadResult::default() },
        }
    }

    fn try_upload(
        &self,
        folder: &Path,
        name: &str,
        parent: Option<&str>,
        on_progress: impl Fn(Progress),
    ) -> Result<(String, String), String> {
        let Inner { api, http, .. } = &*self.0;
        let mut files = Vec::new();
        for entry in fs::read_dir(folder).map_err(|e| format!("{}: {e}", folder.display()))?.flatten() {
            let (file_name, meta) = (entry.file_name().to_string_lossy().into_owned(), entry.metadata());
            if let Some(meta) = meta.ok().filter(|m| m.is_file() && !file_name.starts_with('.')) {
                files.push((entry.path(), file_name, meta.len()));
            }
        }
        files.sort();
        let total: u64 = files.iter().map(|f| f.2).sum();

        let name = if name.is_empty() { folder.file_name().unwrap_or_default().to_string_lossy() } else { name.into() };
        let mut metadata = json!({ "name": name, "mimeType": "application/vnd.google-apps.folder" });
        if let Some(parent) = parent.and_then(folder_id) {
            metadata["parents"] = json!([parent]);
        }
        let created = read_json(
            http.post(format!("{api}/drive/v3/files?fields=id,webViewLink"))
                .header("Authorization", self.bearer()?)
                .send_json(&metadata),
        )?;
        let id = created["id"].as_str().ok_or("Failed to create folder on Google Drive")?.to_string();

        // Anyone with the link can view. Some organizations forbid this; the upload still goes ahead.
        let shared = http
            .post(format!("{api}/drive/v3/files/{id}/permissions"))
            .header("Authorization", self.bearer()?)
            .send_json(json!({ "role": "reader", "type": "anyone" }));
        if let Err(e) = read_json(shared) {
            eprintln!("could not share the Drive folder: {e}");
        }

        let mut done = 0;
        for (i, (path, file_name, size)) in files.iter().enumerate() {
            let report = |sent: u64, status| {
                on_progress(Progress {
                    current_file: file_name.clone(),
                    bytes_uploaded: sent,
                    total_bytes: total,
                    percentage: (sent * 100).checked_div(total).unwrap_or(100),
                    status,
                })
            };
            report(done, "uploading");
            let session = http
                .post(format!("{api}/upload/drive/v3/files?uploadType=resumable&fields=id"))
                .header("Authorization", self.bearer()?)
                .header("X-Upload-Content-Type", mime_type(file_name))
                .header("X-Upload-Content-Length", size.to_string())
                .send_json(json!({ "name": file_name, "parents": [id] }))
                .map_err(|e| e.to_string())?;
            let location = session.headers().get("location").and_then(|v| v.to_str().ok()).map(String::from);
            read_json(Ok(session))?;
            let location = location.ok_or("Google Drive did not start the upload")?;

            let file = File::open(path).map_err(|e| format!("{file_name}: {e}"))?;
            let mut body = Counting {
                inner: file.take(*size),
                sent: 0,
                last: Instant::now(),
                report: |sent| report(done + sent, "uploading"),
            };
            read_json(
                http.put(&location)
                    .header("Content-Type", mime_type(file_name))
                    .header("Content-Length", size.to_string())
                    .send(ureq::SendBody::from_reader(&mut body)),
            )?;
            done += size;
            report(done, if i + 1 == files.len() { "completed" } else { "uploading" });
        }

        let link = created["webViewLink"].as_str().map(String::from);
        let link = link.unwrap_or_else(|| format!("https://drive.google.com/drive/folders/{id}"));
        Ok((id, link))
    }
}

struct Counting<R, F> {
    inner: R,
    sent: u64,
    last: Instant,
    report: F,
}

impl<R: Read, F: Fn(u64)> Read for Counting<R, F> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.sent += n as u64;
        if self.last.elapsed() >= PROGRESS_INTERVAL {
            self.last = Instant::now();
            (self.report)(self.sent);
        }
        Ok(n)
    }
}

/// Parses a response body, turning HTTP errors into Google's own message.
fn read_json(response: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Result<Value, String> {
    let mut response = response.map_err(|e| e.to_string())?;
    let status = response.status();
    let text = response.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let body: Value = serde_json::from_str(&text).unwrap_or_default();
    if status.is_success() {
        return Ok(body);
    }
    let message = [&body["error"]["message"], &body["error_description"], &body["error"]];
    let message = message.iter().find_map(|v| v.as_str()).unwrap_or("Google Drive request failed");
    Err(format!("{message} (HTTP {})", status.as_u16()))
}

fn bind_redirect_port() -> Result<TcpListener, String> {
    // A previous attempt's listener notices it was replaced within 100ms.
    let mut last = None;
    for _ in 0..20 {
        match TcpListener::bind(("127.0.0.1", REDIRECT_PORT)).and_then(|l| l.set_nonblocking(true).map(|_| l)) {
            Ok(listener) => return Ok(listener),
            Err(e) => last = Some(e),
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Err(format!("Port {REDIRECT_PORT} is not available: {}", last.expect("loop ran")))
}

fn random_token() -> io::Result<String> {
    let mut bytes = [0u8; 16];
    File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

const SUCCESS_PAGE: &str = r#"<body style="font-family: system-ui, sans-serif; text-align: center; padding: 40px; background: #18181b; color: #fff;">
<h1 style="color: #22c55e;">Authentication Successful!</h1>
<p>DroidDesk has been connected to your Google Drive.</p>
<p style="color: #a1a1aa;">You can close this tab and return to DroidDesk.</p>
</body>"#;

/// Accepts a Drive folder link or a bare folder id.
fn folder_id(input: &str) -> Option<String> {
    let is_id = |c: &char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-');
    let input = input.trim();
    if let Some((_, rest)) = input.split_once("folders/") {
        let id: String = rest.chars().take_while(is_id).collect();
        if !id.is_empty() {
            return Some(id);
        }
    }
    (input.len() >= 10 && input.chars().all(|c| is_id(&c))).then(|| input.to_string())
}

fn mime_type(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("mp4") => "video/mp4",
        Some("aac") => "audio/aac",
        Some("logcat") => "text/plain",
        Some("gz") => "application/gzip",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_folder_id() {
        assert_eq!(folder_id("https://drive.google.com/drive/folders/1AbC_d-9?usp=x").as_deref(), Some("1AbC_d-9"));
        assert_eq!(folder_id(" 1234567890ab ").as_deref(), Some("1234567890ab"));
        assert_eq!(folder_id("short"), None);
        assert_eq!(folder_id(""), None);
    }

    type Log = Arc<Mutex<Vec<(String, Vec<u8>)>>>;

    /// Minimal stand-in for Google: records requests and answers the endpoints used above.
    fn fake_google() -> (String, Log) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let log = Log::default();
        let (server_log, server_base) = (log.clone(), base.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let (mut head, mut len) = (String::new(), 0usize);
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap() <= 2 {
                        break;
                    }
                    if let Some(v) = line.to_lowercase().strip_prefix("content-length:") {
                        len = v.trim().parse().unwrap();
                    }
                    head.push_str(&line);
                }
                let mut body = vec![0; len];
                reader.read_exact(&mut body).unwrap();
                let first = head.lines().next().unwrap_or("").to_string();
                let auth_ok = head.to_lowercase().contains("authorization: bearer fresh");
                let (status, extra, reply) = if first.contains("/token") {
                    ("200 OK", String::new(), r#"{"access_token":"fresh","expires_in":3600}"#)
                } else if first.starts_with("PUT") {
                    ("200 OK", String::new(), r#"{"id":"file"}"#)
                } else if !auth_ok {
                    ("401 Unauthorized", String::new(), r#"{"error":{"message":"bad token"}}"#)
                } else if first.contains("/permissions") {
                    ("403 Forbidden", String::new(), r#"{"error":{"message":"policy"}}"#)
                } else if first.contains("/upload/") {
                    ("200 OK", format!("Location: {server_base}/session\r\n"), "")
                } else {
                    ("200 OK", String::new(), r#"{"id":"folder1","webViewLink":"https://drive/folder1"}"#)
                };
                server_log.lock().unwrap().push((first, body));
                let len = reply.len();
                write!(stream, "HTTP/1.1 {status}\r\n{extra}Content-Length: {len}\r\nConnection: close\r\n\r\n{reply}")
                    .unwrap();
            }
        });
        (base, log)
    }

    #[test]
    fn uploads_a_folder_after_refreshing_an_expired_token() {
        let (base, log) = fake_google();
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("cfg/creds.json");
        fs::create_dir(dir.path().join("cfg")).unwrap();
        fs::write(&config, r#"{"clientId":"i","clientSecret":"s","tokens":{"access_token":"old","refresh_token":"r","expiry_date":1}}"#).unwrap();
        let session = dir.path().join("session");
        fs::create_dir(&session).unwrap();
        let video = vec![7u8; 3_000_000];
        fs::write(session.join("video.mp4"), &video).unwrap();
        fs::write(session.join("logcat.logcat.gz"), b"log").unwrap();
        fs::write(session.join(".DS_Store"), b"no").unwrap();

        let drive = Drive::with(config.clone(), &base, &format!("{base}/token"));
        let progress = Mutex::new(vec![]);
        let result = drive.upload_folder(&session, "My session", Some("https://x/folders/PARENT"), |p| {
            progress.lock().unwrap().push(p)
        });

        assert!(result.success, "{result:?}");
        assert_eq!(result.share_url.as_deref(), Some("https://drive/folder1"));
        let log = log.lock().unwrap();
        let puts: Vec<_> = log.iter().filter(|r| r.0.starts_with("PUT")).map(|r| &r.1).collect();
        assert_eq!(puts, [&b"log".to_vec(), &video]);
        let folder = log.iter().find(|r| r.0.contains("/drive/v3/files?fields")).unwrap();
        let folder: Value = serde_json::from_slice(&folder.1).unwrap();
        assert_eq!((&folder["name"], &folder["parents"][0]), (&json!("My session"), &json!("PARENT")));
        let last = progress.lock().unwrap().last().cloned().unwrap();
        assert_eq!((last.percentage, last.status, last.bytes_uploaded), (100, "completed", 3_000_003));
        let saved: Value = serde_json::from_slice(&fs::read(config).unwrap()).unwrap();
        assert_eq!(
            (&saved["tokens"]["access_token"], &saved["tokens"]["refresh_token"]),
            (&json!("fresh"), &json!("r"))
        );
    }

    #[test]
    fn sign_in_checks_state_and_stores_tokens() {
        let (base, _) = fake_google();
        let dir = tempfile::tempdir().unwrap();
        let drive = Drive::with(dir.path().join("creds.json"), &base, &format!("{base}/token"));
        assert!(drive.start_auth(|_| {}).is_err());
        drive.save_credentials(" id ", "secret").unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let url = Url::parse(&drive.start_auth(move |s| tx.send(s).unwrap()).unwrap()).unwrap();
        let state = url.query_pairs().find(|(k, _)| k == "state").unwrap().1.into_owned();
        let get = |q: &str| {
            let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).build().into();
            agent.get(format!("http://127.0.0.1:{REDIRECT_PORT}/{q}")).call().unwrap().status().as_u16()
        };
        assert_eq!(get("favicon.ico"), 404);
        assert_eq!(get("oauth2callback?code=c&state=wrong"), 400);
        assert_eq!(get(&format!("oauth2callback?code=c&state={state}")), 200);
        assert!(rx.recv_timeout(Duration::from_secs(5)).unwrap().is_authenticated);
        drive.logout().unwrap();
        assert_eq!(drive.status(), Status { is_authenticated: false, has_client_secret: true });
    }
}
