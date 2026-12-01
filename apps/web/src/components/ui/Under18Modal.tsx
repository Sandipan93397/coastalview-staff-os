import React, { useState } from "react";
import { AlertTriangle, Users, Calendar, X, ShieldAlert } from "lucide-react";
import { Button } from "./Button";

// TODO: CONFIRM WITH LAWYER / local police rules
export interface Under18ModalProps {
  isOpen: boolean;
  guestName: string;
  dob: string;
  age: number;
  roomNumber: string;
  adultOptions: string[];
  isAllMinors?: boolean;
  onMarkChild: (linkedAdultName: string) => void;
  onCorrectDob: () => void;
  onCancel: () => void;
  onManagerOverride?: (reason: string, guardianContact: string) => void;
}

export const Under18Modal: React.FC<Under18ModalProps> = ({
  isOpen,
  guestName,
  dob,
  age,
  roomNumber,
  adultOptions,
  isAllMinors = false,
  onMarkChild,
  onCorrectDob,
  onCancel,
  onManagerOverride
}) => {
  const [selectedAdult, setSelectedAdult] = useState<string>(adultOptions[0] || "");
  const [overrideReason, setOverrideReason] = useState("");
  const [guardianContact, setGuardianContact] = useState("");
  const [showOverrideForm, setShowOverrideForm] = useState(false);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border-2 border-amber-500 overflow-hidden">
        {/* Header */}
        <div className="bg-amber-500 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-bold text-base">
            <AlertTriangle className="w-5 h-5" />
            <span>Under-18 Safety Alert</span>
          </div>
          <button
            onClick={onCancel}
            className="text-amber-100 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 text-xs">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-900">
            <p className="font-bold text-sm text-amber-950">
              Guest is under 18 (age {age}, born {dob}).
            </p>
            <p className="mt-1 text-xs text-amber-800">
              Guest: <b>{guestName || "Unnamed Guest"}</b> · Room: <b>{roomNumber}</b>
            </p>
            <p className="mt-2 text-[11px] text-amber-700 leading-relaxed">
              Under coastal hospitality & police guidelines, an unaccompanied minor cannot be a lead guest or occupy a room without an adult with scanned ID proof.
            </p>
          </div>

          {!showOverrideForm ? (
            <div className="space-y-3">
              {/* Option A: Mark as Child & Link to Adult */}
              <div className="bg-neutral-50 p-3.5 rounded-xl border border-neutral-200 space-y-2">
                <div className="font-semibold text-neutral-900 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>(a) Mark as Child & Link to Adult Guest</span>
                </div>
                <p className="text-[11px] text-neutral-600">
                  Assign this guest the role of "Child" and link their stay to an adult occupant in Room {roomNumber}.
                </p>
                {adultOptions.length > 0 ? (
                  <div className="flex items-center gap-2 pt-1">
                    <label className="text-neutral-500 font-medium">Linked Adult:</label>
                    <select
                      value={selectedAdult}
                      onChange={(e) => setSelectedAdult(e.target.value)}
                      className="flex-1 bg-white border border-neutral-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      {adultOptions.map((adult, i) => (
                        <option key={i} value={adult}>
                          {adult}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="text-rose-600 text-[11px] font-semibold">
                    No adult occupants registered in this room yet. Please add an adult first or correct the DOB.
                  </p>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  disabled={adultOptions.length === 0}
                  onClick={() => onMarkChild(selectedAdult || adultOptions[0] || "Adult")}
                  className="w-full mt-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                >
                  Confirm as Child & Link to Adult
                </Button>
              </div>

              {/* Option B: Re-scan or correct DOB */}
              <div className="bg-neutral-50 p-3.5 rounded-xl border border-neutral-200 space-y-1.5">
                <div className="font-semibold text-neutral-900 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <span>(b) Re-scan or Correct Date of Birth</span>
                </div>
                <p className="text-[11px] text-neutral-600">
                  If OCR misread the date of birth or a typo occurred, manually correct the DOB field or re-scan ID.
                </p>
                <Button
                  variant="navy"
                  size="sm"
                  onClick={onCorrectDob}
                  className="w-full mt-1"
                >
                  Re-scan / Edit Date of Birth
                </Button>
              </div>

              {/* Option C: Cancel */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-neutral-500 hover:text-neutral-800 font-semibold text-xs"
                >
                  (c) Cancel this guest
                </button>

                {isAllMinors && onManagerOverride && (
                  <button
                    type="button"
                    onClick={() => setShowOverrideForm(true)}
                    className="text-amber-700 hover:text-amber-900 font-bold underline flex items-center gap-1"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" /> Manager Override
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Manager Override Section for All-Minors edge case */
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-rose-800 font-bold">
                <ShieldAlert className="w-4 h-4" />
                <span>Manager Unaccompanied Minor Override</span>
              </div>
              <p className="text-[11px] text-rose-700">
                All guests in this stay are under 18. This action will be recorded in the security audit log.
              </p>
              <div>
                <label className="font-semibold text-neutral-700 block mb-1">
                  Guardian Name & Contact Phone *:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Rajesh Sharma (+91 98300 11223) - Father"
                  value={guardianContact}
                  onChange={(e) => setGuardianContact(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-neutral-700 block mb-1">
                  Written Justification / Authorization Reason *:
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. School sports tournament approved with parental consent letter on file"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => setShowOverrideForm(false)}
                  className="flex-1"
                >
                  Back
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={!guardianContact.trim() || !overrideReason.trim()}
                  onClick={() => onManagerOverride?.(overrideReason, guardianContact)}
                  className="flex-1 font-bold"
                >
                  Authorize Check-in
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
