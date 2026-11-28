import React from "react";
import clsx from "clsx";

interface StatTileProps {
  label: string;
  value: string | number;
  highlight?: boolean;
  subtext?: string;
}

export const StatTile: React.FC<StatTileProps> = ({ label, value, highlight, subtext }) => {
  return (
    <div className="bg-[#f3ece0] rounded-lg p-2.5 text-center border border-[#e1d8c6]/60">
      <span className="block text-xs font-medium text-[#6b7468]">{label}</span>
      <b className={clsx("block text-xl font-bold mt-0.5", highlight ? "text-[#1f7a4d]" : "text-[#1b2a22]")}>
        {value}
      </b>
      {subtext && <span className="block text-[10px] text-[#6b7468] mt-0.5">{subtext}</span>}
    </div>
  );
};

interface ColourTileProps {
  title: string;
  icon: string;
  colorHex: string;
  badgeCount?: number;
  onClick?: () => void;
}

export const ColourTile: React.FC<ColourTileProps> = ({
  title,
  icon,
  colorHex,
  badgeCount,
  onClick
}) => {
  return (
    <button
      onClick={onClick}
      style={{
        background: `linear-gradient(135deg, ${colorHex}38, ${colorHex}14)`
      }}
      className="relative flex flex-col items-center justify-center h-[74px] rounded-xl text-xs font-semibold text-[#1b2a22] border border-[#e1d8c6]/80 hover:brightness-95 transition-all shadow-xs cursor-pointer min-h-[44px]"
    >
      <span className="text-xl mb-0.5">{icon}</span>
      <span>{title}</span>
      {badgeCount !== undefined && badgeCount > 0 && (
        <span className="absolute top-1.5 right-1.5 bg-[#d4343a] text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
          {badgeCount}
        </span>
      )}
    </button>
  );
};
