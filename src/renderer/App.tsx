import React, { useState, useEffect, useCallback } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { ScreenMirror } from './components/ScreenMirror';
import { LogcatViewer } from './components/LogcatViewer';
import { RecorderControl } from './components/RecorderControl';
import { VysorConfigModal } from './components/VysorConfigModal';
import { AboutModal } from './components/AboutModal';
import { DriveUploadModal } from './components/DriveUploadModal';
import { AdbDevice, LogcatEntry, VysorConfig } from '../types';
import { api } from './api';
import { parseLogcatLine } from './logcat';

const MAX_LOG_LINES = 500;

export const App: React.FC = () => {
  const [devices, setDevices] = useState<AdbDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<AdbDevice | null>(null);
  const [logs, setLogs] = useState<LogcatEntry[]>([]);
  const [logcatEnabled, setLogcatEnabled] = useState(true);
  const [vysorConfig, setVysorConfig] = useState<VysorConfig | null>(null);
  const [isVysorModalOpen, setIsVysorModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [driveFolderPath, setDriveFolderPath] = useState<string | null>(null);

  // Load active Vysor config on startup
  useEffect(() => {
    api.getVysorConfig().then((res) => {
      if (res.success && res.config) {
        setVysorConfig(res.config);
      }
    });
  }, []);

  // Fetch devices from ADB with reference stabilization
  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.getDevices();
      setDevices(list);

      setSelectedDevice((prev) => {
        if (!prev) return list.length > 0 ? list[0] : null;
        const exists = list.find((d) => d.id === prev.id);
        if (!exists) return list.length > 0 ? list[0] : null;
        // Keep the reference so the streams only restart when the device really changed (e.g. was just authorized)
        const same =
          exists.type === prev.type && exists.screenWidth === prev.screenWidth && exists.screenHeight === prev.screenHeight;
        return same ? prev : exists;
      });
    } catch (e) {
      console.error('Failed to get ADB devices:', e);
    }
  }, []);

  // Initial load & poll devices every 4 seconds
  useEffect(() => {
    refreshDevices();
    const interval = setInterval(refreshDevices, 4000);
    return () => clearInterval(interval);
  }, [refreshDevices]);

  // Handle logcat streaming — controlled by logcatEnabled toggle
  useEffect(() => {
    if (!selectedDevice || !logcatEnabled) return;

    setLogs([]);
    return api.streamLogcat(selectedDevice.id, (lines) => {
      const batch = lines.map(parseLogcatLine);
      setLogs((prev) => [...prev, ...batch].slice(-MAX_LOG_LINES));
    });
  }, [selectedDevice, logcatEnabled]);

  const handleConnectWifi = async (ipPort: string) => {
    const res = await api.connectWifi(ipPort);
    if (res.success) {
      await refreshDevices();
      return true;
    }
    return false;
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#181818] text-gray-100 select-none overflow-hidden">
      {/* Header Bar */}
      <HeaderBar
        devices={devices}
        selectedDevice={selectedDevice}
        onSelectDevice={setSelectedDevice}
        onRefreshDevices={refreshDevices}
        onConnectWifi={handleConnectWifi}
        vysorConfig={vysorConfig}
        onOpenVysorModal={() => setIsVysorModalOpen(true)}
        onOpenAboutModal={() => setIsAboutModalOpen(true)}
      />

      {/* Main Content Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel: Android Screen Mirror & Controls */}
        <ScreenMirror
          device={selectedDevice}
          vysorConfig={vysorConfig}
        />

        {/* Right Panel: Screen Recorder & Logcat Console */}
        <div className="flex-1 flex flex-col min-w-[500px]">
          <RecorderControl
            device={selectedDevice}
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
          />
        </div>
      </div>

      {/* Customize Vysor Config Modal */}
      <VysorConfigModal
        isOpen={isVysorModalOpen}
        onClose={() => setIsVysorModalOpen(false)}
        config={vysorConfig}
        onConfigChange={(newConfig) => setVysorConfig(newConfig)}
      />

      {/* Help / About Modal */}
      <AboutModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />

      {/* Google Drive Upload Modal */}
      <DriveUploadModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        localFolderPath={driveFolderPath}
      />
    </div>
  );
};

export default App;
