import React, { useState, useEffect } from 'react';
import { Video, Square, Folder, CheckCircle, AlertTriangle, Mic, FileText, Settings2, ShieldCheck, ShieldAlert, ExternalLink, CloudUpload } from 'lucide-react';
import { AdbDevice, LogFormat, RecordingOptions, RecordingResult } from '../../types';
import { api } from '../api';

interface RecorderControlProps {
  device: AdbDevice | null;
  onOpenDriveUpload?: (folderPath: string) => void;
  onBusyChange: (busy: boolean) => void;
}

export const RecorderControl: React.FC<RecorderControlProps> = ({ device, onOpenDriveUpload, onBusyChange }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [lastResult, setLastResult] = useState<RecordingResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [micGranted, setMicGranted] = useState<boolean | null>(null);

  // Recording options state
  const [options, setOptions] = useState<RecordingOptions>({
    recordLaptopMic: true,
    autoExportLogcat: true,
    logFormat: 'text'
  });

  // Check Mac Mic permission status
  const handleCheckPermission = async () => {
    try {
      const res = await api.checkMicPermission();
      setMicGranted(res.granted);
      return res;
    } catch (e) {
      setMicGranted(false);
      return { status: 'error', granted: false };
    }
  };

  const handleRequestMicAccess = async () => {
    const res = await handleCheckPermission();
    if (!res.granted) {
      // If system dialog won't show or is denied, open macOS System Settings directly
      api.openMacMicSettings();
    }
  };

  useEffect(() => {
    handleCheckPermission();
  }, []);

  useEffect(() => onBusyChange(isRecording || loading), [isRecording, loading, onBusyChange]);

  // Timer counter when recording
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isRecording) {
      timer = setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  const handleToggleRecord = async () => {
    try {
      await toggleRecord();
    } catch (e: any) {
      setErrorMsg(e.message);
      setIsRecording(false);
      setLoading(false);
    }
  };

  const toggleRecord = async () => {
    if (!device) return;

    if (!isRecording) {
      setLoading(true);
      setErrorMsg(null);
      setLastResult(null);

      if (options.recordLaptopMic) {
        await handleCheckPermission();
      }

      const res = await api.startRecording(device.id, options);
      setLoading(false);

      if (res.success) {
        setIsRecording(true);
      } else {
        setErrorMsg(res.message || 'Failed to start screen recording');
      }
    } else {
      setLoading(true);
      const res = await api.stopRecording();
      setLoading(false);
      setIsRecording(false);

      if (res.success) {
        setLastResult(res);
        const folder = res.folderPath || (res.videoPath ? res.videoPath.substring(0, res.videoPath.lastIndexOf('/')) : null);
        if (folder) {
          onOpenDriveUpload?.(folder);
        }
      } else {
        setErrorMsg(res.error || 'Failed to stop or save recording');
      }
    }
  };

  const formatTime = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="bg-[#1b1b1b] border-b border-[#2d2d2d] p-3 flex flex-col gap-2.5">
      {/* Top Row: Title, Recording Indicator & Action Button */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Video className={`w-4 h-4 ${isRecording ? 'text-red-500 animate-pulse' : 'text-gray-400'}`} />
            <span className="text-xs font-semibold text-gray-200">Screen & Audio Recorder</span>
          </div>

          {isRecording && (
            <div className="flex items-center gap-2 bg-red-950/60 border border-red-800 text-red-400 text-xs px-2.5 py-1 rounded-full font-mono animate-pulse">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              <span>REC {formatTime(seconds)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          {errorMsg && (
            <div className="flex items-center gap-1.5 text-xs text-red-400 bg-red-950/40 border border-red-800 px-2.5 py-1 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            onClick={handleToggleRecord}
            disabled={!device || loading}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 shadow-sm ${
              isRecording
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Recording</span>
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5" />
                <span>Start Recording</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Options Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#262626] text-xs text-gray-300">
        <div className="flex items-center gap-4">
          <span className="text-gray-500 flex items-center gap-1 font-medium">
            <Settings2 className="w-3.5 h-3.5" />
            Options:
          </span>

          {/* Laptop Mic Option */}
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 cursor-pointer hover:text-gray-100">
              <input
                type="checkbox"
                checked={options.recordLaptopMic}
                disabled={isRecording}
                onChange={async (e) => {
                  const val = e.target.checked;
                  setOptions({ ...options, recordLaptopMic: val });
                  if (val) await handleRequestMicAccess();
                }}
                className="accent-blue-500 rounded cursor-pointer"
              />
              <Mic className="w-3.5 h-3.5 text-purple-400" />
              <span>Laptop Mic (Mac)</span>
            </label>

            {options.recordLaptopMic && (
              micGranted ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-950/60 text-emerald-400 border border-emerald-800">
                  <ShieldCheck className="w-3 h-3" />
                  Mic Granted
                </span>
              ) : (
                <button
                  onClick={handleRequestMicAccess}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-950/60 text-amber-400 border border-amber-800 hover:bg-amber-900/60 cursor-pointer"
                  title="Click to open macOS System Settings Privacy & Security > Microphone"
                >
                  <ShieldAlert className="w-3 h-3" />
                  <span>Open System Settings</span>
                  <ExternalLink className="w-2.5 h-2.5 ml-0.5" />
                </button>
              )
            )}
          </div>

          {/* Export Logcat Option */}
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 cursor-pointer hover:text-gray-100">
              <input
                type="checkbox"
                checked={options.autoExportLogcat}
                disabled={isRecording}
                onChange={(e) => setOptions({ ...options, autoExportLogcat: e.target.checked })}
                className="accent-blue-500 rounded cursor-pointer"
              />
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
              <span>Export Logcat</span>
            </label>

            {options.autoExportLogcat && (
              <select
                value={options.logFormat || 'text'}
                disabled={isRecording}
                onChange={(e) => setOptions({ ...options, logFormat: e.target.value as LogFormat })}
                className="bg-[#141414] text-gray-200 text-[11px] px-2 py-0.5 rounded border border-[#333333] focus:outline-none focus:border-indigo-500 cursor-pointer font-medium"
              >
                <option value="text">TEXT</option>
                <option value="json">JSON</option>
              </select>
            )}
          </div>
        </div>

        {/* Saved Session Folder Result Banner */}
        {lastResult && (lastResult.folderPath || lastResult.videoPath) && (
          <div className="flex items-center gap-3 bg-emerald-950/40 border border-emerald-800 px-3 py-1 rounded-lg">
            <div className="flex items-center gap-1.5 text-emerald-300">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>Saved to Session Folder</span>
            </div>

            <button
              onClick={() => api.openFileInFinder(lastResult.folderPath || lastResult.videoPath!)}
              className="text-emerald-400 hover:text-emerald-300 underline text-[11px] flex items-center gap-1 font-medium cursor-pointer"
            >
              <Folder className="w-3.5 h-3.5" />
              Show in Finder
            </button>

            <button
              onClick={() => {
                const folder = lastResult.folderPath || (lastResult.videoPath ? lastResult.videoPath.substring(0, lastResult.videoPath.lastIndexOf('/')) : null);
                if (folder) onOpenDriveUpload?.(folder);
              }}
              className="bg-blue-600 hover:bg-blue-500 text-white text-[11px] px-2.5 py-1 rounded flex items-center gap-1 font-medium cursor-pointer transition-colors shadow-sm"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>Upload to Drive</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
