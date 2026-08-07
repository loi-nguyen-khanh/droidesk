import React from 'react';
import { X, Cpu, Mail, Calendar, User, Info, CheckCircle2, ShieldCheck } from 'lucide-react';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none">
      <div className="bg-[#1e1e1e] border border-[#333333] rounded-2xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#2e2e2e] flex items-center justify-between bg-[#181818]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-600/20 text-emerald-400 rounded-lg border border-emerald-800/50">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-gray-100">About Android Support Studio</h2>
              <span className="text-[11px] text-emerald-400 font-mono font-medium">Version 1.0.0</span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#2e2e2e] text-gray-400 hover:text-gray-200 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex flex-col gap-4 text-xs">
          {/* Author Card */}
          <div className="bg-[#141414] border border-[#2b2b2b] p-3.5 rounded-xl flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-gray-200 font-semibold border-b border-[#252525] pb-2">
              <User className="w-4 h-4 text-blue-400" />
              <span>Developer Information</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-gray-300 text-[11px]">
              <span className="text-gray-500 font-medium">Author:</span>
              <span className="col-span-2 font-semibold text-gray-100">Loi Nguyen</span>

              <span className="text-gray-500 font-medium">Release Date:</span>
              <span className="col-span-2 font-mono flex items-center gap-1 text-gray-300">
                <Calendar className="w-3 h-3 text-amber-400" />
                2026/08/07
              </span>

              <span className="text-gray-500 font-medium">Email:</span>
              <div className="col-span-2 font-mono flex flex-col gap-0.5 text-blue-400 break-all">
                <a
                  href="mailto:khanhloi2502@gmail.com"
                  className="hover:underline flex items-center gap-1"
                >
                  <Mail className="w-3 h-3 shrink-0" />
                  khanhloi2502@gmail.com
                </a>
                <a
                  href="mailto:loink@glamo.com.vn"
                  className="hover:underline flex items-center gap-1"
                >
                  <Mail className="w-3 h-3 shrink-0" />
                  loink@glamo.com.vn
                </a>
              </div>
            </div>
          </div>

          {/* Key Features Overview */}
          <div className="bg-[#141414] border border-[#2b2b2b] p-3.5 rounded-xl flex flex-col gap-2">
            <div className="flex items-center gap-2 text-gray-200 font-semibold border-b border-[#252525] pb-2">
              <Info className="w-4 h-4 text-emerald-400" />
              <span>Core Features</span>
            </div>

            <ul className="space-y-1.5 text-gray-300 text-[11px] pt-0.5">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Screen Mirroring &amp; Fast Interactive Touch Control</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Screen &amp; Audio Recording (1.0x Speed Wallclock)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Logcat Viewer &amp; Continuous Android Studio Style File Output</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>USB &amp; Wireless ADB Connection Support</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Customize Vysor JSON Config (Custom Buttons &amp; Shortcuts)</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-[#2e2e2e] bg-[#181818] flex items-center justify-between">
          <span className="text-[10px] text-gray-500 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-500" />
            Built with Electron &amp; React
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-[#252525] hover:bg-[#303030] text-gray-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
