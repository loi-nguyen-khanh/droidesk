import React, { useState } from 'react';
import { Smartphone, RefreshCw, Wifi, Cpu, AlertCircle, CheckCircle2, Sliders, HelpCircle, PanelRightOpen, PanelRightClose } from 'lucide-react';
import { AdbDevice, VysorConfig } from '../../types';

interface HeaderBarProps {
  devices: AdbDevice[];
  selectedDevice: AdbDevice | null;
  onSelectDevice: (device: AdbDevice | null) => void;
  onRefreshDevices: () => void;
  onConnectWifi: (ipPort: string) => Promise<boolean>;
  vysorConfig: VysorConfig | null;
  onOpenVysorModal: () => void;
  onOpenAboutModal: () => void;
  advanced: boolean;
  /** A recording or log file is running, so the panel with its Stop button must stay open. */
  advancedBusy: boolean;
  onToggleAdvanced: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  devices,
  selectedDevice,
  onSelectDevice,
  onRefreshDevices,
  onConnectWifi,
  vysorConfig,
  onOpenVysorModal,
  onOpenAboutModal,
  advanced,
  advancedBusy,
  onToggleAdvanced
}) => {
  const [showWifiModal, setShowWifiModal] = useState(false);
  const [wifiIp, setWifiIp] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [wifiMessage, setWifiMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wifiIp.trim()) return;

    setConnecting(true);
    setWifiMessage(null);
    const target = wifiIp.includes(':') ? wifiIp.trim() : `${wifiIp.trim()}:5555`;

    const ok = await onConnectWifi(target);
    setConnecting(false);
    if (ok) {
      setWifiMessage({ text: `Connected to ${target}`, isError: false });
      setTimeout(() => {
        setShowWifiModal(false);
        setWifiMessage(null);
        setWifiIp('');
      }, 1200);
    } else {
      setWifiMessage({ text: `Failed to connect to ${target}`, isError: true });
    }
  };

  const navButtonCount = vysorConfig?.android?.navigationBar?.buttons?.length || 0;

  return (
    <header className="h-14 bg-[#1f1f1f] border-b border-[#2d2d2d] flex items-center justify-between px-4 drag-region select-none">
      {/* Title & App Logo */}
      <div className="flex items-center gap-3 pl-16">
        <div className="flex items-center gap-2 bg-[#2d2d2d] px-3 py-1.5 rounded-lg border border-[#3d3d3d]">
          <Cpu className="w-4 h-4 text-emerald-400" />
          <span className="text-sm font-semibold text-gray-200">DroidDesk</span>
        </div>
      </div>

      {/* Center: Device Selector & Wireless & Config & Help Buttons */}
      <div className="flex items-center gap-2 min-w-0 no-drag">
        <Smartphone className="w-4 h-4 text-gray-400" />
        <select
          value={selectedDevice?.id || ''}
          onChange={(e) => {
            const found = devices.find((d) => d.id === e.target.value);
            onSelectDevice(found || null);
          }}
          className="bg-[#2a2a2a] text-gray-200 text-sm px-3 py-1.5 rounded-lg border border-[#3d3d3d] focus:outline-none focus:border-blue-500 min-w-0 max-w-xs cursor-pointer"
        >
          <option value="">-- No Device Selected --</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.model || d.id} {d.isWifi ? '(Wi-Fi)' : '(USB)'} [{d.type}]
            </option>
          ))}
        </select>

        <button
          onClick={onRefreshDevices}
          title="Refresh ADB Devices"
          className="p-2 bg-[#2a2a2a] hover:bg-[#353535] text-gray-300 rounded-lg border border-[#3d3d3d] transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowWifiModal(true)}
          title="Connect ADB via Wi-Fi IP"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
        >
          <Wifi className="w-3.5 h-3.5" />
          {advanced && <span>Connect Wireless</span>}
        </button>

        <button
          onClick={onOpenVysorModal}
          title="Customize JSON Config"
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
            vysorConfig
              ? 'bg-indigo-950/70 border-indigo-700 text-indigo-300 hover:bg-indigo-900/80'
              : 'bg-[#2a2a2a] border-[#3d3d3d] text-gray-300 hover:bg-[#353535]'
          }`}
        >
          <Sliders className="w-3.5 h-3.5 text-indigo-400" />
          {advanced && <span>Customize Config</span>}
          {navButtonCount > 0 && (
            <span className="px-1.5 py-0.2 bg-indigo-500 text-white rounded-full text-[10px] font-bold">
              {navButtonCount}
            </span>
          )}
        </button>
      </div>

      {/* Far Right: Help / About Info Button */}
      <div className="flex items-center gap-2 no-drag pr-1">
        <button
          onClick={onToggleAdvanced}
          disabled={advanced && advancedBusy}
          title={
            advanced && advancedBusy
              ? 'Stop recording and logging to file first'
              : advanced
                ? 'Show only the device screen'
                : 'Show the recorder, logcat and Drive upload'
          }
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2a2a2a] hover:bg-[#353535] text-gray-200 text-xs font-medium rounded-lg border border-[#3d3d3d] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {advanced ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
          <span>{advanced ? 'Simple' : 'Advanced'}</span>
        </button>
        <button
          onClick={onOpenAboutModal}
          title="Help / About App Information"
          className="p-2 bg-[#2a2a2a] hover:bg-[#353535] text-gray-300 rounded-lg border border-[#3d3d3d] transition-colors cursor-pointer flex items-center gap-1 text-xs"
        >
          <HelpCircle className="w-4 h-4 text-emerald-400" />
        </button>
      </div>

      {/* Wireless ADB Modal */}
      {showWifiModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 no-drag">
          <div className="bg-[#242424] border border-[#383838] rounded-xl p-5 w-96 shadow-2xl">
            <h3 className="text-base font-semibold text-gray-100 mb-1 flex items-center gap-2">
              <Wifi className="w-5 h-5 text-blue-400" />
              Connect Device Wireless ADB
            </h3>
            <p className="text-xs text-gray-400 mb-4">
              Enter device IP address (e.g. <code>192.168.1.100</code> or <code>192.168.1.100:5555</code>). Ensure Wireless Debugging is ON in Developer Settings.
            </p>

            <form onSubmit={handleConnect}>
              <input
                type="text"
                value={wifiIp}
                onChange={(e) => setWifiIp(e.target.value)}
                placeholder="192.168.x.x:5555"
                className="w-full bg-[#181818] border border-[#3a3a3a] text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 mb-3"
                autoFocus
              />

              {wifiMessage && (
                <div
                  className={`text-xs px-3 py-2 rounded mb-3 flex items-center gap-2 ${
                    wifiMessage.isError
                      ? 'bg-red-950/60 border border-red-800 text-red-300'
                      : 'bg-emerald-950/60 border border-emerald-800 text-emerald-300'
                  }`}
                >
                  {wifiMessage.isError ? (
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span>{wifiMessage.text}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowWifiModal(false)}
                  className="px-3 py-1.5 text-xs text-gray-400 hover:text-gray-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={connecting}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors disabled:opacity-50"
                >
                  {connecting ? 'Connecting...' : 'Connect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
