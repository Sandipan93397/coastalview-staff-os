import React, { useRef, useState, useEffect } from "react";
import { Camera, RefreshCw, Upload, X } from "lucide-react";
import { Button } from "./Button";

interface CameraScannerProps {
  onCapture: (imageData: string) => void;
  onClose: () => void;
}

export const CameraScanner: React.FC<CameraScannerProps> = ({ onCapture, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string>("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");

  const startCamera = async (mode: "environment" | "user") => {
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
    }
    setError("");

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera API (getUserMedia) not supported in this browser.");
      }

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: mode,
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }
    } catch (err: any) {
      console.warn("Camera access failed:", err);
      setError("Camera access unavailable. You can use the File Upload button below.");
    }
  };

  useEffect(() => {
    startCamera(facingMode);
    return () => {
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
      }
    };
  }, [facingMode]);

  const captureFrame = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      onCapture(dataUrl);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onCapture(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/80 backdrop-blur-xs">
      <div className="bg-[#1c252b] text-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-neutral-700">
        <div className="p-3 bg-[#10161a] flex justify-between items-center border-b border-neutral-800">
          <b className="text-sm font-semibold flex items-center gap-2">
            <Camera size={16} className="text-[#1f7a4d]" />
            Live ID Card & Document Camera
          </b>
          <button onClick={onClose} className="text-neutral-400 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="relative bg-black flex items-center justify-center min-h-[300px] overflow-hidden">
          {error ? (
            <div className="p-6 text-center text-xs text-neutral-300">
              <p className="text-amber-400 mb-3">{error}</p>
              <label className="inline-flex items-center gap-2 bg-[#1f7a4d] px-4 py-2 rounded-lg cursor-pointer font-bold">
                <Upload size={16} /> Choose Image File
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
                className="w-full h-auto object-cover max-h-[360px]"
              />
              {/* Document Framing Overlay */}
              <div className="absolute inset-4 border-2 border-dashed border-[#1f7a4d]/80 rounded-xl pointer-events-none flex flex-col justify-between p-2">
                <span className="text-[10px] bg-black/60 px-2 py-0.5 rounded text-white self-start">
                  Align ID card inside framing guide
                </span>
                <span className="text-[10px] bg-black/60 px-2 py-0.5 rounded text-white self-end">
                  Ensure name & number are clear
                </span>
              </div>
            </>
          )}
        </div>

        <div className="p-4 bg-[#10161a] flex items-center justify-between gap-2 border-t border-neutral-800">
          <label className="text-xs text-neutral-300 flex items-center gap-1 cursor-pointer bg-neutral-800 hover:bg-neutral-700 px-3 py-2 rounded-lg min-h-[44px]">
            <Upload size={14} /> File
            <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
          </label>

          {!error && (
            <button
              onClick={() => setFacingMode(f => f === "environment" ? "user" : "environment")}
              className="text-xs text-neutral-300 flex items-center gap-1 bg-neutral-800 hover:bg-neutral-700 px-3 py-2 rounded-lg min-h-[44px]"
              title="Switch camera"
            >
              <RefreshCw size={14} /> Flip
            </button>
          )}

          <Button
            variant="primary"
            onClick={captureFrame}
            disabled={Boolean(error)}
            className="flex-1 min-h-[44px]"
          >
            Capture Document
          </Button>
        </div>
      </div>
    </div>
  );
};
