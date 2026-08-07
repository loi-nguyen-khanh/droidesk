import React, { useState, useEffect } from 'react';
import { X, Upload, Check, AlertCircle, Trash2, Sliders, Code, List } from 'lucide-react';
import { VysorConfig } from '../../types';

interface VysorConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: VysorConfig | null;
  onConfigChange: (config: VysorConfig | null) => void;
}

export const VysorConfigModal: React.FC<VysorConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  onConfigChange
}) => {
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');

  useEffect(() => {
    if (config) {
      setJsonText(JSON.stringify(config, null, 2));
    } else {
      setJsonText('');
    }
  }, [config, isOpen]);

  if (!isOpen) return null;

  const handleImportFile = async () => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await window.electronAPI.importVysorConfig();
      if (res.success && res.config) {
        onConfigChange(res.config);
        setJsonText(JSON.stringify(res.config, null, 2));
        setSuccessMsg('Config imported and activated successfully!');
      } else if (res.error && res.error !== 'User canceled file selection') {
        setError(res.error);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to import file');
    }
  };

  const handleSaveJson = async () => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await window.electronAPI.saveVysorConfig(jsonText);
      if (res.success && res.config) {
        onConfigChange(res.config);
        setSuccessMsg('Config saved and activated successfully!');
      } else {
        setError(res.error || 'Invalid JSON syntax');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to save config');
    }
  };

  const handleClear = async () => {
    setError(null);
    setSuccessMsg(null);
    await window.electronAPI.clearVysorConfig();
    onConfigChange(null);
    setJsonText('');
    setSuccessMsg('Config reset to default.');
  };

  const navButtons = config?.android?.navigationBar?.buttons || [];
  const keydownMappings = config?.android?.keydown || {};
  const mousedownMappings = config?.android?.mousedown || {};

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-[#1e1e1e] border border-[#333333] rounded-2xl w-full max-w-3xl flex flex-col max-h-[85vh] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#2e2e2e] flex items-center justify-between bg-[#181818]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-lg border border-indigo-800/50">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-gray-100">Customize Vysor Config</h2>
              <p className="text-xs text-gray-400">
                Load custom navigation buttons, keyboard shortcuts, and themes
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-400 hover:text-gray-200 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 px-5 pt-3 bg-[#181818] border-b border-[#2e2e2e] text-xs">
          <button
            onClick={() => setActiveTab('editor')}
            className={`flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors cursor-pointer ${
              activeTab === 'editor'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>JSON Editor / File Import</span>
          </button>

          <button
            onClick={() => setActiveTab('preview')}
            className={`flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors cursor-pointer ${
              activeTab === 'preview'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Active Config Overview ({navButtons.length} Nav Buttons)</span>
          </button>
        </div>

        {/* Status Messages */}
        {error && (
          <div className="mx-5 mt-3 px-3 py-2 bg-red-950/50 border border-red-800 text-red-300 text-xs rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mx-5 mt-3 px-3 py-2 bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-xs rounded-lg flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 p-5 overflow-y-auto">
          {activeTab === 'editor' ? (
            <div className="flex flex-col gap-3 h-full">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">
                  Paste JSON configuration or import from a file (.json):
                </span>
                <button
                  onClick={handleImportFile}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import JSON File</span>
                </button>
              </div>

              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder="Paste your Vysor custom JSON config here..."
                rows={16}
                className="w-full bg-[#121212] border border-[#333333] text-gray-200 text-xs font-mono p-3 rounded-lg focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-4 text-xs">
              {/* Navigation Bar Custom Buttons */}
              <div>
                <h3 className="font-semibold text-gray-200 mb-2">
                  Custom Navigation Bar Buttons ({navButtons.length}):
                </h3>
                {navButtons.length === 0 ? (
                  <div className="p-4 bg-[#141414] border border-[#2b2b2b] rounded-lg text-gray-500 text-center">
                    No navigation bar buttons configured in JSON.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {navButtons.map((btn, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-[#141414] border border-[#2b2b2b] rounded-lg flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <span className="px-2 py-0.5 bg-indigo-950 text-indigo-300 border border-indigo-800 rounded font-mono text-[10px] shrink-0">
                            {btn.class || 'btn'}
                          </span>
                          <span className="font-medium text-gray-200 truncate">{btn.title}</span>
                        </div>
                        <span className="text-[10px] text-gray-500 font-mono truncate max-w-[120px]">
                          {typeof btn.event === 'string'
                            ? btn.event
                            : btn.event?.shell
                            ? 'shell'
                            : 'custom'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Keydown Shortcuts */}
              <div>
                <h3 className="font-semibold text-gray-200 mb-2">
                  Keyboard Shortcuts ({Object.keys(keydownMappings).length}):
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(keydownMappings).map(([k, v]) => (
                    <span
                      key={k}
                      className="px-2 py-1 bg-[#151515] border border-[#2d2d2d] rounded text-[11px] font-mono text-gray-300"
                    >
                      <b className="text-indigo-400">{k}</b> &rarr; {typeof v === 'string' ? v : JSON.stringify(v)}
                    </span>
                  ))}
                </div>
              </div>

              {/* Mouse Mappings */}
              {Object.keys(mousedownMappings).length > 0 && (
                <div>
                  <h3 className="font-semibold text-gray-200 mb-2">Mouse Click Mappings:</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(mousedownMappings).map(([k, v]) => (
                      <span
                        key={k}
                        className="px-2 py-1 bg-[#151515] border border-[#2d2d2d] rounded text-[11px] font-mono text-gray-300"
                      >
                        Mouse <b className="text-purple-400">{k}</b> &rarr; {typeof v === 'string' ? v : JSON.stringify(v)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-[#2e2e2e] bg-[#181818] flex items-center justify-between">
          <button
            onClick={handleClear}
            disabled={!config && !jsonText}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-950/60 hover:bg-red-900/60 border border-red-800 text-red-300 text-xs font-medium rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reset Config</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 bg-[#252525] hover:bg-[#303030] text-gray-300 text-xs font-medium rounded-lg transition-colors cursor-pointer"
            >
              Close
            </button>
            {activeTab === 'editor' && (
              <button
                onClick={handleSaveJson}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg transition-colors shadow-sm cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save &amp; Apply Config</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
