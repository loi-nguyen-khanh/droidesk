import React, { useState, useEffect } from 'react';
import { X, CloudUpload, Key, Lock, CheckCircle, AlertCircle, Copy, ExternalLink, RefreshCw, Folder, File, LogOut, Link2 } from 'lucide-react';

interface DriveUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  localFolderPath: string | null;
  defaultFolderName?: string;
}

export const DriveUploadModal: React.FC<DriveUploadModalProps> = ({
  isOpen,
  onClose,
  localFolderPath,
  defaultFolderName = ''
}) => {
  const [authStatus, setAuthStatus] = useState<{ isAuthenticated: boolean; hasClientSecret: boolean; userEmail?: string }>({
    isAuthenticated: false,
    hasClientSecret: false
  });

  // Auth credential inputs
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  // Upload inputs & progress
  const [targetFolderName, setTargetFolderName] = useState(defaultFolderName);
  const [parentFolderUrlOrId, setParentFolderUrlOrId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ currentFile: string; percentage: number }>({
    currentFile: '',
    percentage: 0
  });
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      checkStatus();
      setShareUrl(null);
      setError(null);
      if (localFolderPath) {
        const folderBasename = localFolderPath.split('/').pop() || defaultFolderName;
        setTargetFolderName(folderBasename);
      }
    }
  }, [isOpen, localFolderPath, defaultFolderName]);

  useEffect(() => {
    if (!isOpen) return;

    const cleanupProgress = window.electronAPI.onDriveUploadProgress((data) => {
      setProgress({
        currentFile: data.currentFile,
        percentage: data.percentage
      });
    });

    const cleanupAuth = window.electronAPI.onDriveAuthSuccess((status) => {
      setAuthStatus(status);
      setAuthLoading(false);
      setAuthMessage('Logged in successfully!');
    });

    return () => {
      cleanupProgress();
      cleanupAuth();
    };
  }, [isOpen]);

  const checkStatus = async () => {
    try {
      const status = await window.electronAPI.getDriveStatus();
      setAuthStatus(status);
    } catch (e) {
      console.error('Failed to get Drive status:', e);
    }
  };

  const handleSaveCredentials = async () => {
    if (!clientId.trim() || !clientSecret.trim()) {
      setAuthMessage('Please enter both Client ID and Client Secret.');
      return;
    }
    const res = await window.electronAPI.saveDriveClientCredentials(clientId, clientSecret);
    setAuthStatus(res);
    setAuthMessage('Saved credentials. Click "Authorize Google Drive" below.');
  };

  const handleStartAuth = async () => {
    try {
      setAuthLoading(true);
      setAuthMessage('Opening browser for Google login...');
      await window.electronAPI.startDriveAuth();
    } catch (err: any) {
      setAuthLoading(false);
      setAuthMessage(err.message || 'Failed to start Google auth');
    }
  };

  const handleLogout = async () => {
    const status = await window.electronAPI.logoutDrive();
    setAuthStatus(status);
    setAuthMessage('Logged out.');
  };

  const handleUpload = async () => {
    if (!localFolderPath) return;

    setUploading(true);
    setError(null);
    setProgress({ currentFile: 'Preparing...', percentage: 0 });

    try {
      const res = await window.electronAPI.uploadToDrive(localFolderPath, targetFolderName, parentFolderUrlOrId);
      setUploading(false);
      if (res.success && res.shareUrl) {
        setShareUrl(res.shareUrl);
      } else {
        setError(res.error || 'Upload failed');
      }
    } catch (err: any) {
      setUploading(false);
      setError(err.message || 'Error uploading to Google Drive');
    }
  };

  const handleCopyLink = () => {
    if (shareUrl) {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-[#1b1b1b] border border-[#333333] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 bg-[#222222] border-b border-[#2d2d2d] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CloudUpload className="w-5 h-5 text-blue-400" />
            <h3 className="text-sm font-semibold text-gray-100">Upload to Google Drive</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-200 hover:bg-[#333333] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 flex flex-col gap-4 text-xs text-gray-300">
          {!authStatus.isAuthenticated ? (
            /* Authentication / Credential Setup View */
            <div className="flex flex-col gap-3">
              <div className="p-3 bg-blue-950/40 border border-blue-800 rounded-lg text-blue-300 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold">Google Drive Connection Required</h4>
                  <p className="text-[11px] text-blue-300/80 mt-0.5">
                    Configure your Google OAuth Credentials to enable 1-click cloud uploads.
                  </p>
                </div>
              </div>

              {!authStatus.hasClientSecret ? (
                <div className="flex flex-col gap-3">
                  {/* Step-by-step Guide Card */}
                  <div className="p-3 bg-[#141414] border border-[#2d2d2d] rounded-lg flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-amber-400 flex items-center gap-1.5 text-xs">
                        <Key className="w-3.5 h-3.5" />
                        How to get Google OAuth Credentials:
                      </span>
                      <button
                        onClick={() => window.electronAPI.openExternalLink('https://console.cloud.google.com/apis/credentials')}
                        className="text-[11px] bg-amber-950/60 hover:bg-amber-900/80 text-amber-300 border border-amber-800 px-2 py-0.5 rounded flex items-center gap-1 font-medium transition-colors cursor-pointer"
                      >
                        <span>Open Google Console</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-gray-300 pl-0.5">
                      <li>
                        Enable{' '}
                        <button
                          onClick={() => window.electronAPI.openExternalLink('https://console.cloud.google.com/apis/library/drive.googleapis.com')}
                          className="text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          Google Drive API <ExternalLink className="w-2.5 h-2.5 inline" />
                        </button>
                      </li>
                      <li>
                        Go to{' '}
                        <button
                          onClick={() => window.electronAPI.openExternalLink('https://console.cloud.google.com/apis/credentials')}
                          className="text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          Credentials Page <ExternalLink className="w-2.5 h-2.5 inline" />
                        </button>
                        {' '}&rarr; Click <b>Create Credentials</b> &rarr; <b>OAuth client ID</b>
                      </li>
                      <li>Select Application type: <b>Web application</b> (or Desktop app)</li>
                      <li>
                        In <b>Authorized redirect URIs</b>, add exact URI:{' '}
                        <code className="bg-[#222] text-emerald-400 px-1 py-0.5 rounded text-[10px] select-all font-mono">
                          http://localhost:8585/oauth2callback
                        </code>
                      </li>
                      <li>Copy the generated <b>Client ID</b> and <b>Client Secret</b> below:</li>
                    </ol>
                  </div>

                  {/* Input Form */}
                  <div className="flex flex-col gap-2.5 p-3 bg-[#141414] border border-[#2d2d2d] rounded-lg">
                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1 font-medium">Client ID</label>
                      <input
                        type="text"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder="xxxxxx.apps.googleusercontent.com"
                        className="w-full bg-[#1e1e1e] border border-[#333] text-gray-200 text-xs px-2.5 py-1.5 rounded focus:outline-none focus:border-blue-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1 font-medium">Client Secret</label>
                      <input
                        type="password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                        placeholder="GOCSPX-xxxxxx"
                        className="w-full bg-[#1e1e1e] border border-[#333] text-gray-200 text-xs px-2.5 py-1.5 rounded focus:outline-none focus:border-blue-500 font-mono"
                      />
                    </div>

                    <button
                      onClick={handleSaveCredentials}
                      className="mt-1 w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-1.5 rounded-lg transition-colors cursor-pointer"
                    >
                      Save Credentials & Continue
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="p-3 bg-[#141414] border border-[#2d2d2d] rounded-lg flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-emerald-400" />
                      <span className="font-medium text-gray-200">OAuth Credentials Configured</span>
                    </div>
                    <button
                      onClick={() => setAuthStatus({ ...authStatus, hasClientSecret: false })}
                      className="text-[11px] text-gray-400 hover:text-gray-200 underline"
                    >
                      Edit Credentials
                    </button>
                  </div>

                  <button
                    onClick={handleStartAuth}
                    disabled={authLoading}
                    className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium py-2 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {authLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
                    <span>{authLoading ? 'Waiting for Browser Login...' : 'Authorize Google Drive'}</span>
                  </button>
                </div>
              )}

              {authMessage && (
                <p className="text-[11px] text-amber-400 text-center">{authMessage}</p>
              )}
            </div>
          ) : shareUrl ? (
            /* Success State with Share Link */
            <div className="flex flex-col items-center text-center gap-3 py-2">
              <div className="w-12 h-12 rounded-full bg-emerald-950/80 border border-emerald-700 flex items-center justify-center text-emerald-400">
                <CheckCircle className="w-7 h-7" />
              </div>
              <h4 className="text-sm font-semibold text-gray-100">Upload Completed!</h4>
              <p className="text-[11px] text-gray-400">
                Folder <span className="text-emerald-400 font-semibold">{targetFolderName}</span> has been uploaded to Google Drive.
              </p>

              {/* Share Link Box */}
              <div className="w-full bg-[#141414] border border-[#333333] p-3 rounded-lg flex flex-col gap-2">
                <span className="text-[11px] text-gray-400 text-left font-medium">Public Share Link:</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 bg-[#1e1e1e] border border-[#3d3d3d] text-emerald-400 text-xs px-2.5 py-1.5 rounded focus:outline-none font-mono truncate"
                  />
                  <button
                    onClick={handleCopyLink}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copied!' : 'Copy'}</span>
                  </button>
                  <button
                    onClick={() => window.electronAPI.openExternalLink(shareUrl)}
                    title="Open Link in External Browser"
                    className="p-1.5 bg-[#252525] hover:bg-[#333] text-gray-300 rounded border border-[#333] transition-colors shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : uploading ? (
            /* Upload Progress View */
            <div className="flex flex-col gap-4 py-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-gray-200">Uploading to Google Drive...</span>
                <span className="font-mono text-blue-400 font-medium">{progress.percentage}%</span>
              </div>

              {/* Progress Bar Container */}
              <div className="w-full bg-[#141414] border border-[#333] h-3.5 rounded-full overflow-hidden p-0.5">
                <div
                  className="bg-gradient-to-r from-blue-600 to-emerald-500 h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(progress.percentage, 3)}%` }}
                />
              </div>

              <div className="flex items-center gap-2 text-[11px] text-gray-400 bg-[#141414] px-3 py-2 rounded-lg border border-[#262626]">
                <File className="w-3.5 h-3.5 text-blue-400 shrink-0 animate-pulse" />
                <span className="truncate">{progress.currentFile || 'Uploading files...'}</span>
              </div>
            </div>
          ) : (
            /* Pre-Upload Configuration Form View */
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between p-2.5 bg-[#141414] border border-[#2d2d2d] rounded-lg">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-400" />
                  <span className="font-medium text-gray-200">Google Drive Connected</span>
                </div>
                <button
                  onClick={handleLogout}
                  className="text-[11px] text-gray-400 hover:text-red-400 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Logout</span>
                </button>
              </div>

              <div>
                <label className="text-[11px] font-medium text-gray-300 block mb-1">
                  Google Drive Folder Name:
                </label>
                <div className="relative">
                  <Folder className="w-4 h-4 text-amber-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={targetFolderName}
                    onChange={(e) => setTargetFolderName(e.target.value)}
                    placeholder="Folder Name"
                    className="w-full bg-[#141414] border border-[#333333] text-gray-100 text-xs pl-9 pr-3 py-1.5 rounded-lg focus:outline-none focus:border-blue-500 font-medium"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-gray-300 block mb-1">
                  Target Google Drive Parent Folder (URL or ID, Optional):
                </label>
                <div className="relative">
                  <Link2 className="w-4 h-4 text-blue-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={parentFolderUrlOrId}
                    onChange={(e) => setParentFolderUrlOrId(e.target.value)}
                    placeholder="https://drive.google.com/drive/folders/... or leave blank for My Drive"
                    className="w-full bg-[#141414] border border-[#333333] text-gray-100 text-xs pl-9 pr-3 py-1.5 rounded-lg focus:outline-none focus:border-blue-500 font-mono text-[11px]"
                  />
                </div>
              </div>

              {localFolderPath && (
                <div className="p-2.5 bg-[#141414] border border-[#2d2d2d] rounded-lg flex flex-col gap-1">
                  <span className="text-[10px] text-gray-500 font-mono">Local Source Path:</span>
                  <span className="text-[11px] text-gray-400 font-mono truncate">{localFolderPath}</span>
                </div>
              )}

              {error && (
                <p className="text-[11px] text-red-400 bg-red-950/40 p-2.5 rounded border border-red-800">
                  {error}
                </p>
              )}

              <button
                onClick={handleUpload}
                disabled={!targetFolderName.trim()}
                className="mt-1 w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium py-2 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>Start Upload to Drive</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
