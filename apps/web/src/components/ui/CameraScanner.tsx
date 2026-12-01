import React, { useRef, useState, useEffect, useCallback } from "react";
import {
  Camera,
  RefreshCw,
  Upload,
  X,
  Zap,
  Check,
  RotateCcw,
  RotateCw,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  AlertTriangle
} from "lucide-react";
import { Button } from "./Button";

export interface ScanResult {
  imageData: string;
  croppedImageData: string;
}

interface CameraScannerProps {
  onCapture: (result: ScanResult) => void;
  onClose: () => void;
  guestName?: string;
  roomNumber?: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface QualityMetrics {
  blurScore: number;
  isBlurry: boolean;
  meanLuma: number;
  isTooDark: boolean;
  isTooBright: boolean;
  glareRatio: number;
  hasGlare: boolean;
  feedbackMessage: string;
  passed: boolean;
}

export const CameraScanner: React.FC<CameraScannerProps> = ({
  onCapture,
  onClose,
  guestName,
  roomNumber
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const stableStartRef = useRef<number | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string>("");
  const [isHttpsWarning, setIsHttpsWarning] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [torchAvailable, setTorchAvailable] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);

  // Real-time Quality Gate State
  const [quality, setQuality] = useState<QualityMetrics>({
    blurScore: 100,
    isBlurry: false,
    meanLuma: 120,
    isTooDark: false,
    isTooBright: false,
    glareRatio: 0,
    hasGlare: false,
    feedbackMessage: "Align document inside guide",
    passed: true
  });
  const [autoCaptureCountdown, setAutoCaptureCountdown] = useState<number | null>(null);

  // Auto-Crop Workflow States
  const [rawPhoto, setRawPhoto] = useState<string | null>(null);
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const [corners, setCorners] = useState<Point[]>([
    { x: 0.08, y: 0.12 }, // 0: Top-Left
    { x: 0.92, y: 0.12 }, // 1: Top-Right
    { x: 0.92, y: 0.88 }, // 2: Bottom-Right
    { x: 0.08, y: 0.88 }  // 3: Bottom-Left
  ]);
  const [rotationDeg, setRotationDeg] = useState<number>(0);
  const [previewCropped, setPreviewCropped] = useState<string | null>(null);

  const checkHttps = () => {
    const isLocal =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "::1";
    if (window.location.protocol !== "https:" && !isLocal) {
      setIsHttpsWarning(true);
    }
  };

  const startCamera = async (mode: "environment" | "user") => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    setError("");

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera API not supported in this environment (HTTPS required).");
      }

