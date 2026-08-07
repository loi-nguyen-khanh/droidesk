import fs from 'fs';
import path from 'path';
import os from 'os';
import http from 'http';
import { URL } from 'url';
import { google } from 'googleapis';
import { shell, BrowserWindow } from 'electron';

export interface DriveAuthConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  tokens?: any;
}

export interface DriveUploadProgress {
  currentFile: string;
  bytesUploaded: number;
  totalBytes: number;
  percentage: number;
  status: 'uploading' | 'completed' | 'error';
}

export function extractDriveFolderId(input?: string): string | null {
  if (!input || !input.trim()) return null;
  const str = input.trim();
  const urlMatch = str.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  if (/^[a-zA-Z0-9_-]{10,}$/.test(str)) {
    return str;
  }
  return null;
}

export class DriveService {
  private configPath: string;
  private authConfig: DriveAuthConfig = {};
  private oauth2Client: any = null;
  private server: http.Server | null = null;
  private readonly DEFAULT_REDIRECT_PORT = 8585;

  constructor() {
    const configDir = path.join(os.homedir(), '.config', 'droiddesk');
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }
    this.configPath = path.join(configDir, 'drive_credentials.json');
    this.loadAuthConfig();
  }

  private loadAuthConfig() {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf-8');
        this.authConfig = JSON.parse(raw);
        this.initOAuthClient();
      }
    } catch (e) {
      console.error('[DriveService] Failed to load auth config:', e);
      this.authConfig = {};
    }
  }

  private saveAuthConfig() {
    try {
      fs.writeFileSync(this.configPath, JSON.stringify(this.authConfig, null, 2), 'utf-8');
    } catch (e) {
      console.error('[DriveService] Failed to save auth config:', e);
    }
  }

  private initOAuthClient() {
    const clientId = this.authConfig.clientId;
    const clientSecret = this.authConfig.clientSecret;
    const redirectUri = `http://localhost:${this.DEFAULT_REDIRECT_PORT}/oauth2callback`;

    if (clientId && clientSecret) {
      this.oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
      if (this.authConfig.tokens) {
        this.oauth2Client.setCredentials(this.authConfig.tokens);

        // Auto-save refreshed tokens
        this.oauth2Client.on('tokens', (tokens: any) => {
          this.authConfig.tokens = { ...this.authConfig.tokens, ...tokens };
          this.saveAuthConfig();
        });
      }
    }
  }

  public getStatus(): { isAuthenticated: boolean; hasClientSecret: boolean; userEmail?: string } {
    const hasClientSecret = !!(this.authConfig.clientId && this.authConfig.clientSecret);
    const isAuthenticated = !!(hasClientSecret && this.authConfig.tokens && this.authConfig.tokens.access_token);
    return {
      hasClientSecret,
      isAuthenticated
    };
  }

  public saveClientCredentials(clientId: string, clientSecret: string) {
    this.authConfig.clientId = clientId.trim();
    this.authConfig.clientSecret = clientSecret.trim();
    this.saveAuthConfig();
    this.initOAuthClient();
  }

  public async startAuthFlow(window?: BrowserWindow): Promise<{ authUrl: string }> {
    if (!this.authConfig.clientId || !this.authConfig.clientSecret) {
      throw new Error('Google OAuth Client ID & Secret must be configured first.');
    }

    this.initOAuthClient();

    const authUrl = this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/drive.metadata.readonly'
      ]
    });

    // Start local server to listen for OAuth2 callback
    this.stopAuthServer();
    this.server = http.createServer(async (req, res) => {
      try {
        if (!req.url) return;
        const reqUrl = new URL(req.url, `http://localhost:${this.DEFAULT_REDIRECT_PORT}`);
        if (reqUrl.pathname === '/oauth2callback') {
          const code = reqUrl.searchParams.get('code');
          if (code) {
            const { tokens } = await this.oauth2Client.getToken(code);
            this.authConfig.tokens = tokens;
            this.oauth2Client.setCredentials(tokens);
            this.saveAuthConfig();

            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`
              <div style="font-family: system-ui, sans-serif; text-align: center; padding: 40px; background: #18181b; color: #fff; height: 100vh;">
                <h1 style="color: #22c55e;">Authentication Successful!</h1>
                <p>DroidDesk has been connected to your Google Drive.</p>
                <p style="color: #a1a1aa;">You can close this tab and return to DroidDesk.</p>
              </div>
            `);

            if (window && !window.isDestroyed()) {
              window.webContents.send('drive-auth-success', this.getStatus());
            }
          } else {
            res.writeHead(400);
            res.end('Missing code parameter');
          }
        }
      } catch (err: any) {
        console.error('[DriveService] Callback error:', err);
        res.writeHead(500);
        res.end(`Auth error: ${err.message}`);
      } finally {
        setTimeout(() => this.stopAuthServer(), 2000);
      }
    });

    this.server.listen(this.DEFAULT_REDIRECT_PORT);
    shell.openExternal(authUrl);

    return { authUrl };
  }

  private stopAuthServer() {
    if (this.server) {
      try {
        this.server.close();
      } catch (e) {}
      this.server = null;
    }
  }

  public logout() {
    delete this.authConfig.tokens;
    this.saveAuthConfig();
  }

  /**
   * Upload an entire local session folder to Google Drive
   */
  public async uploadFolder(
    localFolderPath: string,
    targetFolderName: string,
    parentDriveFolderUrlOrId?: string,
    onProgress?: (progress: DriveUploadProgress) => void
  ): Promise<{ success: boolean; shareUrl?: string; folderId?: string; error?: string }> {
    if (!this.oauth2Client || !this.authConfig.tokens) {
      return { success: false, error: 'Not authenticated with Google Drive' };
    }

    try {
      const drive = google.drive({ version: 'v3', auth: this.oauth2Client });
      const parentFolderId = extractDriveFolderId(parentDriveFolderUrlOrId);

      // 1. Create Folder on Google Drive
      const folderMetadata: any = {
        name: targetFolderName || path.basename(localFolderPath),
        mimeType: 'application/vnd.google-apps.folder'
      };
      if (parentFolderId) {
        folderMetadata.parents = [parentFolderId];
      }

      const folderRes = await drive.files.create({
        requestBody: folderMetadata,
        fields: 'id, webViewLink'
      });

      const folderId = folderRes.data.id;
      if (!folderId) {
        throw new Error('Failed to create folder on Google Drive');
      }

      // 2. Set Public Read Permission on Folder ("anyone with link can view")
      try {
        await drive.permissions.create({
          fileId: folderId,
          requestBody: {
            role: 'reader',
            type: 'anyone'
          }
        });
      } catch (permErr) {
        console.warn('[DriveService] Could not set public permission:', permErr);
      }

      // Re-fetch folder webViewLink after setting permission
      const updatedFolder = await drive.files.get({
        fileId: folderId,
        fields: 'id, webViewLink'
      });
      const shareUrl = updatedFolder.data.webViewLink || `https://drive.google.com/drive/folders/${folderId}`;

      // 3. Upload all files inside local folder
      const files = fs.readdirSync(localFolderPath);
      const validFiles = files.filter(f => !f.startsWith('.'));

      let totalUploadedBytes = 0;
      const totalFolderSize = validFiles.reduce((acc, file) => {
        const filePath = path.join(localFolderPath, file);
        return acc + (fs.existsSync(filePath) ? fs.statSync(filePath).size : 0);
      }, 0);

      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        const filePath = path.join(localFolderPath, file);
        const fileSize = fs.statSync(filePath).size;

        let mimeType = 'application/octet-stream';
        if (file.endsWith('.mp4')) mimeType = 'video/mp4';
        else if (file.endsWith('.aac')) mimeType = 'audio/aac';
        else if (file.endsWith('.logcat')) mimeType = 'text/plain';
        else if (file.endsWith('.gz')) mimeType = 'application/gzip';
        else if (file.endsWith('.json')) mimeType = 'application/json';

        const fileMetadata = {
          name: file,
          parents: [folderId]
        };

        const media = {
          mimeType,
          body: fs.createReadStream(filePath)
        };

        // Notify progress start of file
        if (onProgress) {
          onProgress({
            currentFile: file,
            bytesUploaded: totalUploadedBytes,
            totalBytes: totalFolderSize,
            percentage: totalFolderSize > 0 ? Math.round((totalUploadedBytes / totalFolderSize) * 100) : 0,
            status: 'uploading'
          });
        }

        await drive.files.create({
          requestBody: fileMetadata,
          media,
          fields: 'id'
        });

        totalUploadedBytes += fileSize;
        if (onProgress) {
          onProgress({
            currentFile: file,
            bytesUploaded: totalUploadedBytes,
            totalBytes: totalFolderSize,
            percentage: totalFolderSize > 0 ? Math.round((totalUploadedBytes / totalFolderSize) * 100) : 100,
            status: i === validFiles.length - 1 ? 'completed' : 'uploading'
          });
        }
      }

      return {
        success: true,
        folderId,
        shareUrl
      };
    } catch (err: any) {
      console.error('[DriveService] Upload error:', err);
      return {
        success: false,
        error: err.message || 'Failed to upload to Google Drive'
      };
    }
  }
}
