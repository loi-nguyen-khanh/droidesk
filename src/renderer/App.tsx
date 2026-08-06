import React, { useState, useEffect, useCallback } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { ScreenMirror } from './components/ScreenMirror';
import { LogcatViewer } from './components/LogcatViewer';
import { RecorderControl } from './components/RecorderControl';
import { AdbDevice } from '../types';

export const App: React.FC = () => {
  const [devices, setDevices] = useState<AdbDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<AdbDevice | null>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);

  // Fetch devices from ADB
  const refreshDevices = useCallback(async () => {
    try {
      const list = await window.electronAPI.getDevices();
      setDevices(list);
      
      // Auto select first device if none selected
      if (!selectedDevice && list.length > 0) {
        setSelectedDevice(list[0]);
      } else if (selectedDevice && !list.find((d) => d.id === selectedDevice.id)) {
        setSelectedDevice(list.length > 0 ? list[0] : null);
      }
    } catch (e) {
      console.error('Failed to get ADB devices:', e);
    }
  }, [selectedDevice]);

  // Initial load & poll devices every 4 seconds
  useEffect(() => {
    refreshDevices();
    const interval = setInterval(refreshDevices, 4000);
    return () => clearInterval(interval);
  }, [refreshDevices]);

  // Handle device selection change
  useEffect(() => {
    setFrameUrl(null);
    setLogs([]);

    if (selectedDevice) {
      // Start screen stream & logcat
      window.electronAPI.startScreenStream(selectedDevice.id);
      window.electronAPI.startLogcat(selectedDevice.id);

      const unbindFrame = window.electronAPI.onScreenFrame((base64) => {
        setFrameUrl(base64);
      });

      const unbindLogcat = window.electronAPI.onLogcatData((lines) => {
        setLogs((prev) => {
          const updated = [...prev, ...lines];
          // Keep max 3000 lines in memory for performance
          return updated.length > 3000 ? updated.slice(updated.length - 3000) : updated;
        });
      });

      return () => {
        unbindFrame();
        unbindLogcat();
        window.electronAPI.stopScreenStream();
        window.electronAPI.stopLogcat();
      };
    }
  }, [selectedDevice]);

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
      />

      {/* Main Content Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel: Android Screen Mirror & Controls */}
        <ScreenMirror device={selectedDevice} frameUrl={frameUrl} />

        {/* Right Panel: Screen Recorder & Logcat Console */}
        <div className="flex-1 flex flex-col min-w-[500px]">
          <RecorderControl device={selectedDevice} />
          <LogcatViewer logs={logs} onClearLogs={() => setLogs([])} />
        </div>
      </div>
    </div>
  );
};

export default App;
