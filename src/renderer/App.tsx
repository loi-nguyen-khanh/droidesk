import React, { useState, useEffect, useCallback, useRef } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { ScreenMirror } from './components/ScreenMirror';
import { LogcatViewer } from './components/LogcatViewer';
import { RecorderControl } from './components/RecorderControl';
import { VysorConfigModal } from './components/VysorConfigModal';
import { AboutModal } from './components/AboutModal';
import { DriveUploadModal } from './components/DriveUploadModal';
import { AdbDevice, VysorConfig } from '../types';

export const App: React.FC = () => {
  const [devices, setDevices] = useState<AdbDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<AdbDevice | null>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [logcatEnabled, setLogcatEnabled] = useState(true);
  const [vysorConfig, setVysorConfig] = useState<VysorConfig | null>(null);
  const [isVysorModalOpen, setIsVysorModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [driveFolderPath, setDriveFolderPath] = useState<string | null>(null);
  const incomingLogsBufferRef = useRef<string[]>([]);

  // Load active Vysor config on startup
  useEffect(() => {
    window.electronAPI.getVysorConfig().then((res) => {
      if (res.success && res.config) {
        setVysorConfig(res.config);
      }
    });
  }, []);

  // Fetch devices from ADB with reference stabilization
  const refreshDevices = useCallback(async () => {
    try {
      const list = await window.electronAPI.getDevices();
      setDevices(list);

      setSelectedDevice((prev) => {
        if (!prev) return list.length > 0 ? list[0] : null;
        const exists = list.find((d) => d.id === prev.id);
        return exists ? prev : (list.length > 0 ? list[0] : null);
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

  // Handle device selection change — screen stream
  useEffect(() => {
    setFrameUrl(null);

    if (selectedDevice) {
      window.electronAPI.startScreenStream(selectedDevice.id);

      const unbindFrame = window.electronAPI.onScreenFrame((base64) => {
        setFrameUrl(base64);
      });

      return () => {
        unbindFrame();
        window.electronAPI.stopScreenStream();
      };
    }
  }, [selectedDevice]);

  // Handle logcat streaming — controlled by logcatEnabled toggle
  useEffect(() => {
    if (!selectedDevice || !logcatEnabled) {
      window.electronAPI.stopLogcat();
      return;
    }

    setLogs([]);
    incomingLogsBufferRef.current = [];
    window.electronAPI.startLogcat(selectedDevice.id);

    const unbindLogcat = window.electronAPI.onLogcatData((lines) => {
      incomingLogsBufferRef.current.push(...lines);
    });

    // Flush logcat buffer to React state at a controlled rate (every 250ms)
    const flushInterval = setInterval(() => {
      if (incomingLogsBufferRef.current.length > 0) {
        const batch = incomingLogsBufferRef.current;
        incomingLogsBufferRef.current = [];

        setLogs((prev) => {
          const updated = [...prev, ...batch];
          return updated.length > 500 ? updated.slice(updated.length - 500) : updated;
        });
      }
    }, 250);

    return () => {
      unbindLogcat();
      clearInterval(flushInterval);
      window.electronAPI.stopLogcat();
    };
  }, [selectedDevice, logcatEnabled]);

  const handleConnectWifi = async (ipPort: string) => {
    const res = await window.electronAPI.connectWifi(ipPort);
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
          frameUrl={frameUrl}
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
