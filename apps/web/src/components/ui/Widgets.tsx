import React from "react";

interface ProgressRingProps {
  progress: number; // 0 to 100
  size?: number;
  strokeWidth?: number;
  label?: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  progress,
  size = 64,
  strokeWidth = 6,
  label
}) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative inline-flex items-center justify-center">
        <svg width={size} height={size} className="transform -rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#e1d8c6"
            strokeWidth={strokeWidth}
            fill="transparent"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#1f7a4d"
            strokeWidth={strokeWidth}
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            className="transition-all duration-500 ease-out"
          />
        </svg>
        <span className="absolute text-xs font-bold text-[#1b2a22]">
          {Math.round(progress)}%
        </span>
      </div>
      {label && <span className="text-[11px] text-[#6b7468] mt-1">{label}</span>}
    </div>
  );
};

interface AlarmBannerProps {
  room: string;
  guestName: string;
  items: string;
  onAccept: () => void;
  onReject: () => void;
}

export const AlarmBanner: React.FC<AlarmBannerProps> = ({
  room,
  guestName,
  items,
  onAccept,
  onReject
}) => {
  return (
    <div className="bg-[#d4343a] text-white p-3 rounded-xl shadow-lg flex items-center justify-between animate-pulse">
      <div className="flex items-center gap-3">
        <span className="text-2xl">🔔</span>
        <div>
          <div className="font-bold text-sm tracking-wide">
            NEW ORDER · ROOM {room} ({guestName})
          </div>
          <div className="text-xs text-white/90">{items}</div>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          onClick={onAccept}
          className="bg-white text-[#1f7a4d] font-bold px-3 py-1.5 rounded-lg text-xs hover:bg-neutral-100 min-h-[44px]"
        >
          ACCEPT
        </button>
        <button
          onClick={onReject}
          className="bg-black/30 text-white font-bold px-3 py-1.5 rounded-lg text-xs hover:bg-black/40 min-h-[44px]"
        >
          REJECT
        </button>
      </div>
    </div>
  );
};
