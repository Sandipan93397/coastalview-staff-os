import React from "react";
import { DishIllustrationKind, resolveDishIllustrationKind } from "@coastal-view/shared";

/**
 * Original Coastal View SVG illustrations: Sun, Palm, Shell, Wave, and bespoke dish artwork.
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

function renderDishArtwork(kind: DishIllustrationKind): React.ReactNode {
  switch (kind) {
    case "chai_coffee":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FDF3E3" />
          <ellipse cx="60" cy="92" rx="34" ry="8" fill="#E6D5BC" />
          <ellipse cx="58" cy="86" rx="28" ry="6.5" fill="#FFFDF9" stroke="#C8A986" strokeWidth="1.5" />
          <path d="M36 52 H80 L74 82 C73 86 67 88 58 88 C49 88 43 86 42 82 Z" fill="#FFFFFF" stroke="#0E5A68" strokeWidth="2" />
          <path d="M80 57 C90 57 90 73 77 74" stroke="#0E5A68" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <ellipse cx="58" cy="52" rx="22" ry="5.5" fill="#A05A2C" />
          <ellipse cx="58" cy="51.5" rx="17" ry="3.5" fill="#C47B42" />
          <path d="M48 39 Q52 32 48 25 M58 37 Q62 29 58 22 M68 39 Q72 32 68 25" stroke="#8C6239" strokeOpacity="0.5" strokeWidth="2" strokeLinecap="round" />
          <circle cx="88" cy="89" r="6" fill="#D98A4E" />
        </>
      );
    case "paratha_puri":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FEF5E4" />
          <circle cx="58" cy="64" r="38" fill="#FFFFFF" stroke="#DFCFAF" strokeWidth="2" />
          <circle cx="55" cy="66" r="27" fill="#E8AC54" stroke="#B97324" strokeWidth="1.6" />
          <path d="M37 56 Q55 48 72 60 M36 69 Q56 64 74 74 M46 47 L56 85 M64 49 L48 82" stroke="#9C5716" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
          <circle cx="62" cy="57" r="4" fill="#15803D" fillOpacity="0.7" />
          <circle cx="88" cy="40" r="14" fill="#FFFDF8" stroke="#0E5A68" strokeWidth="1.6" />
          <circle cx="88" cy="40" r="10" fill="#F8FAFC" />
          <circle cx="88" cy="40" r="2.2" fill="#B91C1C" />
        </>
      );
    case "omelette_eggs":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FFF8E1" />
          <circle cx="60" cy="63" r="38" fill="#FFFFFF" stroke="#E2D6C5" strokeWidth="2" />
          <path d="M32 68 C32 45 88 45 88 68 C88 76 74 82 60 82 C46 82 32 76 32 68 Z" fill="#FBBF24" stroke="#D97706" strokeWidth="1.8" />
          <path d="M34 68 Q60 56 86 68" stroke="#F59E0B" strokeWidth="2" fill="none" />
          <circle cx="48" cy="62" r="2.3" fill="#DC2626" />
          <circle cx="64" cy="60" r="2.2" fill="#15803D" />
          <circle cx="72" cy="66" r="2" fill="#DC2626" />
          <circle cx="55" cy="70" r="2" fill="#15803D" />
          <rect x="44" y="34" width="20" height="14" rx="4" transform="rotate(-12 44 34)" fill="#FDE68A" stroke="#B45309" strokeWidth="1.4" />
        </>
      );
    case "veg_sandwich":
    case "chicken_sandwich":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#F8EFE2" />
          <ellipse cx="60" cy="92" rx="40" ry="10" fill="#FFFFFF" stroke="#DFCFAF" strokeWidth="1.8" />
          <path d="M28 76 L92 76 L84 85 L36 85 Z" fill="#E3A857" stroke="#9A5B1A" strokeWidth="1.5" />
          <path d="M30 71 Q45 66 60 71 T90 71" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" fill="none" />
          <rect x="34" y="64" width="52" height="5" rx="2" fill="#EF4444" />
          <rect x="32" y="58" width="56" height="5" rx="2" fill="#FDE047" />
          <path d="M26 57 L60 32 L94 57 Z" fill="#F4C77B" stroke="#9A5B1A" strokeWidth="1.8" />
          <line x1="60" y1="24" x2="60" y2="38" stroke="#78350F" strokeWidth="2.5" strokeLinecap="round" />
        </>
      );
    case "paneer_dal":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FDF1E4" />
          <ellipse cx="60" cy="90" rx="33" ry="8" fill="#E4D2BA" />
          <path d="M26 54 H94 L86 82 C84 88 73 91 60 91 C47 91 36 88 34 82 Z" fill="#8C3B19" stroke="#5A220C" strokeWidth="1.8" />
          <ellipse cx="60" cy="54" rx="34" ry="12" fill="#EA580C" stroke="#9A3412" strokeWidth="1.8" />
          <rect x="44" y="48" width="11" height="9" rx="2" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1" />
          <rect x="62" y="52" width="11" height="9" rx="2" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1" />
          <rect x="52" y="42" width="10" height="8" rx="2" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="1" />
          <path d="M44 57 Q60 63 76 54" stroke="#FFFBEB" strokeWidth="2" strokeLinecap="round" fill="none" />
          <circle cx="60" cy="48" r="2.5" fill="#15803D" />
          <circle cx="69" cy="47" r="2" fill="#16A34A" />
        </>
      );
    case "biryani_rice":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FEF4DF" />
          <circle cx="60" cy="64" r="39" fill="#FFFFFF" stroke="#E2D2B5" strokeWidth="2" />
          <ellipse cx="60" cy="68" rx="30" ry="20" fill="#FDE68A" />
          <ellipse cx="58" cy="56" rx="24" ry="14" fill="#FEF3C7" />
          <path d="M44 58 L50 53 M62 52 L69 57 M52 66 L60 62 M68 66 L74 61 M42 68 L48 64" stroke="#D97706" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="48" cy="60" r="4.5" fill="#B45309" />
          <circle cx="71" cy="61" r="4.5" fill="#92400E" />
          <ellipse cx="61" cy="47" rx="7" ry="4.5" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <ellipse cx="61" cy="47" rx="3.2" ry="2.2" fill="#F59E0B" />
          <circle cx="53" cy="49" r="2.5" fill="#15803D" />
        </>
      );
    case "chowmin":
    case "noodles":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#F2F7F6" />
          <path d="M26 56 H94 L84 85 C81 91 71 93 60 93 C49 93 39 91 36 85 Z" fill="#0E5A68" />
          <ellipse cx="60" cy="56" rx="34" ry="12" fill="#FBBF24" stroke="#B45309" strokeWidth="1.5" />
          <path d="M36 56 Q48 48 60 56 T84 56 M38 61 Q50 53 62 61 T82 61 M42 50 Q54 44 66 50 T78 50" stroke="#D97706" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <circle cx="48" cy="52" r="2.8" fill="#DC2626" />
          <circle cx="67" cy="53" r="2.8" fill="#16A34A" />
          <circle cx="58" cy="48" r="2.5" fill="#EA580C" />
          <line x1="70" y1="26" x2="94" y2="52" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
          <line x1="78" y1="23" x2="97" y2="48" stroke="#92400E" strokeWidth="2.6" strokeLinecap="round" />
        </>
      );
    case "coastal_fish":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#E7F4F7" />
          <ellipse cx="60" cy="64" rx="42" ry="30" fill="#FFFFFF" stroke="#0E5A68" strokeWidth="2" />
          <path d="M30 64 C42 44 74 44 86 60 L96 52 L93 64 L96 76 L86 68 C74 84 42 84 30 64 Z" fill="#D97706" stroke="#92400E" strokeWidth="1.8" />
          <line x1="48" y1="53" x2="55" y2="75" stroke="#78350F" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="60" y1="51" x2="67" y2="77" stroke="#78350F" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="40" cy="61" r="2.2" fill="#FFFBEB" />
          <path d="M32 82 A10 10 0 0 0 49 84 Z" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.3" />
          <circle cx="72" cy="44" r="3" fill="#16A34A" />
        </>
      );
    case "tandoori_tikka":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FCEEEB" />
          <ellipse cx="60" cy="66" rx="40" ry="28" fill="#1E293B" stroke="#475569" strokeWidth="2" />
          <line x1="28" y1="84" x2="92" y2="42" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="38" y="64" width="16" height="13" rx="5" transform="rotate(-32 38 64)" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.2" />
          <rect x="54" y="54" width="16" height="13" rx="5" transform="rotate(-32 54 54)" fill="#EA580C" stroke="#7F1D1D" strokeWidth="1.2" />
          <rect x="70" y="44" width="15" height="12" rx="5" transform="rotate(-32 70 44)" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="1.2" />
          <circle cx="78" cy="76" r="9" fill="#22C55E" stroke="#FFFFFF" strokeWidth="1.5" />
          <circle cx="38" cy="46" r="6" fill="none" stroke="#F5D0FE" strokeWidth="2" />
        </>
      );
    case "chicken_curry":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FCEEE8" />
          <path d="M26 56 H94 L85 85 C83 90 72 93 60 93 C48 93 37 90 35 85 Z" fill="#FFFDF9" stroke="#C2410C" strokeWidth="2" />
          <ellipse cx="60" cy="56" rx="34" ry="12" fill="#C2410C" stroke="#7C2D12" strokeWidth="1.6" />
          <ellipse cx="50" cy="54" rx="10" ry="6" fill="#9A3412" />
          <ellipse cx="70" cy="57" rx="9" ry="5.5" fill="#7C2D12" />
          <circle cx="60" cy="50" r="3" fill="#16A34A" />
          <circle cx="67" cy="49" r="2.2" fill="#22C55E" />
          <path d="M44 58 Q60 65 76 58" stroke="#F97316" strokeWidth="2" fill="none" strokeLinecap="round" />
        </>
      );
    case "pakora_snacks":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FEF3DF" />
          <circle cx="60" cy="66" r="38" fill="#FFFFFF" stroke="#E2D2B5" strokeWidth="2" />
          <rect x="44" y="34" width="6" height="28" rx="2" transform="rotate(-14 44 34)" fill="#FACC15" stroke="#CA8A04" strokeWidth="1" />
          <rect x="54" y="32" width="6" height="30" rx="2" transform="rotate(6 54 32)" fill="#FDE047" stroke="#CA8A04" strokeWidth="1" />
          <rect x="65" y="35" width="6" height="26" rx="2" transform="rotate(18 65 35)" fill="#FACC15" stroke="#CA8A04" strokeWidth="1" />
          <circle cx="48" cy="68" r="10" fill="#D97706" stroke="#92400E" strokeWidth="1.4" />
          <circle cx="66" cy="70" r="11" fill="#EA580C" stroke="#9A3412" strokeWidth="1.4" />
          <circle cx="57" cy="58" r="9.5" fill="#F59E0B" stroke="#92400E" strokeWidth="1.4" />
          <circle cx="84" cy="76" r="8" fill="#16A34A" stroke="#FFFFFF" strokeWidth="1.5" />
        </>
      );
    case "mocktail":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#E3F6FA" />
          <line x1="68" y1="22" x2="58" y2="56" stroke="#EF4444" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M40 38 H80 L72 90 C71 94 66 96 60 96 C54 96 49 94 48 90 Z" fill="#FFFFFF" fillOpacity="0.65" stroke="#0E5A68" strokeWidth="2" />
          <path d="M43 52 H77 L71 88 C70 91 66 93 60 93 C54 93 50 91 49 88 Z" fill="#06B6D4" fillOpacity="0.85" />
          <rect x="49" y="56" width="10" height="10" rx="2" transform="rotate(12 49 56)" fill="#ECFEFF" fillOpacity="0.7" />
          <rect x="61" y="62" width="10" height="10" rx="2" transform="rotate(-15 61 62)" fill="#ECFEFF" fillOpacity="0.7" />
          <circle cx="79" cy="39" r="9" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          <circle cx="53" cy="46" r="4" fill="#16A34A" />
        </>
      );
    case "salad_raita":
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#ECFDF5" />
          <circle cx="60" cy="64" r="38" fill="#FFFFFF" stroke="#BBF7D0" strokeWidth="2" />
          <circle cx="48" cy="58" r="14" fill="#4ADE80" />
          <circle cx="69" cy="56" r="13" fill="#22C55E" />
          <circle cx="58" cy="70" r="14" fill="#86EFAC" />
          <circle cx="50" cy="62" r="7" fill="#EF4444" stroke="#FCA5A5" strokeWidth="1.4" />
          <circle cx="70" cy="66" r="7" fill="#22C55E" stroke="#DCFCE7" strokeWidth="1.8" />
          <path d="M54 49 A9 9 0 0 0 68 49 Z" fill="#FACC15" />
        </>
      );
    case "thali":
    default:
      return (
        <>
          <rect width="120" height="120" rx="16" fill="#FBF2E3" />
          <circle cx="60" cy="62" r="42" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="2.2" />
          <circle cx="60" cy="62" r="36" fill="#F8FAFC" />
          {/* Rice mound */}
          <ellipse cx="58" cy="73" rx="19" ry="13" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
          {/* Top 3 colorful katoris */}
          <circle cx="40" cy="45" r="10" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          <circle cx="60" cy="39" r="10" fill="#EA580C" stroke="#9A3412" strokeWidth="1.5" />
          <circle cx="80" cy="45" r="10" fill="#16A34A" stroke="#166534" strokeWidth="1.5" />
          {/* Papad & lime */}
          <path d="M74 64 L89 72 L78 82 Z" fill="#FDE68A" stroke="#D97706" strokeWidth="1.2" />
          <circle cx="38" cy="73" r="5" fill="#BEF264" stroke="#65A30D" strokeWidth="1" />
        </>
      );
  }
}

export const DishIllustrationPlaceholder: React.FC<{
  itemName?: string;
  categoryName?: string;
  diet?: string;
  className?: string;
}> = ({ itemName = "", categoryName = "", diet = "V", className = "w-full h-full" }) => {
  const kind = resolveDishIllustrationKind({ name: itemName, categoryName, diet });
  return (
    <svg viewBox="0 0 120 120" fill="none" aria-hidden="true" className={className}>
      {renderDishArtwork(kind)}
    </svg>
  );
};
