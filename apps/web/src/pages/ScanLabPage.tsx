import React, { useState, useEffect, useRef } from "react";
import {
  Upload,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Sparkles,
  ShieldCheck,
  RefreshCw
} from "lucide-react";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ScanLabPipelineResult } from "@coastal-view/shared";

export const ScanLabPage: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [pipelineResult, setPipelineResult] = useState<ScanLabPipelineResult | null>(null);
  const [samples, setSamples] = useState<string[]>([]);
  const [selectedSample, setSelectedSample] = useState<string>("");
  const [activeProvider, setActiveProvider] = useState<{ name: string; isMock: boolean }>({
    name: "Loading...",
    isMock: false
  });
  const [batchRunning, setBatchRunning] = useState<boolean>(false);
  const [batchMessage, setBatchMessage] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Fetch status and available samples on mount
  useEffect(() => {
    fetchStatus();
  }, []);

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/v1/scan-lab/status");
      if (res.ok) {
        const data = await res.json();
        setActiveProvider(data.activeOcrProvider);
        setSamples(data.samplesAvailable || []);
        if (data.samplesAvailable?.length > 0) {
          setSelectedSample(data.samplesAvailable[0]);
        }
      }
    } catch {
      setError("Failed to fetch Scan Lab diagnostic status.");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        analyzeImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const analyzeImage = async (imageData: string) => {
    setLoading(true);
    setError("");
    setPipelineResult(null);

    try {
      const res = await fetch("/api/v1/scan-lab/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData })
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Analysis failed");
      }

      const data: ScanLabPipelineResult = await res.json();
      setPipelineResult(data);
    } catch (err: any) {
      setError(err.message || "Failed to process image through pipeline.");
    } finally {
      setLoading(false);
    }
  };

  const handleRunSample = async () => {
    if (!selectedSample) return;
    setLoading(true);
    setError("");
    setPipelineResult(null);

    try {
      const res = await fetch(`/api/v1/scan-lab/run-sample/${encodeURIComponent(selectedSample)}`, {
        method: "POST"
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Failed to process sample");
      }

      const data: ScanLabPipelineResult = await res.json();
      setPipelineResult(data);
    } catch (err: any) {
      setError(err.message || "Failed to run sample.");
    } finally {
      setLoading(false);
    }
  };

  const handleRunAllSamples = async () => {
    setBatchRunning(true);
    setBatchMessage("Executing all samples through pipeline and compiling docs/id-scan-report.md...");
    setError("");

    try {
      const res = await fetch("/api/v1/scan-lab/run-all-samples", {
        method: "POST"
      });

      if (!res.ok) {
        throw new Error("Batch sample run failed.");
      }

      const data = await res.json();
      setBatchMessage(`Benchmark complete! Report saved to docs/id-scan-report.md (${data.rows?.length || 0} samples evaluated).`);
      fetchStatus();
    } catch (err: any) {
      setError(err.message || "Batch runner failed.");
      setBatchMessage("");
    } finally {
      setBatchRunning(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-900 text-white p-5 rounded-2xl border border-slate-800 shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <Sparkles className="text-emerald-400" size={24} />
            <h1 className="text-xl font-bold tracking-tight">ID Scan Lab — Pipeline Diagnostics</h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
              DEVELOPMENT ONLY
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Real-time stage-by-side diagnostic workbench inspecting quality gates, auto-crop, pre-processing, raw OCR, and field parsers.
          </p>
        </div>

        {/* Active Provider Indicator */}
        <div className="flex items-center gap-3 bg-slate-800/80 px-4 py-2.5 rounded-xl border border-slate-700">
          <ShieldCheck size={18} className={activeProvider.isMock ? "text-amber-400" : "text-emerald-400"} />
          <div className="text-left">
            <span className="text-[10px] text-slate-400 block uppercase tracking-wider font-semibold">Active OCR Provider</span>
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              {activeProvider.name}
              {activeProvider.isMock ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-900/60 text-amber-300 border border-amber-600/50">
                  MOCK (SIMULATION)
                </span>
              ) : (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-300 border border-emerald-600/50">
                  REAL ENGINE
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Control Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Sample Picker */}
        <Card className="p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">1. Benchmark Sample Set</h3>
            <div className="flex gap-2">
              <select
                value={selectedSample}
                onChange={(e) => setSelectedSample(e.target.value)}
                disabled={loading || samples.length === 0}
                className="flex-1 bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 text-xs font-medium text-slate-800"
              >
                {samples.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <Button
                variant="primary"
                onClick={handleRunSample}
                disabled={loading || !selectedSample}
                className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white px-3 flex items-center gap-1"
              >
                <Play size={14} /> Run
              </Button>
            </div>
            <span className="text-[11px] text-slate-400 mt-2 block">
              Samples stored in <code className="text-slate-600 font-mono">docs/samples/</code>
            </span>
          </div>
        </Card>

        {/* Card 2: Custom Image Upload */}
        <Card className="p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">2. Upload Custom Image</h3>
            <label className="flex items-center justify-center gap-2 w-full bg-slate-100 hover:bg-slate-200 border-2 border-dashed border-slate-300 rounded-lg py-2.5 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
              <Upload size={16} className="text-slate-500" />
              Choose ID File (JPG, PNG, WebP)
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <span className="text-[11px] text-slate-400 mt-2 block">
              Executes full pipeline on any custom photo
            </span>
          </div>
        </Card>

        {/* Card 3: Batch Benchmark Generator */}
        <Card className="p-4 flex flex-col justify-between bg-emerald-50/50 border-emerald-200">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800 mb-2">3. Full Batch Benchmark</h3>
            <Button
              variant="primary"
              onClick={handleRunAllSamples}
              disabled={batchRunning}
              className="w-full text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 flex items-center justify-center gap-2"
            >
              <RefreshCw size={14} className={batchRunning ? "animate-spin" : ""} />
              Run All & Generate Report
            </Button>
            <span className="text-[11px] text-emerald-700 mt-2 block font-medium">
              Writes pass/fail accuracy table to <code className="font-mono">docs/id-scan-report.md</code>
            </span>
          </div>
        </Card>
      </div>

      {/* Status & Feedback Messages */}
      {batchMessage && (
        <div className="p-3 bg-emerald-100 border border-emerald-300 rounded-xl text-xs text-emerald-900 font-medium flex items-center gap-2">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>{batchMessage}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-100 border border-rose-300 rounded-xl text-xs text-rose-900 font-medium flex items-center gap-2">
          <XCircle size={16} className="text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 shadow-sm">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-800">Processing Document Through 8-Stage Pipeline...</p>
          <p className="text-xs text-slate-500 mt-1">Analyzing quality, detecting corners, rectifying, pre-processing, running OCR & parsing fields.</p>
        </div>
      )}

      {/* 8-Stage Pipeline Results Workbench */}
      {pipelineResult && !loading && (
        <div className="space-y-6">
          {/* Executive Overview Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-900 text-white p-4 rounded-xl shadow-lg border border-slate-800">
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-semibold">Document Type</span>
              <span className="text-sm font-bold text-emerald-400">
                {pipelineResult.stage7_parsed.documentTypeLabel}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-semibold">Quality Gate</span>
              <span className="text-sm font-bold flex items-center gap-1.5">
                {pipelineResult.stage2_quality.passed ? (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 size={14} /> PASSED
                  </span>
                ) : (
                  <span className="text-rose-400 flex items-center gap-1">
                    <AlertTriangle size={14} /> FAILED / WARNING
                  </span>
                )}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-semibold">Overall Confidence</span>
              <span className="text-sm font-bold text-white">
                {Math.round(pipelineResult.stage7_parsed.overallConfidence * 100)}%
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-semibold">Total Pipeline Latency</span>
              <span className="text-sm font-bold text-indigo-300 flex items-center gap-1">
                <Clock size={14} /> {pipelineResult.stage8_timings.totalMs} ms
              </span>
            </div>
          </div>

          {/* Side-by-Side Diagnostic Stage Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Stage 1: Raw Image */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 1: Raw Input Image</h4>
                <span className="text-[10px] font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                  {pipelineResult.stage1_raw.width}x{pipelineResult.stage1_raw.height}
                </span>
              </div>
              <div className="bg-black/90 rounded-lg overflow-hidden flex items-center justify-center min-h-[200px] max-h-[220px]">
                {pipelineResult.stage1_raw.previewDataUrl ? (
                  <img
                    src={pipelineResult.stage1_raw.previewDataUrl}
                    alt="Raw Input"
                    className="max-h-[220px] w-auto object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-500">No preview</span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Size: {(pipelineResult.stage1_raw.sizeBytes / 1024).toFixed(1)} KB · Format: {pipelineResult.stage1_raw.mimeType}
              </div>
            </Card>

            {/* Stage 2: Quality Gate */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 2: Quality Check</h4>
                <span className="text-[10px] font-mono text-slate-500">{pipelineResult.stage8_timings.qualityMs}ms</span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between p-2 rounded bg-slate-50">
                  <span className="text-slate-600">Laplacian Blur Variance</span>
                  <span className={`font-mono font-bold ${pipelineResult.stage2_quality.isBlurry ? "text-rose-600" : "text-emerald-700"}`}>
                    {pipelineResult.stage2_quality.blurScore} (Target ≥ 75)
                  </span>
                </div>
                <div className="flex justify-between p-2 rounded bg-slate-50">
                  <span className="text-slate-600">Mean Luminance</span>
                  <span className={`font-mono font-bold ${pipelineResult.stage2_quality.isTooDark || pipelineResult.stage2_quality.isTooBright ? "text-rose-600" : "text-emerald-700"}`}>
                    {pipelineResult.stage2_quality.meanLuminance} (Target 45–225)
                  </span>
                </div>
                <div className="flex justify-between p-2 rounded bg-slate-50">
                  <span className="text-slate-600">Glare Saturated Area</span>
                  <span className={`font-mono font-bold ${pipelineResult.stage2_quality.hasGlare ? "text-rose-600" : "text-emerald-700"}`}>
                    {pipelineResult.stage2_quality.glareRatio}% (Target ≤ 5%)
                  </span>
                </div>
                {pipelineResult.stage2_quality.messages.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {pipelineResult.stage2_quality.messages.map((msg, i) => (
                      <div key={i} className="text-[11px] p-1.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        {msg}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            {/* Stage 3: Outline & Contour Detection */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 3: Outline & Corners</h4>
                <span className="text-[10px] font-mono text-slate-500">{pipelineResult.stage8_timings.outlineMs}ms</span>
              </div>
              <div className="relative bg-black/90 rounded-lg overflow-hidden flex items-center justify-center min-h-[200px] max-h-[220px]">
                {pipelineResult.stage1_raw.previewDataUrl && (
                  <>
                    <img
                      src={pipelineResult.stage1_raw.previewDataUrl}
                      alt="Outline Preview"
                      className="max-h-[220px] w-auto object-contain opacity-70"
                    />
                    <svg className="absolute inset-0 w-full h-full pointer-events-none">
                      <polygon
                        points={pipelineResult.stage3_outline.corners.map((c) => `${c.x * 100}%,${c.y * 100}%`).join(" ")}
                        fill="rgba(16, 185, 129, 0.2)"
                        stroke="#10b981"
                        strokeWidth="3"
                        strokeDasharray="4 2"
                      />
                    </svg>
                  </>
                )}
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                Corners: [{pipelineResult.stage3_outline.corners.map(c => `(${c.x.toFixed(2)},${c.y.toFixed(2)})`).join(" ")}]
              </div>
            </Card>

            {/* Stage 4: Cropped & Straightened */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 4: Cropped & Rectified</h4>
                <span className="text-[10px] font-mono text-slate-500">{pipelineResult.stage8_timings.cropMs}ms</span>
              </div>
              <div className="bg-black/90 rounded-lg overflow-hidden flex items-center justify-center min-h-[200px] max-h-[220px]">
                {pipelineResult.stage4_cropped.previewDataUrl && (
                  <img
                    src={pipelineResult.stage4_cropped.previewDataUrl}
                    alt="Cropped Preview"
                    className="max-h-[220px] w-auto object-contain border border-emerald-500/50 rounded"
                  />
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Dimensions: {pipelineResult.stage4_cropped.width}x{pipelineResult.stage4_cropped.height} px
              </div>
            </Card>

            {/* Stage 5: Pre-processed Image */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 5: Pre-processed for OCR</h4>
                <span className="text-[10px] font-mono text-slate-500">{pipelineResult.stage8_timings.preprocMs}ms</span>
              </div>
              <div className="bg-black/90 rounded-lg overflow-hidden flex items-center justify-center min-h-[200px] max-h-[220px]">
                {pipelineResult.stage5_preprocessed.previewDataUrl && (
                  <img
                    src={pipelineResult.stage5_preprocessed.previewDataUrl}
                    alt="Preprocessed Preview"
                    className="max-h-[220px] w-auto object-contain"
                  />
                )}
              </div>
              <div className="text-[10px] text-slate-500 space-y-0.5">
                {pipelineResult.stage5_preprocessed.filtersApplied.map((f, i) => (
                  <div key={i}>• {f}</div>
                ))}
              </div>
            </Card>

            {/* Stage 6: Raw OCR Text */}
            <Card className="p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Stage 6: Raw OCR Output</h4>
                <span className="text-[10px] font-mono text-slate-500">{pipelineResult.stage8_timings.ocrMs}ms</span>
              </div>
              <div className="bg-slate-900 text-slate-200 p-3 rounded-lg font-mono text-[11px] min-h-[200px] max-h-[220px] overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {pipelineResult.stage6_raw_ocr.text || "(No text detected)"}
              </div>
              <div className="text-[11px] text-slate-500">
                Words recognized: {pipelineResult.stage6_raw_ocr.wordCount}
              </div>
            </Card>
          </div>

          {/* Stage 7: Parsed Fields & Policy Gate */}
          <Card className="p-5 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Stage 7: Parsed Structured Fields & Compliance Verification</h3>
                <span className="text-xs text-slate-500">Field values, confidence scores, and source tracking</span>
              </div>
              <span className="text-xs font-mono text-slate-500">Parser: {pipelineResult.stage8_timings.parseMs}ms</span>
            </div>

            {/* Aadhaar Rejection Banner */}
            {pipelineResult.stage7_parsed.isAadhaarBlocked && (
              <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex items-start gap-3">
                <AlertTriangle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <b className="font-bold block text-sm mb-1">AADHAAR CARD DETECTED — REJECTED UNDER POLICY</b>
                  <p>{pipelineResult.stage7_parsed.rejectionReason}</p>
                </div>
              </div>
            )}

            {/* Extracted Fields Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="p-2.5">Field</th>
                    <th className="p-2.5">Extracted Value</th>
                    <th className="p-2.5">Confidence</th>
                    <th className="p-2.5">Source</th>
                    <th className="p-2.5">Verification Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {/* Name */}
                  <tr>
                    <td className="p-2.5 font-semibold text-slate-700">Guest Name</td>
                    <td className="p-2.5 font-bold text-slate-900">{pipelineResult.stage7_parsed.name?.value || "—"}</td>
                    <td className="p-2.5 font-mono">{Math.round((pipelineResult.stage7_parsed.name?.confidence || 0) * 100)}%</td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
                        {pipelineResult.stage7_parsed.name?.source || "—"}
                      </span>
                    </td>
                    <td className="p-2.5">
                      {pipelineResult.stage7_parsed.name?.isLowConfidence ? (
                        <span className="text-amber-600 font-semibold">⚠ Flagged for Staff Review</span>
                      ) : (
                        <span className="text-emerald-700 font-semibold">✓ Confirmed</span>
                      )}
                    </td>
                  </tr>

                  {/* DOB */}
                  <tr>
                    <td className="p-2.5 font-semibold text-slate-700">Date of Birth</td>
                    <td className="p-2.5 font-bold text-slate-900">{pipelineResult.stage7_parsed.dob?.value || "—"}</td>
                    <td className="p-2.5 font-mono">{Math.round((pipelineResult.stage7_parsed.dob?.confidence || 0) * 100)}%</td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
                        {pipelineResult.stage7_parsed.dob?.source || "—"}
                      </span>
                    </td>
                    <td className="p-2.5">
                      {pipelineResult.stage7_parsed.dob?.isLowConfidence ? (
                        <span className="text-amber-600 font-semibold">⚠ Flagged for Staff Review</span>
                      ) : (
                        <span className="text-emerald-700 font-semibold">✓ Valid Date (dd/mm/yyyy)</span>
                      )}
                    </td>
                  </tr>

                  {/* Age in IST */}
                  <tr>
                    <td className="p-2.5 font-semibold text-slate-700">Computed Age (IST)</td>
                    <td className="p-2.5 font-bold text-slate-900">
                      {pipelineResult.stage7_parsed.age?.value !== undefined ? `${pipelineResult.stage7_parsed.age.value} yrs` : "—"}
                    </td>
                    <td className="p-2.5 font-mono">—</td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold text-[10px]">
                        Calculated
                      </span>
                    </td>
                    <td className="p-2.5">
                      {(pipelineResult.stage7_parsed.age?.value || 0) < 18 ? (
                        <span className="text-rose-600 font-bold">⚠ UNDER 18 — BLOCKING ALERT</span>
                      ) : (
                        <span className="text-emerald-700 font-semibold">✓ Adult</span>
                      )}
                    </td>
                  </tr>

                  {/* ID Number */}
                  <tr>
                    <td className="p-2.5 font-semibold text-slate-700">ID Number</td>
                    <td className="p-2.5 font-bold font-mono text-slate-900">
                      {pipelineResult.stage7_parsed.idNumberMasked || pipelineResult.stage7_parsed.idNumber?.value || "—"}
                    </td>
                    <td className="p-2.5 font-mono">{Math.round((pipelineResult.stage7_parsed.idNumber?.confidence || 0) * 100)}%</td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
                        {pipelineResult.stage7_parsed.idNumber?.source || "—"}
                      </span>
                    </td>
                    <td className="p-2.5">
                      {pipelineResult.stage7_parsed.idNumber?.isLowConfidence ? (
                        <span className="text-amber-600 font-semibold">⚠ Low Confidence</span>
                      ) : (
                        <span className="text-emerald-700 font-semibold">✓ Format Verified</span>
                      )}
                    </td>
                  </tr>

                  {/* Passport MRZ Status (if passport) */}
                  {pipelineResult.stage7_parsed.documentType === "passport" && (
                    <tr>
                      <td className="p-2.5 font-semibold text-slate-700">MRZ Check Digits</td>
                      <td className="p-2.5 font-mono text-slate-900">
                        {pipelineResult.stage7_parsed.mrzValid ? "All 4 Check Digits Valid" : "Check Digit Mismatch"}
                      </td>
                      <td className="p-2.5 font-mono">100%</td>
                      <td className="p-2.5">
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold text-[10px]">
                          ICAO 9303
                        </span>
                      </td>
                      <td className="p-2.5">
                        {pipelineResult.stage7_parsed.mrzValid ? (
                          <span className="text-emerald-700 font-semibold">✓ Cryptographic Check Valid</span>
                        ) : (
                          <span className="text-amber-600 font-semibold">⚠ Verify Manually</span>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default ScanLabPage;
