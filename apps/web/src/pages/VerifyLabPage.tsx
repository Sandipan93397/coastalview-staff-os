import React, { useState } from "react";

export const VerifyLabPage: React.FC = () => {
  const [roomNumber, setRoomNumber] = useState("101");
  const [guestName, setGuestName] = useState("Rahul Sen");
  const [mobileLast4, setMobileLast4] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<any>(null);

  const runDiagnostic = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/v1/dev/verify-lab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomNumber, guestName, mobileLast4: mobileLast4 || undefined })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `HTTP ${res.status}`);
      } else {
        setResult(data);
      }
    } catch {
      setError("Network error calling /api/v1/dev/verify-lab");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#14307a]">Guest Verification Diagnostic Lab (Dev Only)</h1>
        <p className="text-sm text-slate-600 mt-1">
          Owner/Manager diagnostic view tracing room lookup, active stay, masked stay guests, name normalization, scores, and final verdict.
        </p>
      </div>

      <form onSubmit={runDiagnostic} className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Room Number</label>
          <input
            value={roomNumber}
            onChange={e => setRoomNumber(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            placeholder="e.g. 101 or Room 101"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Guest Name</label>
          <input
            value={guestName}
            onChange={e => setGuestName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            placeholder="e.g. Mr. Rahul Sen"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Last 4 (optional)</label>
          <input
            value={mobileLast4}
            onChange={e => setMobileLast4(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            placeholder="3210"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-[#14307a] text-white font-semibold text-sm hover:bg-[#0f255e]"
        >
          {loading ? "Checking..." : "Run Trace"}
        </button>
      </form>

      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      {result && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-800">Final Result</span>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                result.finalResult === "verified" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
              }`}
            >
              {result.finalResult}
            </span>
          </div>
          <pre className="bg-slate-950 text-slate-100 p-4 rounded-lg text-xs overflow-x-auto">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};
