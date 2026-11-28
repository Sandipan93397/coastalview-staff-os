// Web Audio API Synthesizer and Screen Wake Lock Manager for Coastal View OS

class WebAlarmAudioManager {
  private audioCtx: AudioContext | null = null;
  private isRinging: boolean = false;
  private intervalId: any = null;
  private wakeLockSentinel: any = null;
  private isWakeLockRequested: boolean = false;

  private initAudio() {
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
  }

  // Play a single dual-frequency pulse (800Hz & 1000Hz chime)
  private playPulse(freq: number = 880, durationMs: number = 180) {
    try {
      this.initAudio();
      if (!this.audioCtx) return;

      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);

      gain.gain.setValueAtTime(0.25, this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + durationMs / 1000);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc.start();
      osc.stop(this.audioCtx.currentTime + durationMs / 1000);
    } catch {
      // Audio playback safe catch
    }
  }

  // Start continuous alarm loop
  public startAlarm(critical: boolean = false) {
    if (this.isRinging) return;
    this.isRinging = true;
    this.initAudio();

    let step = 0;
    const interval = critical ? 400 : 700;

    // Immediately play first tone & trigger Android haptic vibration
    this.playPulse(critical ? 1040 : 880, 200);
    this.triggerVibration(critical);

    this.intervalId = setInterval(() => {
      step = (step + 1) % 2;
      const freq = critical ? (step === 0 ? 1040 : 1320) : (step === 0 ? 880 : 1000);
      this.playPulse(freq, critical ? 150 : 200);
      if (step === 0) {
        this.triggerVibration(critical);
      }
    }, interval);
  }

  private triggerVibration(critical: boolean) {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        if (critical) {
          navigator.vibrate([400, 100, 400, 100, 800]);
        } else {
          navigator.vibrate([300, 150, 300, 150]);
        }
      } catch {}
    }
  }

  private stopVibration() {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(0);
      } catch {}
    }
  }

  // Stop alarm loop immediately (called on silence broadcast or claim)
  public stopAlarm() {
    this.isRinging = false;
    this.stopVibration();
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public getIsRinging(): boolean {
    return this.isRinging;
  }

  // Screen Wake Lock API
  public async enableWakeLock(): Promise<boolean> {
    this.isWakeLockRequested = true;
    if ("wakeLock" in navigator) {
      try {
        this.wakeLockSentinel = await (navigator as any).wakeLock.request("screen");
        this.wakeLockSentinel.addEventListener("release", () => {
          if (this.isWakeLockRequested && document.visibilityState === "visible") {
            // Re-acquire if released automatically by tab switch
            this.enableWakeLock().catch(() => {});
          }
        });
        return true;
      } catch (err) {
        console.warn("Screen wake lock request failed:", err);
        return false;
      }
    }
    return false;
  }

  public releaseWakeLock() {
    this.isWakeLockRequested = false;
    if (this.wakeLockSentinel) {
      this.wakeLockSentinel.release().catch(() => {});
      this.wakeLockSentinel = null;
    }
  }

  public isWakeLockActive(): boolean {
    return !!this.wakeLockSentinel && !this.wakeLockSentinel.released;
  }
}

export const WebAlarmAudio = new WebAlarmAudioManager();
