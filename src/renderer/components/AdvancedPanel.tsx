import React, { useEffect, useState } from 'react';
import { RecorderControl } from './RecorderControl';
import { LogcatViewer } from './LogcatViewer';
import { DriveUploadModal } from './DriveUploadModal';
import { AdbDevice, LogcatEntry } from '../../types';
import { api } from '../api';
import { parseLogcatLine } from '../logcat';

const MAX_LOG_LINES = 500;

interface AdvancedPanelProps {
  device: AdbDevice | null;
  /** True while closing the panel would hide the controls of a running recording or log file. */
  onBusyChange: (busy: boolean) => void;
}

/** Recorder, logcat and Drive upload. Loaded on demand; logcat only streams while this is mounted. */
const AdvancedPanel: React.FC<AdvancedPanelProps> = ({ device, onBusyChange }) => {
  const [logs, setLogs] = useState<LogcatEntry[]>([]);
  const [logcatEnabled, setLogcatEnabled] = useState(true);
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [driveFolderPath, setDriveFolderPath] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [savingLog, setSavingLog] = useState(false);

  const busy = recording || savingLog;
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (!device || !logcatEnabled) return;

    setLogs([]);
    return api.streamLogcat(device.id, (lines) => {
      const batch = lines.map(parseLogcatLine);
      setLogs((prev) => [...prev, ...batch].slice(-MAX_LOG_LINES));
    });
  }, [device, logcatEnabled]);

  return (
    <>
      <RecorderControl
        device={device}
        onBusyChange={setRecording}
        onOpenDriveUpload={(folderPath) => {
          setDriveFolderPath(folderPath);
          setIsDriveModalOpen(true);
        }}
      />
      <LogcatViewer
        logs={logs}
        onClearLogs={() => setLogs([])}
        logcatEnabled={logcatEnabled}
        onToggleLogcat={() => setLogcatEnabled((prev) => !prev)}
        onBusyChange={setSavingLog}
      />
      <DriveUploadModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        localFolderPath={driveFolderPath}
      />
    </>
  );
};

export default AdvancedPanel;
