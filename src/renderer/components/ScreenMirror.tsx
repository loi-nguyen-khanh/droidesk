import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Home,
  Square,
  Power,
  Volume2,
  VolumeX,
  Send,
  Smartphone,
  UserCog,
  Building2,
  CheckCircle2,
  CheckSquare,
  PhoneCall,
  Bell,
  Headphones,
  ChevronLeft,
  Circle,
  Menu,
  Settings,
  Wifi,
  Camera,
  Video as VideoIcon,
  Maximize2,
  RotateCw,
  PlayCircle,
  Terminal
} from 'lucide-react';
import { AdbDevice, VysorConfig, VysorNavButton } from '../../types';
import { api } from '../api';
import { ScreenDecoder } from '../screenDecoder';

interface ScreenMirrorProps {
  device: AdbDevice | null;
  vysorConfig?: VysorConfig | null;
}

const renderVysorButtonIcon = (btn: VysorNavButton) => {
  const cls = (btn.class || '').toLowerCase().trim();

  if (cls === 'fa-user-cog' || cls.includes('user-cog')) return <UserCog className="w-5 h-5" />;
  if (cls === 'fa-building' || cls.includes('building')) return <Building2 className="w-5 h-5" />;
  if (cls === 'fa-check-circle' || cls.includes('check-circle')) return <CheckCircle2 className="w-5 h-5" />;
  if (cls === 'fa-check-square' || cls.includes('check-square')) return <CheckSquare className="w-5 h-5" />;
  if (cls === 'fa-home' || cls.includes('home')) return <Home className="w-5 h-5" />;
  if (cls === 'fa-phone' || cls.includes('phone')) return <PhoneCall className="w-5 h-5" />;
  if (cls === 'fa-concierge-bell' || cls.includes('bell') || cls.includes('concierge')) return <Bell className="w-5 h-5" />;
  if (cls === 'fa-headset' || cls.includes('headset') || cls.includes('headphones')) return <Headphones className="w-5 h-5" />;
  if (cls === 'fa-chevron-left' || cls.includes('chevron-left') || cls.includes('back')) return <ChevronLeft className="w-5 h-5" />;
  if (cls === 'fa-circle' || cls.includes('circle')) return <Circle className="w-5 h-5" />;
  if (cls === 'fa-bars' || cls.includes('bars') || cls.includes('menu')) return <Menu className="w-5 h-5" />;
  if (cls === 'fa-cog' || cls.includes('cog') || cls.includes('settings')) return <Settings className="w-5 h-5" />;
  if (cls === 'fa-wifi' || cls.includes('wifi')) return <Wifi className="w-5 h-5" />;
  if (cls === 'fa-camera' || cls.includes('camera')) return <Camera className="w-5 h-5" />;
  if (cls === 'fa-video' || cls.includes('video')) return <VideoIcon className="w-5 h-5" />;
  if (cls === 'fa-expand' || cls.includes('expand')) return <Maximize2 className="w-5 h-5" />;
  if (cls === 'fa-redo' || cls.includes('redo') || cls.includes('rotate')) return <RotateCw className="w-5 h-5" />;
  if (cls === 'fa-power-off' || cls.includes('power')) return <Power className="w-5 h-5 text-red-400" />;

  // Number or short text class like "9"
  if (/^\d+$/.test(cls) || cls.length <= 2) {
    return <span className="font-extrabold italic text-lg font-mono leading-none px-1">{btn.class}</span>;
  }

  // Shell command fallback vs standard fallback
  if (typeof btn.event === 'object' && btn.event.shell) {
    return <Terminal className="w-5 h-5 text-amber-400" />;
  }

  return <PlayCircle className="w-5 h-5" />;
};

