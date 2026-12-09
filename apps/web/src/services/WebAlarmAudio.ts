// Web Audio API Synthesizer and Screen Wake Lock Manager for Coastal View OS

type AutoplayListener = (blocked: boolean) => void;
type UnlockListener = (unlocked: boolean) => void;
const SOUND_ENABLED_KEY = "coastal_alarm_sound_enabled";

class WebAlarmAudioManager {
  private audioCtx: AudioContext | null = null;
  private isRinging: boolean = false;
  private isCritical: boolean = false;
  public currentTitle: string = "Hotel Staff Alarm";
  private currentAlarmId: string = "";
  private intervalId: any = null;
  private wakeLockSentinel: any = null;
  private isWakeLockRequested: boolean = false;
  private listenersAttached: boolean = false;
  private autoplayListeners: Set<AutoplayListener> = new Set();
  private unlockListeners: Set<UnlockListener> = new Set();
  private lastAutoplayBlockedState: boolean = false;
  private lastUnlockedState: boolean = false;

  constructor() {
    this.setupGlobalGestureListeners();
    if (typeof window !== "undefined" && localStorage.getItem(SOUND_ENABLED_KEY) === "true") {
      this.initAudio();
    }
  }

  // Proactively attach user gesture & visibility listeners so the moment staff taps or wakes the screen,
  // suspended/uninitialized AudioContext immediately resumes and never stays stuck muted.
  private setupGlobalGestureListeners() {
    if (this.listenersAttached || typeof window === "undefined") return;
    this.listenersAttached = true;

    const resumeOnGesture = () => {
      const wantsSound = localStorage.getItem(SOUND_ENABLED_KEY) === "true";
      if (!this.audioCtx && (wantsSound || this.isRinging)) {
        this.initAudio();
      }
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        this.audioCtx.resume().then(() => {
          this.checkAutoplayState();
        }).catch(() => {});
      }
      if (this.audioCtx && this.audioCtx.state === "running") {
        this.checkAutoplayState();
      }
    };

