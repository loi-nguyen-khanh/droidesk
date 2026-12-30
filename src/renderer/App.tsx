import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { ScreenMirror } from './components/ScreenMirror';
import { VysorConfigModal } from './components/VysorConfigModal';
import { AboutModal } from './components/AboutModal';
import { AdbDevice, VysorConfig } from '../types';
import { api } from './api';

const AdvancedPanel = lazy(() => import('./components/AdvancedPanel'));

export const App: React.FC = () => {
  const [devices, setDevices] = useState<AdbDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<AdbDevice | null>(null);
  // Every launch starts with only the mirror; the rest is loaded when asked for
  const [advanced, setAdvanced] = useState(false);
  const [advancedBusy, setAdvancedBusy] = useState(false);
  const [vysorConfig, setVysorConfig] = useState<VysorConfig | null>(null);
  const [isVysorModalOpen, setIsVysorModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);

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

  const handleToggleAdvanced = () => {
    api.setAdvancedWindow(!advanced);
    setAdvanced(!advanced);
  };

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
        advanced={advanced}
        advancedBusy={advancedBusy}
        onToggleAdvanced={handleToggleAdvanced}
      />

      {/* Main Content Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel: Android Screen Mirror & Controls */}
        <ScreenMirror
          device={selectedDevice}
          vysorConfig={vysorConfig}
        />

        {/* Right Panel: Screen Recorder & Logcat Console. Its width matches PANEL_WIDTH in main.rs */}
        {advanced && (
          <div className="w-[560px] shrink-0 flex flex-col">
            <Suspense fallback={null}>
              <AdvancedPanel device={selectedDevice} onBusyChange={setAdvancedBusy} />
            </Suspense>
          </div>
        )}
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
    </div>
  );
};

export default App;