export const ScreenMirror: React.FC<ScreenMirrorProps> = ({ device, vysorConfig }) => {
  const [inputText, setInputText] = useState('');
  const [hasFrame, setHasFrame] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; time: number; button: number } | null>(null);

  // Stream the screen straight to the canvas, without re-rendering React for every frame
  useEffect(() => {
    setHasFrame(false);
    if (!device || !canvasRef.current) return;

    const decoder = new ScreenDecoder(canvasRef.current, () => setHasFrame(true));
    const stop = api.streamScreen(device.id, (message) => decoder.push(message));
    return () => {
      stop();
      decoder.close();
    };
  }, [device]);

  // Send hardware key events
  const handleKey = (code: string) => {
    if (device) {
      api.sendKey(device.id, code);
    }
  };

  const handleNavButtonEvent = (btn: VysorNavButton) => {
    if (!device) return;
    const evt = btn.event;
    if (typeof evt === 'string') {
      api.sendKey(device.id, evt);
    } else if (evt && typeof evt === 'object') {
      if (evt.type === 'shell' && evt.shell) {
        api.runShellCommand(device.id, evt.shell);
      } else if (evt.code) {
        api.sendKey(device.id, evt.code);
      }
    }
  };

  // Keyboard shortcut listener according to vysorConfig.android.keydown
  useEffect(() => {
    const keydownMap = vysorConfig?.android?.keydown;
    if (!keydownMap || !device) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }

      const keyName = e.code || e.key;
      const targetEvent = keydownMap[keyName] || keydownMap[e.key];

      if (targetEvent) {
        e.preventDefault();
        if (typeof targetEvent === 'string') {
          api.sendKey(device.id, targetEvent);
        } else if (typeof targetEvent === 'object' && (targetEvent as any).code) {
          api.sendKey(device.id, (targetEvent as any).code);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [vysorConfig, device]);

  // Send text input to device
  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (device && inputText.trim()) {
      api.sendText(device.id, inputText);
      setInputText('');
    }
  };

  // Touch & Mouse event coordinate calculation — map displayed image coords to actual device resolution
  const deviceWidth = device?.screenWidth || 1024;
  const deviceHeight = device?.screenHeight || 600;

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;

    const mousedownMap = vysorConfig?.android?.mousedown;
    if (mousedownMap && device) {
      const btnKey = e.button.toString();
      const mappedCode = mousedownMap[btnKey];
      if (mappedCode) {
        e.preventDefault();
        if (typeof mappedCode === 'string') {
          api.sendKey(device.id, mappedCode);
        }
        return;
      }
    }

    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * deviceWidth;
    const y = ((e.clientY - rect.top) / rect.height) * deviceHeight;

    dragStartRef.current = { x, y, time: Date.now(), button: e.button };
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !dragStartRef.current || !device) return;

    if (dragStartRef.current.button !== 0) {
      dragStartRef.current = null;
      return;
    }

    const rect = canvasRef.current.getBoundingClientRect();
    const endX = ((e.clientX - rect.left) / rect.width) * deviceWidth;
    const endY = ((e.clientY - rect.top) / rect.height) * deviceHeight;

    const startX = dragStartRef.current.x;
    const startY = dragStartRef.current.y;
    const duration = Date.now() - dragStartRef.current.time;

    const dx = Math.abs(endX - startX);
    const dy = Math.abs(endY - startY);

    if (dx < 10 && dy < 10) {
      api.sendTap(device.id, startX, startY);
    } else {
      api.sendSwipe(device.id, startX, startY, endX, endY, Math.max(duration, 200));
    }

    dragStartRef.current = null;
  };

  const customNavButtons = vysorConfig?.android?.navigationBar?.buttons || [];

  if (!device) {
    return (
      <div className="flex-1 bg-[#1a1a1a] flex flex-col items-center justify-center text-gray-500 border-r border-[#2d2d2d] p-6">
        <Smartphone className="w-16 h-16 mb-3 text-gray-600 animate-pulse" />
        <h3 className="text-base font-medium text-gray-400">No Device Selected</h3>
        <p className="text-xs text-gray-500 mt-1 text-center max-w-xs">
          Select or connect an Android device from the header toolbar to view and control its screen.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 bg-[#141414] flex flex-col border-r border-[#2d2d2d] relative overflow-hidden focus:outline-none"
      tabIndex={0}
    >
      {/* Top Controls Toolbar: Hardware Buttons & Text Input (Moved to Top) */}
      <div className="p-2 bg-[#1e1e1e] border-b border-[#2d2d2d] flex flex-wrap items-center justify-between gap-3">
        {/* Hardware Control Buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => handleKey('4')}
            title="Back"
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleKey('3')}
            title="Home"
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleKey('187')}
            title="Recents"
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors cursor-pointer"
          >
            <Square className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-[#333333] mx-1" />

          <button
            onClick={() => handleKey('24')}
            title="Volume Up"
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleKey('25')}
            title="Volume Down"
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors cursor-pointer"
          >
            <VolumeX className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleKey('26')}
            title="Power / Lock Screen"
            className="p-1.5 hover:bg-[#2e2e2e] text-red-400 hover:text-red-300 rounded-lg transition-colors cursor-pointer"
          >
            <Power className="w-4 h-4" />
          </button>
        </div>

        {/* Text Input Injection Field */}
        <form onSubmit={handleSendText} className="flex-1 min-w-[200px] flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type text to send..."
            className="flex-1 bg-[#141414] border border-[#333333] text-gray-200 text-xs px-3 py-1 rounded-lg focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-3 h-3" />
            <span>Send</span>
          </button>
        </form>
      </div>

      {/* Device Mirror Container */}
      <div className="flex-1 flex items-center justify-center p-4 relative overflow-hidden bg-radial-gradient">
        <div
          className={`relative max-h-full max-w-full flex items-center justify-center rounded-2xl overflow-hidden shadow-2xl border-4 border-[#2b2b2b] bg-black ${
            hasFrame ? '' : 'hidden'
          }`}
        >
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onContextMenu={(e) => e.preventDefault()}
            className="max-w-full max-h-[calc(100vh-220px)] object-contain cursor-pointer select-none rounded-lg"
          />
        </div>
        {!hasFrame && (
          <div className="flex flex-col items-center justify-center text-gray-500 gap-2">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-gray-400">Receiving screen stream...</span>
          </div>
        )}
      </div>

      {/* Custom Navigation Bar Buttons (Dark Theme Icon-Only Bar) */}
      {customNavButtons.length > 0 && (
        <div className="h-12 px-4 bg-[#1a1b24] border-t border-[#2c2d3a] flex items-center justify-center gap-4 shadow-lg overflow-x-auto">
          {customNavButtons.map((btn, idx) => (
            <button
              key={idx}
              onClick={() => handleNavButtonEvent(btn)}
              title={btn.title}
              className="p-2 text-gray-300 hover:text-indigo-400 hover:bg-[#252736] active:bg-[#2d3042] rounded-xl transition-all cursor-pointer flex items-center justify-center shrink-0"
            >
              {renderVysorButtonIcon(btn)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
