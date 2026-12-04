import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";

interface AppVersionInfo {
  versionCode: number;
  versionName: string;
  apkAvailable: boolean;
  downloadUrl?: string;
}

export const AppUpdateButton: React.FC<{
  variant?: "dark" | "light";
}> = ({ variant = "light" }) => {
  const [remote, setRemote] = useState<AppVersionInfo | null>(null);

  const native = (window as any).CoastalStaffNative;
  const localCode =
    typeof native?.getAppVersionCode === "function"
      ? Number(native.getAppVersionCode())
      : 0;

  useEffect(() => {
    let active = true;
    fetch("/api/v1/app/version")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setRemote(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const hasUpdate = Boolean(
    remote?.apkAvailable && remote.versionCode > localCode
  );

  const handleClick = () => {
    if (typeof native?.checkForAppUpdate === "function") {
      native.checkForAppUpdate();
    } else {
      window.location.href = remote?.downloadUrl || "/download/staff.apk";
    }
  };

  const baseClass =
    variant === "dark"
      ? hasUpdate
        ? "bg-amber-500 text-gray-950 border-amber-400 hover:bg-amber-400 animate-pulse"
        : "border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700"
      : hasUpdate
        ? "bg-amber-400 text-slate-950 border border-amber-300 hover:bg-amber-300 animate-pulse"
        : "bg-white/15 text-white hover:bg-white/25";

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Check for App Update"
      title={
        hasUpdate
          ? `Update to v${remote?.versionName}`
          : "Check for App Update"
      }
      className={`px-2.5 py-2 min-h-[38px] rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${baseClass}`}
    >
      <Download className="w-3.5 h-3.5" />
      <span>{hasUpdate ? `Update v${remote?.versionName}` : "Update"}</span>
    </button>
  );
};