    const events = ["pointerdown", "touchstart", "touchend", "mousedown", "keydown", "click"];
    events.forEach(evt => {
      window.addEventListener(evt, resumeOnGesture, { passive: true });
      document.addEventListener(evt, resumeOnGesture, { passive: true });
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && localStorage.getItem(SOUND_ENABLED_KEY) === "true") {
        resumeOnGesture();
      }
    });
  }

  public subscribeAutoplayBlocked(listener: AutoplayListener): () => void {
    this.autoplayListeners.add(listener);
    listener(this.isAutoplayBlocked());
    return () => {
      this.autoplayListeners.delete(listener);
    };
  }

  public subscribeUnlockState(listener: UnlockListener): () => void {
    this.unlockListeners.add(listener);
    listener(this.isAudioUnlocked());
    return () => {
      this.unlockListeners.delete(listener);
    };
  }

  private checkAutoplayState() {
    const blocked = this.isAutoplayBlocked();
    if (blocked !== this.lastAutoplayBlockedState) {
      this.lastAutoplayBlockedState = blocked;
      this.autoplayListeners.forEach(fn => fn(blocked));
    }
    const unlocked = this.isAudioUnlocked();
    if (unlocked !== this.lastUnlockedState) {
      this.lastUnlockedState = unlocked;
      this.unlockListeners.forEach(fn => fn(unlocked));
    }
  }

  public isAutoplayBlocked(): boolean {
    if (!this.isRinging) return false;
    if (!this.audioCtx) return true;
    return this.audioCtx.state === "suspended";
  }

  private initAudio() {
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().then(() => {
        this.checkAutoplayState();
      }).catch(() => {
        this.checkAutoplayState();
      });
    }
  }

  // Play a single dual-frequency pulse (800Hz & 1000Hz chime)
  private playPulse(freq: number = 880, durationMs: number = 180) {
    try {
      this.initAudio();
      if (!this.audioCtx) return;

      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().then(() => this.checkAutoplayState()).catch(() => {});
        this.checkAutoplayState();
        return;
      }

      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);

      gain.gain.setValueAtTime(0.35, this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + durationMs / 1000);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc.start();
      osc.stop(this.audioCtx.currentTime + durationMs / 1000);
      this.checkAutoplayState();
    } catch {
      // Audio playback safe catch
    }
  }

  // Start continuous alarm loop
  public startAlarm(
    critical: boolean = false,
    title: string = "Hotel Staff Alarm",
    details?: { alarmId?: string; items?: string; room?: string; guest?: string }
  ) {
    const prevCritical = this.isCritical;
    const prevAlarmId = this.currentAlarmId;
    this.isCritical = critical;
    this.currentTitle = title;
    this.currentAlarmId = details?.alarmId || "";

    // Trigger Android Native alarm service if inside the Android Staff App
    if (typeof window !== "undefined") {
      const native = (window as any).CoastalStaffNative;
      if (native?.onAlarmStateChangedV2) {
        try {
          native.onAlarmStateChangedV2(
            true,
            critical,
            title,
            details?.alarmId || "",
            details?.items || "",
            details?.room || "",
            details?.guest || ""
          );
        } catch (e) {
          console.warn("Native bridge onAlarmStateChangedV2 failed:", e);
        }
      } else if (native?.onAlarmStateChanged) {
        try {
          native.onAlarmStateChanged(true, critical, title);
        } catch (e) {
          console.warn("Native bridge onAlarmStateChanged failed:", e);
        }
      }
    }

    if (this.isRinging) {
      if (prevCritical === critical && prevAlarmId === this.currentAlarmId && this.intervalId) {
        return;
      }
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
    }

    this.isRinging = true;
    this.initAudio();

    let step = 0;
    const interval = critical ? 400 : 700;

    // Immediately play first tone & trigger Android haptic vibration
    this.playPulse(critical ? 1040 : 880, 200);
    this.triggerVibration(critical);

    this.intervalId = setInterval(() => {
      step = (step + 1) % 2;
      const freq = this.isCritical ? (step === 0 ? 1040 : 1320) : (step === 0 ? 880 : 1000);
      this.playPulse(freq, this.isCritical ? 150 : 200);
      if (step === 0) {
        this.triggerVibration(this.isCritical);
      }
    }, interval);

    this.checkAutoplayState();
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

  // Stop alarm loop immediately (called on silence broadcast, claim, or user mute)
  public stopAlarm() {
    this.isRinging = false;
    this.currentAlarmId = "";
    this.stopVibration();

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    // Stop native Android alarm if inside Staff App
    if (typeof window !== "undefined") {
      const native = (window as any).CoastalStaffNative;
      if (native?.onAlarmStateChanged) {
        try {
          native.onAlarmStateChanged(false, false, "");
        } catch {}
      }
      if (native?.stopAlarmNow) {
        try {
          native.stopAlarmNow();
        } catch {}
      }
    }

    this.checkAutoplayState();
  }

  public getIsRinging(): boolean {
    return this.isRinging;
  }

  public getCurrentTitle(): string {
    return this.currentTitle;
  }

  /** Plays a single short chime (for NORMAL priority) without looping or triggering native Android alarm service */
  public playChime() {
    this.playPulse(784, 160);
    setTimeout(() => this.playPulse(1046, 180), 170);
  }

  /** Distinct local-only test tone (never loops endlessly, never creates server records) */
  public playTestChime() {
    this.playPulse(587, 140);
    setTimeout(() => this.playPulse(784, 140), 180);
    setTimeout(() => this.playPulse(988, 220), 360);
  }

  // Audio Unlock / Pre-activation
  public async unlockAudio(): Promise<boolean> {
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem(SOUND_ENABLED_KEY, "true");
      }
      this.initAudio();
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }
      // Play brief pulse to firmly unlock browser policy
      this.playPulse(520, 30);
      this.checkAutoplayState();
      return this.isAudioUnlocked();
    } catch {
      return false;
    }
  }

  public isAudioUnlocked(): boolean {
    return !!this.audioCtx && this.audioCtx.state === "running";
  }

  // Spoken voice announcements using Web Speech API
  public speak(text: string) {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        console.warn("Speech synthesis error:", err);
      }
    }
  }

  // Screen Wake Lock API
  public async enableWakeLock(): Promise<boolean> {
    this.isWakeLockRequested = true;
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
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
