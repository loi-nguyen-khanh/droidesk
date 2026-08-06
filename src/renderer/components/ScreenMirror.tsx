import React, { useState, useRef } from 'react';
import {
  ArrowLeft,
  Home,
  Square,
  Power,
  Volume2,
  VolumeX,
  Send,
  Smartphone
} from 'lucide-react';
import { AdbDevice } from '../../types';

interface ScreenMirrorProps {
  device: AdbDevice | null;
  frameUrl: string | null;
}

export const ScreenMirror: React.FC<ScreenMirrorProps> = ({ device, frameUrl }) => {
  const [inputText, setInputText] = useState('');
  const imgRef = useRef<HTMLImageElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  // Send hardware key events
  const handleKey = (code: string) => {
    if (device) {
      window.electronAPI.sendKey(device.id, code);
    }
  };

  // Send text input to device
  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (device && inputText.trim()) {
      window.electronAPI.sendText(device.id, inputText);
      setInputText('');
    }
  };

  // Touch event coordinate calculation — map displayed image coords to actual device resolution
  const deviceWidth = device?.screenWidth || 1024;
  const deviceHeight = device?.screenHeight || 600;

  const handleMouseDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * deviceWidth;
    const y = ((e.clientY - rect.top) / rect.height) * deviceHeight;

    dragStartRef.current = { x, y, time: Date.now() };
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!imgRef.current || !dragStartRef.current || !device) return;
    const rect = imgRef.current.getBoundingClientRect();
    const endX = ((e.clientX - rect.left) / rect.width) * deviceWidth;
    const endY = ((e.clientY - rect.top) / rect.height) * deviceHeight;

    const startX = dragStartRef.current.x;
    const startY = dragStartRef.current.y;
    const duration = Date.now() - dragStartRef.current.time;

    const dx = Math.abs(endX - startX);
    const dy = Math.abs(endY - startY);

    if (dx < 10 && dy < 10) {
      // Tap gesture
      window.electronAPI.sendTap(device.id, startX, startY);
    } else {
      // Swipe gesture
      window.electronAPI.sendSwipe(device.id, startX, startY, endX, endY, Math.max(duration, 200));
    }

    dragStartRef.current = null;
  };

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
    <div className="flex-1 bg-[#161616] flex flex-col border-r border-[#2d2d2d] relative overflow-hidden">
      {/* Device Mirror Container */}
      <div className="flex-1 flex items-center justify-center p-4 relative overflow-hidden bg-radial-gradient">
        {frameUrl ? (
          <div className="relative max-h-full max-w-full flex items-center justify-center rounded-2xl overflow-hidden shadow-2xl border-4 border-[#2b2b2b] bg-black">
            <img
              ref={imgRef}
              src={frameUrl}
              alt="Android Screen"
              draggable={false}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
              className="max-h-[calc(100vh-220px)] object-contain cursor-pointer select-none rounded-lg"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-gray-500 gap-2">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-gray-400">Receiving screen stream...</span>
          </div>
        )}
      </div>

      {/* Text Input Injection Toolbar */}
      <div className="px-4 py-2 bg-[#202020] border-t border-[#2e2e2e] flex items-center gap-2">
        <form onSubmit={handleSendText} className="flex-1 flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type text to send to device..."
            className="flex-1 bg-[#151515] border border-[#333333] text-gray-200 text-xs px-3 py-1.5 rounded-lg focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg flex items-center gap-1 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </div>

      {/* Hardware Control Buttons Bar */}
      <div className="h-12 bg-[#1b1b1b] border-t border-[#2d2d2d] flex items-center justify-center gap-3 px-4">
        <button
          onClick={() => handleKey('4')} // KEYCODE_BACK = 4
          title="Back"
          className="p-2 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>


        <button
          onClick={() => handleKey('3')} // KEYCODE_HOME = 3
          title="Home"
          className="p-2 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors"
        >
          <Home className="w-4 h-4" />
        </button>

        <button
          onClick={() => handleKey('187')} // KEYCODE_APP_SWITCH = 187
          title="Recents"
          className="p-2 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors"
        >
          <Square className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-[#333333] mx-1" />

        <button
          onClick={() => handleKey('24')} // KEYCODE_VOLUME_UP = 24
          title="Volume Up"
          className="p-2 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors"
        >
          <Volume2 className="w-4 h-4" />
        </button>

        <button
          onClick={() => handleKey('25')} // KEYCODE_VOLUME_DOWN = 25
          title="Volume Down"
          className="p-2 hover:bg-[#2e2e2e] text-gray-300 rounded-lg transition-colors"
        >
          <VolumeX className="w-4 h-4" />
        </button>

        <button
          onClick={() => handleKey('26')} // KEYCODE_POWER = 26
          title="Power / Lock Screen"
          className="p-2 hover:bg-[#2e2e2e] text-red-400 hover:text-red-300 rounded-lg transition-colors"
        >
          <Power className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
