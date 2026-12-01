const DEVICE_STORAGE_KEY = "coastal_web_device_id";

export function getWebDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!existing) {
      existing =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `web_${Math.random().toString(36).slice(2)}_${Date.now()}`;
      localStorage.setItem(DEVICE_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return "web_fallback_device";
  }
}
