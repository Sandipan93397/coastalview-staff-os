import React, { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { Camera, CheckCircle2, AlertCircle, Shield, Lock, FileText, User, Globe } from "lucide-react";
import { CameraScanner, ScanResult } from "../components/ui/CameraScanner";
import { Button } from "../components/ui/Button";

interface GuestEntry {
  guestId?: string;
  role: "Lead" | "Adult" | "Child";
  name: string;
  dateOfBirth: string;
  age?: number;
  gender: string;
  nationality: string;
  passportNumber?: string;
  visaNumber?: string;
  visaExpiryDate?: string;
  idType: string;
  idNumber: string;
  imageBase64?: string;
  isUploaded?: boolean;
}

export const PreArrivalGuestPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<any | null>(null);
  const [consentObtained, setConsentObtained] = useState(false);
  const [dpdpNotice, setDpdpNotice] = useState("");

  const [guests, setGuests] = useState<GuestEntry[]>([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Load booking details by pre-arrival token
  useEffect(() => {
    const fetchBooking = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`/api/v1/online-bookings/public/pre-arrival/${token}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Invalid, expired, or closed pre-arrival link.");
        }
        const data = await res.json();
        setBooking(data.booking);
        setDpdpNotice(data.dpdpNotice || "");
        if (data.consentObtained) {
          setConsentObtained(true);
        }

        // Initialize guests list from booking
        const initialGuests: GuestEntry[] = (data.booking.guests || []).map((g: any) => ({
          guestId: g.id,
          role: g.role,
          name: g.name || "",
          dateOfBirth: g.dateOfBirth || "",
          age: g.age || undefined,
          gender: g.gender || "Male",
          nationality: g.nationality || "Indian",
          idType: "Voter ID",
          idNumber: "",
          isUploaded: g.idStatus === "uploaded" || g.idStatus === "verified" || g.hasDocument
        }));

        if (initialGuests.length === 0) {
          initialGuests.push({
            role: "Lead",
            name: data.booking.guestName || "",
            dateOfBirth: "",
            gender: "Male",
            nationality: "Indian",
            idType: "Voter ID",
            idNumber: ""
          });
        }

        setGuests(initialGuests);
      } catch (err: any) {
        setError(err.message || "Failed to load booking verification link.");
      } finally {
        setLoading(false);
      }
    };

    if (token) {
      fetchBooking();
    }
  }, [token]);

  // Handle real OCR extraction when image is captured
  const handleCapture = async (imageData: string, index: number) => {
    setActiveCameraIndex(null);

    setGuests(prev => {
      const updated = [...prev];
      const g = { ...updated[index] };
      g.imageBase64 = imageData;
      g.isUploaded = true;
      updated[index] = g;
      return updated;
    });

    try {
      const res = await fetch("/api/v1/scan-lab/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData })
      });

      if (res.ok) {
        const data = await res.json();
        const p = data.stage7_parsed;

        if (p.isAadhaarBlocked) {
          alert("Aadhaar card capture is currently not accepted under hotel policy. Please upload a Driving Licence, Voter ID, or Passport.");
          return;
        }

        setGuests(prev => {
          const updated = [...prev];
          const g = { ...updated[index] };
          if (p.name?.value && (!g.name || g.name === "Guest")) g.name = p.name.value;
          if (p.dob?.value) {
            const parts = p.dob.value.split("/");
            if (parts.length === 3) {
              g.dateOfBirth = `${parts[2]}-${parts[1]}-${parts[0]}`;
            }
          }
          if (p.idNumber?.value) g.idNumber = p.idNumber.value;
          if (p.documentTypeLabel && (!g.idType || g.idType.toLowerCase().includes("aadhaar"))) {
            g.idType = p.documentTypeLabel;
          }
          if (p.nationality?.value) g.nationality = p.nationality.value;
          if (p.sex?.value) g.gender = p.sex.value;
          updated[index] = g;
          return updated;
        });
      }
    } catch (err) {
      console.warn("Pre-arrival OCR analysis failed:", err);
    }
  };

  const handleUpdateGuest = (index: number, field: keyof GuestEntry, value: any) => {
    setGuests(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  // Compute age from DOB on check-in arrival date
  const computeAge = (dobString: string): number | null => {
    if (!dobString || !booking) return null;
    const arrival = new Date(booking.checkInDate);
    const dob = new Date(dobString);
    if (isNaN(dob.getTime())) return null;
    let age = arrival.getFullYear() - dob.getFullYear();
    const m = arrival.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && arrival.getDate() < dob.getDate())) {
      age--;
    }
    return Math.max(0, age);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!consentObtained) {
      setSubmitError("Please review and check the DPDP data consent checkbox to proceed.");
      return;
    }

    // Validation
    const lead = guests.find(g => g.role === "Lead") || guests[0];
    if (!lead || !lead.name.trim()) {
      setSubmitError("Lead guest full name is required.");
      return;
    }

    if (lead.dateOfBirth) {
      const age = computeAge(lead.dateOfBirth);
      if (age !== null && age < 18) {
        setSubmitError("The lead guest must be at least 18 years old on the arrival date.");
        return;
      }
    }

    // Aadhaar block
    for (const g of guests) {
      if (g.idType && g.idType.toLowerCase().includes("aadhaar")) {
        setSubmitError("Aadhaar cards are not accepted under hotel policy. Please choose Voter ID, Driving License, or Passport.");
        return;
      }
    }

    try {
      setSubmitting(true);
      const res = await fetch(`/api/v1/online-bookings/public/pre-arrival/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentObtained: true,
          guests
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to submit identification documents.");
      }

      setSubmitted(true);
    } catch (err: any) {
      setSubmitError(err.message || "Failed to submit details. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f3ece0] flex items-center justify-center p-4">
        <div className="bg-white p-6 rounded-2xl shadow-lg border border-[#e1d8c6] text-center max-w-sm w-full">
          <div className="w-10 h-10 border-4 border-[#14307a] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="font-semibold text-sm text-[#14307a]">Loading your pre-arrival verification…</p>
        </div>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="min-h-screen bg-[#f3ece0] flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl border border-red-200 text-center max-w-md w-full">
          <AlertCircle size={44} className="text-red-500 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-red-900 mb-2">Link Expired or Unavailable</h2>
          <p className="text-xs text-[#6b7468] mb-4">
            {error || "This pre-arrival link is invalid, expired, or has already been completed."}
          </p>
          <p className="text-[11px] text-[#6b7468]">
            If you need assistance, please contact hotel reception directly at{" "}
            <b>+91 78120 27551</b>.
          </p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#f3ece0] flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl border border-emerald-200 text-center max-w-md w-full">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={36} />
          </div>
          <h2 className="text-xl font-bold text-[#14307a] mb-2">IDs Uploaded Successfully!</h2>
          <p className="text-xs text-[#6b7468] mb-4 leading-relaxed">
            Thank you, <b>{booking.guestName}</b>. Your details and identification documents for Booking{" "}
            <b>{booking.reference}</b> have been securely received in our private digital vault.
          </p>
          <div className="bg-[#f8fafc] border border-neutral-200 rounded-xl p-3 text-left text-xs mb-6 space-y-1">
            <div className="flex justify-between">
              <span className="text-neutral-500">Dates:</span>
              <span className="font-semibold">{booking.checkInDate} to {booking.checkOutDate}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Room Category:</span>
              <span className="font-semibold">{booking.roomTypeName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">Guests Registered:</span>
              <span className="font-semibold">{guests.length} guest(s)</span>
            </div>
          </div>
          <p className="text-[11px] text-[#6b7468]">
            Reception staff will verify your documents prior to arrival for express front-desk check-in. Have a wonderful stay!
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f3ece0] text-[#1b2a22] py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 bg-[#14307a]/10 text-[#14307a] px-3 py-1 rounded-full text-xs font-semibold">
            <Shield size={14} /> Official Hotel Pre-Arrival Portal
          </div>
          <h1 className="text-2xl font-black text-[#14307a]">Express Guest Verification</h1>
          <p className="text-xs text-[#6b7468]">
            Hotel Coastal View · Booking Ref: <span className="font-mono font-bold text-[#14307a]">{booking.reference}</span>
          </p>
        </div>

        {/* Booking Snapshot Card */}
        <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] shadow-xs flex justify-between items-center flex-wrap gap-2 text-xs">
          <div>
            <div className="text-neutral-400 text-[10px] uppercase font-bold">Stay Dates</div>
            <div className="font-bold text-[#14307a]">{booking.checkInDate} → {booking.checkOutDate} ({booking.nights}N)</div>
          </div>
          <div>
            <div className="text-neutral-400 text-[10px] uppercase font-bold">Room Category</div>
            <div className="font-bold text-neutral-800">{booking.roomTypeName}</div>
          </div>
          <div>
            <div className="text-neutral-400 text-[10px] uppercase font-bold">Party Size</div>
            <div className="font-bold text-neutral-800">{booking.adults} Adults · {booking.children} Children</div>
          </div>
        </div>

        {/* DPDP Act Privacy Notice Banner */}
        {/* TODO: CONFIRM WITH LAWYER - DPDP Act Compliance & Consent Retention */}
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 text-xs text-blue-900 space-y-2">
          <div className="flex items-center gap-2 font-bold text-blue-950">
            <Lock size={15} className="text-blue-700" />
            Digital Personal Data Protection (DPDP) Compliance Notice
          </div>
          <p className="text-[11px] leading-relaxed text-blue-800">
            {dpdpNotice ||
              "Your identification documents are collected strictly for mandatory hospitality regulatory compliance, encrypted in our private digital vault, and accessible only to authorized staff. They will never be shared for marketing purposes."}
          </p>
          <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
            <input
              id="dpdpConsent"
              type="checkbox"
              checked={consentObtained}
              onChange={e => setConsentObtained(e.target.checked)}
              className="mt-0.5 rounded text-[#14307a] focus:ring-[#14307a]"
            />
            <span className="text-[11px] font-semibold text-blue-950">
              I consent to the storage and verification of my identity documents for stay compliance.
            </span>
          </label>
        </div>

        {/* Aadhaar Policy Warning */}
        {/* TODO: Aadhaar capture pending legal advice and UIDAI compliance approval */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <span className="text-[11px]">
            <b>Notice on Identification:</b> Please upload <b>Voter ID, Driving License, or Passport</b>. Aadhaar cards are currently not collected via this portal.
          </span>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {guests.map((g, idx) => {
            const age = g.dateOfBirth ? computeAge(g.dateOfBirth) : null;
            const isMinor = age !== null && age < 18;
            const isChild = g.role === "Child" || (age !== null && age < 12);

            return (
              <div
                key={g.guestId || idx}
                className="bg-white rounded-2xl border border-[#e1d8c6] shadow-sm p-5 space-y-4 relative overflow-hidden"
              >
                <div className="flex justify-between items-center border-b border-neutral-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#14307a] text-white flex items-center justify-center text-xs font-bold">
                      {idx + 1}
                    </span>
                    <h3 className="font-bold text-sm text-[#14307a]">
                      {g.role === "Lead" ? "Lead Guest" : g.role === "Child" ? "Child Guest" : `Guest ${idx + 1}`}
                    </h3>
                    <span className="text-[10px] bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded-full font-semibold">
                      {g.role}
                    </span>
                  </div>

                  {g.isUploaded ? (
                    <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                      <CheckCircle2 size={12} /> ID Captured
                    </span>
                  ) : (
                    <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full font-bold">
                      Pending ID
                    </span>
                  )}
                </div>

                {/* Lead guest under 18 alert */}
                {g.role === "Lead" && isMinor && (
                  <div className="bg-red-50 border border-red-200 text-red-900 p-2.5 rounded-lg text-xs flex items-center gap-2">
                    <AlertCircle size={14} className="text-red-600 shrink-0" />
                    <span><b>Blocking Alert:</b> The primary/lead guest must be at least 18 years old.</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] text-neutral-500 font-bold mb-1">Full Legal Name *</label>
                    <input
                      type="text"
                      required
                      value={g.name}
                      onChange={e => handleUpdateGuest(idx, "name", e.target.value)}
                      placeholder="e.g. Rahul Sen"
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs focus:ring-1 focus:ring-[#14307a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-500 font-bold mb-1">
                      Date of Birth {isChild ? "(Required for minors)" : "*"}
                    </label>
                    <input
                      type="date"
                      value={g.dateOfBirth}
                      onChange={e => handleUpdateGuest(idx, "dateOfBirth", e.target.value)}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs focus:ring-1 focus:ring-[#14307a]"
                    />
                    {age !== null && (
                      <span className="text-[10px] text-neutral-400 mt-1 block">
                        Age on arrival: <b>{age} years old</b> {isMinor && <span className="text-amber-600 font-bold">(Under 18)</span>}
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-500 font-bold mb-1">Gender</label>
                    <select
                      value={g.gender}
                      onChange={e => handleUpdateGuest(idx, "gender", e.target.value)}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs focus:ring-1 focus:ring-[#14307a]"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-500 font-bold mb-1">Nationality</label>
                    <select
                      value={g.nationality}
                      onChange={e => handleUpdateGuest(idx, "nationality", e.target.value)}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs focus:ring-1 focus:ring-[#14307a]"
                    >
                      <option value="Indian">Indian</option>
                      <option value="Foreign">Foreign (Requires Form C Details)</option>
                    </select>
                  </div>
                </div>

                {/* Foreign Guest Form C Fields */}
                {g.nationality !== "Indian" && (
                  <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="font-bold text-purple-950 flex items-center gap-1.5 text-[11px]">
                      <Globe size={13} /> Foreign National Compliance (Form C)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-purple-900 font-bold">Passport Number</label>
                        <input
                          type="text"
                          value={g.passportNumber || ""}
                          onChange={e => handleUpdateGuest(idx, "passportNumber", e.target.value)}
                          placeholder="e.g. Z9988771"
                          className="w-full px-2.5 py-1.5 border border-purple-300 rounded-md text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-purple-900 font-bold">Visa Number</label>
                        <input
                          type="text"
                          value={g.visaNumber || ""}
                          onChange={e => handleUpdateGuest(idx, "visaNumber", e.target.value)}
                          placeholder="e.g. IN1234567"
                          className="w-full px-2.5 py-1.5 border border-purple-300 rounded-md text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-purple-900 font-bold">Visa Expiry Date</label>
                        <input
                          type="date"
                          value={g.visaExpiryDate || ""}
                          onChange={e => handleUpdateGuest(idx, "visaExpiryDate", e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-purple-300 rounded-md text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ID Photo & Document Capture */}
                {!isChild ? (
                  <div className="pt-2 border-t border-neutral-100 space-y-3">
                    <div className="flex justify-between items-center flex-wrap gap-2">
                      <span className="text-xs font-bold text-neutral-700 flex items-center gap-1.5">
                        <FileText size={14} className="text-[#14307a]" /> Government Photo ID Capture
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setActiveCameraIndex(idx)}
                          className="text-xs flex items-center gap-1"
                        >
                          <Camera size={13} /> Direct Camera Scanner
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-neutral-500 font-bold mb-1">ID Document Type</label>
                        <select
                          value={g.idType}
                          onChange={e => handleUpdateGuest(idx, "idType", e.target.value)}
                          className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs"
                        >
                          <option value="Voter ID">Voter ID</option>
                          <option value="Driving License">Driving License</option>
                          <option value="Passport">Passport</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-neutral-500 font-bold mb-1">ID Number (Extracted / Correctable)</label>
                        <input
                          type="text"
                          value={g.idNumber}
                          onChange={e => handleUpdateGuest(idx, "idNumber", e.target.value)}
                          placeholder="e.g. DL-WB-0420110001"
                          className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs font-mono font-semibold"
                        />
                      </div>
                    </div>

                    {g.imageBase64 && (
                      <div className="bg-neutral-50 p-2 rounded-lg border border-neutral-200 flex items-center gap-3">
                        <img
                          src={g.imageBase64}
                          alt="Captured ID"
                          className="w-20 h-14 object-cover rounded-md border border-neutral-300 shadow-2xs"
                        />
                        <div className="text-[11px] text-neutral-600">
                          <span className="text-emerald-700 font-bold flex items-center gap-1">
                            ✓ Document image cropped and loaded
                          </span>
                          <span className="text-[10px] text-neutral-400">
                            Stored in encrypted vault upon submission.
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-neutral-50 border border-neutral-200 rounded-lg p-2.5 text-[11px] text-neutral-600 flex items-center gap-2">
                    <User size={14} className="text-neutral-400" />
                    <span>Children under 12 require DOB and linked adult, but are exempt from ID photo upload.</span>
                  </div>
                )}
              </div>
            );
          })}

          {submitError && (
            <div className="bg-red-50 border border-red-200 text-red-900 p-3 rounded-xl text-xs flex items-center gap-2 font-semibold">
              <AlertCircle size={16} className="text-red-600 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting || !consentObtained}
            className="w-full py-3 text-sm font-bold bg-[#14307a] hover:bg-[#0f245c] text-white shadow-md rounded-xl transition-all"
          >
            {submitting ? "Uploading & Encrypting ID Documents…" : "Submit & Confirm Identity Documents"}
          </Button>
        </form>

        {/* Live Camera Scanner Modal */}
        {activeCameraIndex !== null && (
          <CameraScanner
            onCapture={(result: ScanResult) => handleCapture(result.croppedImageData || result.imageData, activeCameraIndex)}
            onClose={() => setActiveCameraIndex(null)}
          />
        )}
      </div>
    </div>
  );
};
export default PreArrivalGuestPage;
