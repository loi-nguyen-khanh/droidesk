import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, Trash2, Download, Pause, Play, Filter, Radio, HardDrive, Folder, FileText } from 'lucide-react';
import { LogcatEntry, LogFormat } from '../../types';
import { api } from '../api';

interface LogcatViewerProps {
  logs: LogcatEntry[];
  onClearLogs: () => void;
  logcatEnabled: boolean;
  onToggleLogcat: () => void;
  onBusyChange: (busy: boolean) => void;
}

const getLevelColor = (level: string) => {
  switch (level) {
    case 'E':
    case 'F':
      return 'text-red-400 bg-red-950/40 border-red-800';
    case 'W':
      return 'text-amber-400 bg-amber-950/40 border-amber-800';
    case 'I':
      return 'text-blue-400 bg-blue-950/40 border-blue-800';
    case 'D':
      return 'text-emerald-400 bg-emerald-950/40 border-emerald-800';
    default:
      return 'text-gray-400 bg-gray-800/40 border-gray-700';
  }
};

/** Memoized: rows never change, so a new batch only renders the lines it adds. */
const LogRow = React.memo<{ item: LogcatEntry }>(({ item }) => (
  <div className="flex items-start gap-2 hover:bg-[#1a1a1a] px-2 py-0.5 rounded leading-relaxed border-b border-[#181818]">
    <span className="text-gray-500 shrink-0">{item.date}</span>
    <span className={`px-1 rounded text-[10px] font-bold border shrink-0 ${getLevelColor(item.level)}`}>{item.level}</span>
    <span className="text-purple-400 shrink-0 max-w-[120px] truncate">{item.tag}</span>
    <span className="text-gray-300 break-all">{item.message}</span>
  </div>
));

