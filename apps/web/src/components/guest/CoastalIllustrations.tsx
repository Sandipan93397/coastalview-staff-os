import React from "react";

/**
 * Original Coastal View SVG illustrations: Sun, Palm, Shell, Wave, and dish placeholders.
 */
export const CoastalSunPalmSvg: React.FC<{ className?: string }> = ({ className = "w-16 h-16" }) => (
  <svg viewBox="0 0 96 96" fill="none" aria-hidden="true" className={className}>
    <circle cx="66" cy="28" r="14" fill="#F59E0B" opacity="0.9" />
    <circle cx="66" cy="28" r="20" stroke="#FBBF24" strokeWidth="1.5" strokeDasharray="3 4" opacity="0.65" />
    <path
      d="M28 76 C28 54, 34 40, 40 30"
      stroke="#0E5A68"
      strokeWidth="4"
      strokeLinecap="round"
    />
    <path d="M40 30 C28 24, 18 28, 12 36 C22 34, 31 33, 40 30Z" fill="#0E5A68" />
    <path d="M40 30 C32 18, 22 14, 14 16 C24 20, 32 25, 40 30Z" fill="#167C8C" />
    <path d="M40 30 C46 18, 56 15, 64 19 C54 22, 47 26, 40 30Z" fill="#0E5A68" />
    <path d="M40 30 C52 27, 62 32, 66 41 C56 36, 48 33, 40 30Z" fill="#167C8C" />
    <path d="M8 78 Q30 70 52 78 T90 78" stroke="#122B4A" strokeWidth="2.5" strokeLinecap="round" opacity="0.28" />
  </svg>
);

export const CoastalWaveDividerSvg: React.FC<{ className?: string }> = ({ className = "w-full h-5" }) => (
  <svg viewBox="0 0 1200 40" preserveAspectRatio="none" fill="none" aria-hidden="true" className={className}>
    <path
      d="M0 24 C180 4, 360 40, 600 22 C840 4, 1020 38, 1200 18 L1200 40 L0 40 Z"
      fill="#FDFBF7"
    />
    <path
      d="M0 24 C180 4, 360 40, 600 22 C840 4, 1020 38, 1200 18"
      stroke="#0E5A68"
      strokeOpacity="0.2"
      strokeWidth="2"
    />
  </svg>
);

export const CoastalShellIcon: React.FC<{ className?: string }> = ({ className = "w-6 h-6" }) => (
  <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
    <path
      d="M16 6 C9 6, 4 11.5, 4 18 C4 22, 7.5 25, 11 26 L13 28 H19 L21 26 C24.5 25, 28 22, 28 18 C28 11.5, 23 6, 16 6Z"
      fill="#FBE7D3"
      stroke="#0E5A68"
      strokeWidth="1.6"
    />
    <path d="M16 6 V26 M10.5 8.5 L14 26 M21.5 8.5 L18 26 M6.5 13 L12.5 25.5 M25.5 13 L19.5 25.5" stroke="#0E5A68" strokeWidth="1.1" strokeOpacity="0.55" />
  </svg>
);

export const DishIllustrationPlaceholder: React.FC<{
  categoryName?: string;
  diet?: string;
  className?: string;
}> = ({ categoryName = "", diet = "V", className = "w-full h-full" }) => {
  const lower = categoryName.toLowerCase();
  const accent = diet === "N" ? "#B91C1C" : diet === "E" ? "#B45309" : "#15803D";
  const bg = lower.includes("mocktail") || lower.includes("drink") || lower.includes("tea")
    ? "#E6F4F6"
    : lower.includes("breakfast")
      ? "#FEF3C7"
      : "#F6EFE4";

  return (
    <svg viewBox="0 0 120 120" fill="none" aria-hidden="true" className={className}>
      <rect width="120" height="120" rx="16" fill={bg} />
      <circle cx="60" cy="64" r="34" fill="#FFFFFF" stroke="#E2D6C5" strokeWidth="2" />
      <circle cx="60" cy="64" r="24" fill="#FAF6EF" stroke={accent} strokeOpacity="0.3" strokeWidth="1.5" strokeDasharray="3 3" />
      <path d="M44 64 C48 54, 72 54, 76 64" stroke="#0E5A68" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="53" cy="60" r="3" fill={accent} fillOpacity="0.75" />
      <circle cx="65" cy="59" r="3.5" fill="#D95D14" fillOpacity="0.8" />
      <circle cx="60" cy="66" r="3" fill="#0E5A68" fillOpacity="0.7" />
      <path d="M50 38 Q52 32 50 28 M60 36 Q62 30 60 26 M70 38 Q72 32 70 28" stroke="#0E5A68" strokeOpacity="0.4" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
};
