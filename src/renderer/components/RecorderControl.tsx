import React, { useState, useEffect } from 'react';
import { Video, Square, Folder, CheckCircle, AlertTriangle, Mic, Volume2, FileText, Settings2 } from 'lucide-react';
import { AdbDevice, RecordingOptions, RecordingResult } from '../../types';

interface RecorderControlProps {
  device: AdbDevice | null;
}

export const RecorderControl: React.FC<RecorderControlProps> = ({ device }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [lastResult, setLastResult] = useState<RecordingResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Recording options state
  const [options, setOptions] = useState<RecordingOptions>({
    recordDeviceAudio: true,
    recordLaptopMic: false,
    autoExportLogcat: true
  });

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
    if (!device) return;

    if (!isRecording) {
      setLoading(true);
      setErrorMsg(null);
      setLastResult(null);

      const res = await window.electronAPI.startRecording(device.id, options);
      setLoading(false);

      if (res.success) {
        setIsRecording(true);
      } else {
        setErrorMsg(res.message || 'Failed to start screen recording');
      }
    } else {
      setLoading(true);
      const res = await window.electronAPI.stopRecording(device.id);
      setLoading(false);
      setIsRecording(false);

      if (res.success) {
        setLastResult(res);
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

          <label className="flex items-center gap-1.5 cursor-pointer hover:text-gray-100">
            <input
              type="checkbox"
              checked={options.recordDeviceAudio}
              disabled={isRecording}
              onChange={(e) => setOptions({ ...options, recordDeviceAudio: e.target.checked })}
              className="accent-blue-500 rounded cursor-pointer"
            />
            <Volume2 className="w-3.5 h-3.5 text-blue-400" />
            <span>Device Audio</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer hover:text-gray-100">
            <input
              type="checkbox"
              checked={options.recordLaptopMic}
              disabled={isRecording}
              onChange={(e) => setOptions({ ...options, recordLaptopMic: e.target.checked })}
              className="accent-blue-500 rounded cursor-pointer"
            />
            <Mic className="w-3.5 h-3.5 text-purple-400" />
            <span>Laptop Mic (Mac)</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer hover:text-gray-100">
            <input
              type="checkbox"
              checked={options.autoExportLogcat}
              disabled={isRecording}
              onChange={(e) => setOptions({ ...options, autoExportLogcat: e.target.checked })}
              className="accent-blue-500 rounded cursor-pointer"
            />
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export Logcat with video name</span>
          </label>
        </div>

        {/* Saved Files Result Banner */}
        {lastResult && lastResult.videoPath && (
          <div className="flex items-center gap-3 bg-emerald-950/40 border border-emerald-800 px-3 py-1 rounded-lg">
            <div className="flex items-center gap-1.5 text-emerald-300">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>Saved MP4 {lastResult.logcatPath ? '& LOG' : ''}</span>
            </div>

            <button
              onClick={() => window.electronAPI.openFileInFinder(lastResult.videoPath!)}
              className="text-emerald-400 hover:text-emerald-300 underline text-[11px] flex items-center gap-1 font-medium"
            >
              <Folder className="w-3 h-3" />
              Show in Finder
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