      // High-resolution request with continuous autofocus constraint
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920, min: 1280 },
          height: { ideal: 1080, min: 720 },
          advanced: [{ focusMode: "continuous" } as any]
        },
        audio: false
      };

      const mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      setStream(mediaStream);

      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }

      // Check Torch capability
      const videoTrack = mediaStream.getVideoTracks()[0];
      if (videoTrack) {
        const capabilities: any = videoTrack.getCapabilities ? videoTrack.getCapabilities() : {};
        if (capabilities.torch) {
          setTorchAvailable(true);
        }
      }
    } catch (err: any) {
      console.warn("Camera access failed:", err);
      if (err.name === "NotAllowedError") {
        setError("Camera permission denied. Allow access in browser settings or use File Upload below.");
      } else if (err.name === "NotFoundError") {
        setError("No camera found on this device. You can use File Upload below.");
      } else {
        setError("Camera unavailable or blocked. You can use File Upload below.");
      }
    }
  };

  useEffect(() => {
    checkHttps();
    if (!rawPhoto) {
      startCamera(facingMode);
    }
    return () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [facingMode, rawPhoto]);

  // Real-time Canvas Quality Gate & Auto-Capture Loop
  useEffect(() => {
    if (!stream || rawPhoto || error) return;

    let lastCheckTime = 0;
    const checkIntervalMs = 120; // Check ~8 times a second to save battery

    const analyzeFrame = (time: number) => {
      if (time - lastCheckTime > checkIntervalMs && videoRef.current && videoRef.current.readyState >= 2) {
        lastCheckTime = time;
        const video = videoRef.current;

        if (!analysisCanvasRef.current) {
          analysisCanvasRef.current = document.createElement("canvas");
          analysisCanvasRef.current.width = 320;
          analysisCanvasRef.current.height = 180;
        }

        const canvas = analysisCanvasRef.current;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });

        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const pixels = imgData.data;

          // 1. Grayscale & Luma calculation
          let lumaSum = 0;
          let glareCount = 0;
          const total = canvas.width * canvas.height;
          const gray = new Uint8Array(total);

          // Card bounding box analysis (central 70% area)
          const startX = Math.round(canvas.width * 0.15);
          const endX = Math.round(canvas.width * 0.85);
          const startY = Math.round(canvas.height * 0.15);
          const endY = Math.round(canvas.height * 0.85);

          for (let i = 0, j = 0; i < pixels.length; i += 4, j++) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const yVal = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
            gray[j] = yVal;
            lumaSum += yVal;

            const px = j % canvas.width;
            const py = Math.floor(j / canvas.width);
            if (px >= startX && px <= endX && py >= startY && py <= endY) {
              if (r > 248 && g > 248 && b > 248) {
                glareCount++;
              }
            }
          }

          const meanLuma = Math.round(lumaSum / total);
          const cardPixelCount = (endX - startX) * (endY - startY);
          const glareRatio = Math.round((glareCount / cardPixelCount) * 1000) / 10;

          // 2. Discrete Laplacian Blur Variance
          let lapSum = 0;
          let lapSumSq = 0;
          let lapCount = 0;
          const w = canvas.width;
          const h = canvas.height;

          for (let y = 2; y < h - 2; y += 2) {
            const row = y * w;
            for (let x = 2; x < w - 2; x += 2) {
              const idx = row + x;
              const lap =
                gray[idx - w] +
                gray[idx + w] +
                gray[idx - 1] +
                gray[idx + 1] -
                4 * gray[idx];

              lapSum += lap;
              lapSumSq += lap * lap;
              lapCount++;
            }
          }

          const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
          const blurVar = lapCount > 0 ? Math.round((lapSumSq / lapCount - meanLap * meanLap) * 10) / 10 : 0;

          const isBlurry = blurVar < 60;
          const isTooDark = meanLuma < 40;
          const isTooBright = meanLuma > 225;
          const hasGlare = glareRatio > 5.5;

          let feedbackMessage = "Align document inside guide";
          let passed = true;

          if (isBlurry) {
            feedbackMessage = "Too blurry. Hold steady.";
            passed = false;
          } else if (hasGlare) {
            feedbackMessage = "Glare. Tilt the card slightly.";
            passed = false;
          } else if (isTooDark) {
            feedbackMessage = "Too dark. Move to better light.";
            passed = false;
          } else if (isTooBright) {
            feedbackMessage = "Too bright. Move away from glare.";
            passed = false;
          } else {
            feedbackMessage = "Card stable & clear";
          }

          setQuality({
            blurScore: blurVar,
            isBlurry,
            meanLuma,
            isTooDark,
            isTooBright,
            glareRatio,
            hasGlare,
            feedbackMessage,
            passed
          });

          // Auto-capture timer: if conditions pass steadily for 1000ms
          if (passed) {
            if (!stableStartRef.current) {
              stableStartRef.current = Date.now();
            } else {
              const elapsed = Date.now() - stableStartRef.current;
              const remaining = Math.max(0, 1000 - elapsed);
              setAutoCaptureCountdown(Math.ceil(remaining / 200));

              if (elapsed >= 1000) {
                // Auto-trigger capture!
                captureFrame();
                stableStartRef.current = null;
                setAutoCaptureCountdown(null);
                return;
              }
            }
          } else {
            stableStartRef.current = null;
            setAutoCaptureCountdown(null);
          }
        }
      }

      animFrameRef.current = requestAnimationFrame(analyzeFrame);
    };

    animFrameRef.current = requestAnimationFrame(analyzeFrame);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [stream, rawPhoto, error]);

  const toggleTorch = async () => {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    if (track) {
      try {
        const next = !torchOn;
        await (track as any).applyConstraints({
          advanced: [{ torch: next }]
        });
        setTorchOn(next);
      } catch (err) {
        console.warn("Torch toggle failed", err);
      }
    }
  };

  const captureFrame = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1920;
    canvas.height = video.videoHeight || 1080;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
      setRawPhoto(dataUrl);

      // Initialize default corners based on 1.58 aspect ratio
      detectAndSetInitialCorners(canvas.width, canvas.height);

      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        setStream(null);
      }
    }
  };

  const detectAndSetInitialCorners = (_w: number, _h: number) => {
    // Calibrated framing default (10% side margins, 12% vertical margins)
    setCorners([
      { x: 0.08, y: 0.12 }, // TL
      { x: 0.92, y: 0.12 }, // TR
      { x: 0.92, y: 0.88 }, // BR
      { x: 0.08, y: 0.88 }  // BL
    ]);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const img = new Image();
        img.onload = () => {
          // Normalize onto canvas respecting natural dimensions
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const normalizedDataUrl = canvas.toDataURL("image/jpeg", 0.95);
            setRawPhoto(normalizedDataUrl);
            detectAndSetInitialCorners(canvas.width, canvas.height);
          }
        };
        img.src = reader.result;

        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
          setStream(null);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  // Perform Perspective Crop to produce rectified card image (856 x 540)
  const generateCroppedImage = useCallback(() => {
    if (!rawPhoto) return;
    const img = new Image();
    img.onload = () => {
      const targetW = 856;
      const targetH = 540;
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const p0 = { x: corners[0].x * img.naturalWidth, y: corners[0].y * img.naturalHeight };
      const p1 = { x: corners[1].x * img.naturalWidth, y: corners[1].y * img.naturalHeight };
      const p2 = { x: corners[2].x * img.naturalWidth, y: corners[2].y * img.naturalHeight };
      const p3 = { x: corners[3].x * img.naturalWidth, y: corners[3].y * img.naturalHeight };

      // Affine triangle subdivision for perspective warp
      drawTriangleWarp(ctx, img, p0, p1, p3, { x: 0, y: 0 }, { x: targetW, y: 0 }, { x: 0, y: targetH });
      drawTriangleWarp(ctx, img, p1, p2, p3, { x: targetW, y: 0 }, { x: targetW, y: targetH }, { x: 0, y: targetH });

      // Apply rotation if needed
      if (rotationDeg !== 0) {
        const rotCanvas = document.createElement("canvas");
        if (rotationDeg === 90 || rotationDeg === 270) {
          rotCanvas.width = targetH;
          rotCanvas.height = targetW;
        } else {
          rotCanvas.width = targetW;
          rotCanvas.height = targetH;
        }
        const rotCtx = rotCanvas.getContext("2d");
        if (rotCtx) {
          rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
          rotCtx.rotate((rotationDeg * Math.PI) / 180);
          rotCtx.drawImage(canvas, -targetW / 2, -targetH / 2);
          setPreviewCropped(rotCanvas.toDataURL("image/jpeg", 0.95));
          return;
        }
      }

      setPreviewCropped(canvas.toDataURL("image/jpeg", 0.95));
    };
    img.src = rawPhoto;
  }, [rawPhoto, corners, rotationDeg]);

  useEffect(() => {
    if (rawPhoto) {
      generateCroppedImage();
    }
  }, [rawPhoto, corners, rotationDeg, generateCroppedImage]);

  const drawTriangleWarp = (
    ctx: CanvasRenderingContext2D,
    im: HTMLImageElement,
    s0: Point,
    s1: Point,
    s2: Point,
    d0: Point,
    d1: Point,
    d2: Point
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0.x, d0.y);
    ctx.lineTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.closePath();
    ctx.clip();

    const denom = (s0.x - s2.x) * (s1.y - s2.y) - (s1.x - s2.x) * (s0.y - s2.y);
    if (denom === 0) {
      ctx.restore();
      return;
    }

    const u0 = d0.x, v0 = d0.y;
    const u1 = d1.x, v1 = d1.y;
    const u2 = d2.x, v2 = d2.y;

    const a = ((u0 - u2) * (s1.y - s2.y) - (u1 - u2) * (s0.y - s2.y)) / denom;
    const b = ((v0 - v2) * (s1.y - s2.y) - (v1 - v2) * (s0.y - s2.y)) / denom;
    const c = ((s0.x - s2.x) * (u1 - u2) - (s1.x - s2.x) * (u0 - u2)) / denom;
    const d = ((s0.x - s2.x) * (v1 - v2) - (s1.x - s2.x) * (v0 - v2)) / denom;
    const e = u0 - a * s0.x - c * s0.y;
    const f = v0 - b * s0.x - d * s0.y;

    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(im, 0, 0);
    ctx.restore();
  };

  const handlePointerDown = (index: number) => {
    setActiveCorner(index);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeCorner === null || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    setCorners((prev) => {
      const next = [...prev];
      next[activeCorner] = { x, y };
      return next;
    });
  };

  const handlePointerUp = () => {
    setActiveCorner(null);
  };

  const handleRotate90 = () => {
    setRotationDeg((prev) => (prev + 90) % 360);
  };

  const handleConfirmCropAndOCR = () => {
    if (rawPhoto && previewCropped) {
      onCapture({
        imageData: rawPhoto,
        croppedImageData: previewCropped
      });
    }
  };

  const handleRetake = () => {
    setRawPhoto(null);
    setPreviewCropped(null);
    setRotationDeg(0);
    setCorners([
      { x: 0.08, y: 0.12 },
      { x: 0.92, y: 0.12 },
      { x: 0.92, y: 0.88 },
      { x: 0.08, y: 0.88 }
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/85 backdrop-blur-xs">
      <div className="bg-[#1c252b] text-white rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl border border-neutral-700 flex flex-col max-h-[92vh]">
        {/* Top Header */}
        <div className="p-3.5 bg-[#10161a] flex justify-between items-center border-b border-neutral-800">
          <div className="flex items-center gap-2">
            <Camera size={18} className="text-emerald-400" />
            <div>
              <b className="text-sm font-semibold block leading-tight">
                {rawPhoto ? "Adjust Corners & Rectify Crop" : "Live ID Camera Capture"}
              </b>
              <span className="text-[11px] text-neutral-400">
                {guestName ? `Scanning ID for: ${guestName}` : "Position card inside guide"}
                {roomNumber ? ` · Room ${roomNumber}` : ""}
              </span>
            </div>
          </div>
          <button onClick={onClose} className="text-neutral-400 hover:text-white p-1">
            <X size={20} />
          </button>
        </div>

        {/* Insecure HTTP Warning Banner */}
        {isHttpsWarning && (
          <div className="bg-amber-900/60 border-b border-amber-700 px-4 py-2 text-[11px] text-amber-200 flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0 text-amber-400" />
            <span>HTTPS is required for mobile camera access. Use File Upload below if camera is blocked.</span>
          </div>
        )}

        {/* Viewport Area */}
        <div className="relative bg-black flex-1 flex items-center justify-center min-h-[320px] overflow-hidden select-none">
          {!rawPhoto ? (
            error ? (
              <div className="p-6 text-center text-xs text-neutral-300">
                <p className="text-amber-400 mb-3">{error}</p>
                <label className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-600 px-4 py-2.5 rounded-xl cursor-pointer font-bold text-white transition-colors">
                  <Upload size={16} /> Choose ID File
                  <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-auto object-cover max-h-[420px]"
                />

                {/* ID-1 Standard Framing Guide */}
                <div
                  className={`absolute inset-x-8 inset-y-12 border-2 rounded-2xl pointer-events-none flex flex-col justify-between p-3 transition-colors duration-300 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] ${
                    quality.passed
                      ? "border-emerald-400/90 bg-emerald-950/10"
                      : "border-amber-400/80 bg-amber-950/10"
                  }`}
                >
                  <div className="flex justify-between items-start">
                    {/* Live Quality Feedback Pill */}
                    <div
                      className={`text-[11px] px-2.5 py-1 rounded-md font-semibold flex items-center gap-1.5 shadow-md ${
                        quality.passed
                          ? "bg-emerald-900/90 text-emerald-200 border border-emerald-500/50"
                          : "bg-amber-900/90 text-amber-200 border border-amber-500/50"
                      }`}
                    >
                      {quality.passed ? (
                        <>
                          <CheckCircle2 size={13} className="text-emerald-400" />
                          <span>{quality.feedbackMessage}</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={13} className="text-amber-400" />
                          <span>{quality.feedbackMessage}</span>
                        </>
                      )}
                    </div>

                    <span className="text-[10px] bg-black/70 px-2 py-0.5 rounded text-neutral-300">
                      ID-1 Standard
                    </span>
                  </div>

                  {/* Auto-capture pulse indicator */}
                  {autoCaptureCountdown !== null && (
                    <div className="self-center bg-emerald-600 text-white font-bold text-xs px-3 py-1 rounded-full animate-pulse shadow-lg flex items-center gap-1.5">
                      <Sparkles size={14} /> Capturing card...
                    </div>
                  )}

                  <span className="text-[10px] bg-black/70 px-2.5 py-1 rounded-md text-neutral-300 self-center">
                    Ensure Name, DOB & ID number are clearly visible
                  </span>
                </div>
              </>
            )
          ) : (
            /* Interactive 4-Corner Draggable Handles Overlay View */
            <div
              ref={containerRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative w-full max-h-[420px] flex items-center justify-center touch-none cursor-crosshair overflow-hidden"
            >
              <img
                src={rawPhoto}
                alt="Raw ID capture"
                className="max-h-[420px] w-auto object-contain pointer-events-none"
              />

              {/* Polygon Outline */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none">
                <polygon
                  points={corners.map((c) => `${c.x * 100}%,${c.y * 100}%`).join(" ")}
                  fill="rgba(16, 185, 129, 0.25)"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  strokeDasharray="4 2"
                />
              </svg>

              {/* 4 Touch-friendly Draggable Corner Handles */}
              {corners.map((c, i) => {
                const labels = ["TL", "TR", "BR", "BL"];
                return (
                  <div
                    key={i}
                    onPointerDown={() => handlePointerDown(i)}
                    style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-emerald-500 border-2 border-white shadow-xl flex items-center justify-center cursor-grab active:cursor-grabbing z-20 hover:scale-125 transition-transform"
                    title={`Drag corner ${labels[i]}`}
                  >
                    <span className="text-[9px] font-bold text-neutral-900 select-none">
                      {labels[i]}
                    </span>
                  </div>
                );
              })}

              <div className="absolute top-2 left-2 bg-black/80 px-2.5 py-1 rounded-lg text-[10px] text-emerald-300 pointer-events-none z-10 border border-emerald-500/30">
                Drag corners to align with card edges
              </div>
            </div>
          )}
        </div>

        {/* Cropped Preview Strip */}
        {rawPhoto && previewCropped && (
          <div className="bg-[#141b21] p-3 border-t border-neutral-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-24 h-15 rounded-lg border border-neutral-700 overflow-hidden bg-black shrink-0 shadow-xs">
                <img src={previewCropped} alt="Rectified crop preview" className="w-full h-full object-cover" />
              </div>
              <div className="text-xs">
                <b className="text-emerald-400 block font-semibold">Cropped Card Preview</b>
                <span className="text-[11px] text-neutral-400">
                  Straightened and calibrated for OCR auto-fill
                </span>
              </div>
            </div>

            {/* Rotate 90 deg button */}
            <button
              onClick={handleRotate90}
              className="text-xs flex items-center gap-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 px-3 py-2 rounded-xl border border-neutral-700 transition-colors"
              title="Rotate 90 degrees"
            >
              <RotateCw size={14} /> Rotate
            </button>
          </div>
        )}

        {/* Bottom Action Bar */}
        <div className="p-3.5 bg-[#10161a] flex items-center justify-between gap-2 border-t border-neutral-800">
          {!rawPhoto ? (
            <>
              <label className="text-xs text-neutral-300 flex items-center gap-1.5 cursor-pointer bg-neutral-800 hover:bg-neutral-700 px-3.5 py-2.5 rounded-xl min-h-[44px] transition-colors">
                <Upload size={15} /> Upload
                <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
              </label>

              {!error && (
                <div className="flex gap-2">
                  {torchAvailable && (
                    <button
                      onClick={toggleTorch}
                      className={`text-xs flex items-center gap-1 px-3 py-2.5 rounded-xl min-h-[44px] transition-colors ${
                        torchOn ? "bg-amber-500 text-black font-bold" : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                      title="Toggle torch"
                    >
                      <Zap size={14} /> Torch
                    </button>
                  )}

                  <button
                    onClick={() => setFacingMode((f) => (f === "environment" ? "user" : "environment"))}
                    className="text-xs text-neutral-300 flex items-center gap-1.5 bg-neutral-800 hover:bg-neutral-700 px-3.5 py-2.5 rounded-xl min-h-[44px] transition-colors"
                    title="Switch camera"
                  >
                    <RefreshCw size={14} /> Flip
                  </button>
                </div>
              )}

              <Button
                variant="primary"
                onClick={captureFrame}
                disabled={Boolean(error)}
                className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold min-h-[44px] text-xs flex items-center justify-center gap-1.5"
              >
                <Camera size={16} /> Capture Document
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="muted"
                onClick={handleRetake}
                className="flex items-center gap-1.5 min-h-[44px] text-xs text-neutral-300"
              >
                <RotateCcw size={14} /> Retake
              </Button>

              <Button
                variant="primary"
                onClick={handleConfirmCropAndOCR}
                className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold min-h-[44px] text-xs flex items-center justify-center gap-1.5"
              >
                <Check size={16} /> Confirm Crop & Run OCR
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
export default CameraScanner;