export const LogcatViewer: React.FC<LogcatViewerProps> = ({ logs, onClearLogs, logcatEnabled, onToggleLogcat, onBusyChange }) => {
  const [filterText, setFilterText] = useState('');
  const [selectedLevel, setSelectedLevel] = useState<string>('ALL');
  const [autoScroll, setAutoScroll] = useState(true);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const [logToFileActive, setLogToFileActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [logFilePath, setLogFilePath] = useState<string | null>(null);
  const [logFormat, setLogFormat] = useState<LogFormat>('text');

  useEffect(() => onBusyChange(logToFileActive), [logToFileActive, onBusyChange]);

  const handleToggleLogToFile = async () => {
    setFileError(null);
    try {
      const path = logToFileActive ? await api.stopLogToFile() : await api.startLogToFile(logFormat);
      setLogToFileActive(!logToFileActive);
      if (path) setLogFilePath(path);
    } catch (e: any) {
      setFileError(e.message);
    }
  };

  // Filter logs by level & search query
  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      if (selectedLevel !== 'ALL' && item.level !== selectedLevel) {
        return false;
      }
      if (filterText.trim()) {
        const query = filterText.toLowerCase();
        return (
          item.message.toLowerCase().includes(query) ||
          item.tag.toLowerCase().includes(query) ||
          item.pid.includes(query)
        );
      }
      return true;
    });
  }, [logs, filterText, selectedLevel]);

  // Smooth auto scroll to bottom
  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [filteredLogs, autoScroll]);

  // Export the visible lines to ~/Downloads (plain text or Android Studio JSON)
  const handleExport = async () => {
    setFileError(null);
    try {
      setLogFilePath(await api.exportLogcat(filteredLogs.map((l) => l.raw), logFormat));
    } catch (e: any) {
      setFileError(e.message);
    }
  };

  const logFileName = logFilePath ? logFilePath.split('/').pop() : null;

  return (
    <div className="flex-1 flex flex-col bg-[#141414] overflow-hidden">
      {/* Logcat Header Controls */}
      <div className="p-2.5 bg-[#1e1e1e] border-b border-[#2d2d2d] flex flex-col gap-2">
        {/* Row 1: Search Input & Filters */}
        <div className="flex items-center gap-2">
          {/* Search Input */}
          <div className="flex-1 relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter by Tag, Message, PID..."
              className="w-full bg-[#141414] border border-[#333333] text-gray-200 text-xs pl-8 pr-3 py-1.5 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Level Filter */}
          <div className="flex items-center gap-1.5 shrink-0">
            <Filter className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <select
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
              className="bg-[#141414] text-gray-200 text-xs px-2 py-1.5 rounded-lg border border-[#333333] focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">All Levels</option>
              <option value="V">Verbose (V)</option>
              <option value="D">Debug (D)</option>
              <option value="I">Info (I)</option>
              <option value="W">Warning (W)</option>
              <option value="E">Error (E)</option>
            </select>
          </div>

          {/* Format Switcher Dropdown */}
          <div className="flex items-center gap-1.5 shrink-0">
            <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <select
              value={logFormat}
              onChange={(e) => setLogFormat(e.target.value as LogFormat)}
              className="bg-[#141414] text-gray-200 text-xs px-2 py-1.5 rounded-lg border border-[#333333] focus:outline-none focus:border-indigo-500 font-medium cursor-pointer"
            >
              <option value="text">TEXT</option>
              <option value="json">JSON</option>
            </select>
          </div>
        </div>

        {/* Row 2: Action Buttons */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={onToggleLogcat}
              title={logcatEnabled ? 'Stop Logcat Stream' : 'Start Logcat Stream'}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                logcatEnabled
                  ? 'bg-emerald-600/20 text-emerald-400 border-emerald-800 hover:bg-emerald-600/30'
                  : 'bg-[#141414] text-gray-400 border-[#333333] hover:text-gray-200 hover:bg-[#282828]'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${logcatEnabled ? 'animate-pulse' : ''}`} />
              <span>{logcatEnabled ? 'Live' : 'Off'}</span>
            </button>

            <button
              onClick={handleToggleLogToFile}
              title={logToFileActive ? 'Stop logging to file' : 'Start continuous log to file'}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                logToFileActive
                  ? 'bg-orange-600/20 text-orange-400 border-orange-800 hover:bg-orange-600/30'
                  : 'bg-[#141414] text-gray-400 border-[#333333] hover:text-gray-200 hover:bg-[#282828]'
              }`}
            >
              <HardDrive className={`w-3.5 h-3.5 ${logToFileActive ? 'animate-pulse' : ''}`} />
              <span>{logToFileActive ? 'Saving...' : 'Log to File'}</span>
            </button>

            {fileError && <span className="text-[10px] text-red-400">{fileError}</span>}

            {logFilePath && (
              <button
                onClick={() => api.openFileInFinder(logFilePath!)}
                title={logFilePath}
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#1a1a1a] text-gray-400 border border-[#333] hover:text-gray-200 cursor-pointer truncate max-w-[150px]"
              >
                <Folder className="w-3 h-3 shrink-0" />
                <span className="truncate">{logFileName}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setAutoScroll(!autoScroll)}
              title={autoScroll ? 'Pause Auto Scroll' : 'Resume Auto Scroll'}
              className={`p-1.5 rounded-lg border border-[#333333] transition-colors ${
                autoScroll ? 'bg-blue-600/20 text-blue-400 border-blue-800' : 'bg-[#141414] text-gray-400 hover:text-gray-200'
              }`}
            >
              {autoScroll ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={onClearLogs}
              title="Clear Logcat"
              className="p-1.5 bg-[#141414] hover:bg-[#282828] text-gray-400 hover:text-gray-200 rounded-lg border border-[#333333] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handleExport}
              title="Export current visible logcat to .logcat file"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-[#141414] hover:bg-[#282828] text-gray-300 text-xs font-medium rounded-lg border border-[#333333] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {/* Logcat Output Window */}
      <div
        ref={logContainerRef}
        className="flex-1 overflow-y-auto font-mono text-[11px] p-2 space-y-1 bg-[#101010]"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex items-center justify-center text-gray-600 text-xs">
            No logcat output available. Select a device or adjust filter.
          </div>
        ) : (
          filteredLogs.map((item) => <LogRow key={item.id} item={item} />)
        )}
      </div>
    </div>
  );
};
