const fs = require("fs");
const path = require("path");

const pagePath = path.resolve("apps/web/src/pages/CheckInPage.tsx");
let content = fs.readFileSync(pagePath, "utf-8");
const isCRLF = content.includes("\r\n");
content = content.replace(/\r\n/g, "\n");

// 1. Add icons from lucide-react if not present
if (!content.includes("Calendar,")) {
  content = content.replace(
    '  Search,\n  Plus,',
    '  Search,\n  Plus,\n  Calendar,\n  Clock,'
  );
  console.log("Added Calendar and Clock icon imports");
}

// 2. Add state variables for Stay Dates & Reminders
const stateMarker = 'const [highlightedRoomId, setHighlightedRoomId] = useState<string | null>(null);';
const stateToAdd = `
  const [sameDatesForAllRooms, setSameDatesForAllRooms] = useState(true);
  const [standardCheckOutTime, setStandardCheckOutTime] = useState("09:30");
  const [standardCheckInTime, setStandardCheckInTime] = useState("12:00");
  const [maxStayNights, setMaxStayNights] = useState(30);
  const [minStayNights, setMinStayNights] = useState(1);
  const [conflictModalData, setConflictModalData] = useState<{
    roomId: string;
    roomNumber: string;
    conflicts: any[];
    maxAvailableCheckOutDate?: string;
    managerOverrideReason?: string;
  } | null>(null);
  const [lateCheckOutModalOpen, setLateCheckOutModalOpen] = useState(false);
  const [selectedRoomForLateCheckout, setSelectedRoomForLateCheckout] = useState<string | null>(null);
  const [lateCheckOutTimeInput, setLateCheckOutTimeInput] = useState("14:00");
  const [lateCheckOutReasonInput, setLateCheckOutReasonInput] = useState("");
  const [lateCheckOutFeeInput, setLateCheckOutFeeInput] = useState<number>(0);
`;

if (!content.includes("sameDatesForAllRooms")) {
  content = content.replace(stateMarker, stateMarker + stateToAdd);
  console.log("Added stay dates state variables");
}

// 3. Add date handling helper functions
const funcMarker = '  // Initial Load & Navigation state handling';
const funcsToAdd = `
  const handleStayDateChange = async (
    index: number,
    field: "checkInDate" | "checkInTime" | "checkOutDate" | "checkOutTime" | "nights",
    value: any
  ) => {
    setAllocations(prev => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const targetAlloc = { ...next[index] };

      if (field === "checkInDate") {
        targetAlloc.checkInDate = value;
        const currentNights = targetAlloc.nights || 1;
        const inD = new Date(value);
        inD.setDate(inD.getDate() + currentNights);
        targetAlloc.checkOutDate = inD.toISOString().split("T")[0];
      } else if (field === "checkInTime") {
        targetAlloc.checkInTime = value;
      } else if (field === "checkOutDate") {
        targetAlloc.checkOutDate = value;
        const inMs = new Date(targetAlloc.checkInDate).getTime();
        const outMs = new Date(value).getTime();
        const calculatedNights = Math.max(1, Math.round((outMs - inMs) / 86400000));
        targetAlloc.nights = calculatedNights;
      } else if (field === "nights") {
        const numNights = Math.max(1, Number(value) || 1);
        targetAlloc.nights = numNights;
        const inD = new Date(targetAlloc.checkInDate);
        inD.setDate(inD.getDate() + numNights);
        targetAlloc.checkOutDate = inD.toISOString().split("T")[0];
      }

      if (sameDatesForAllRooms) {
        return next.map(a => ({
          ...a,
          checkInDate: targetAlloc.checkInDate,
          checkInTime: targetAlloc.checkInTime,
          checkOutDate: targetAlloc.checkOutDate,
          checkOutTime: targetAlloc.checkOutTime,
          nights: targetAlloc.nights,
          lateCheckOutReason: targetAlloc.lateCheckOutReason,
          lateCheckOutFeePaise: targetAlloc.lateCheckOutFeePaise
        }));
      } else {
        next[index] = targetAlloc;
        return next;
      }
    });

    const allocToCheck = allocations[index];
    if (allocToCheck) {
      const roomId = allocToCheck.roomId;
      const inD = field === "checkInDate" ? value : allocToCheck.checkInDate;
      let outD = allocToCheck.checkOutDate;
      if (field === "checkOutDate") outD = value;
      else if (field === "nights") {
        const d = new Date(inD);
        d.setDate(d.getDate() + Math.max(1, Number(value) || 1));
        outD = d.toISOString().split("T")[0];
      }
      checkRoomAvailability(roomId, allocToCheck.roomNumber, inD, outD);
    }
  };

  const handleAddNightsQuick = (index: number, daysToAdd: number) => {
    const current = allocations[index]?.nights || 1;
    handleStayDateChange(index, "nights", current + daysToAdd);
  };

  const checkRoomAvailability = async (roomId: string, roomNumber: string, inDate: string, outDate: string) => {
    try {
      const res = await fetch(\`/api/v1/checkin/check-availability?roomId=\${roomId}&checkInDate=\${inDate}&checkOutDate=\${outDate}\`);
      if (res.ok) {
        const data = await res.json();
        if (!data.available) {
          setConflictModalData({
            roomId,
            roomNumber,
            conflicts: data.conflicts || [],
            maxAvailableCheckOutDate: data.maxAvailableCheckOutDate
          });
        }
      }
    } catch (err) {
      console.error("Availability check failed", err);
    }
  };
`;

if (!content.includes("handleStayDateChange")) {
  content = content.replace(funcMarker, funcsToAdd + "\n" + funcMarker);
  console.log("Added stay date change functions");
}

// 4. Load settings in init()
const initSettingsCode = `
          // Fetch settings for checkout time & policies
          fetch("/api/v1/settings/public").then(r => r.json()).then(sData => {
            if (sData.settings?.standard_checkout_time) setStandardCheckOutTime(sData.settings.standard_checkout_time);
            if (sData.settings?.standard_checkin_time) setStandardCheckInTime(sData.settings.standard_checkin_time);
            if (sData.settings?.maximum_stay_nights) setMaxStayNights(Number(sData.settings.maximum_stay_nights));
          }).catch(console.error);
`;

if (!content.includes("/api/v1/settings/public")) {
  content = content.replace(
    'const allRooms: RoomDTO[] = data.rooms || [];',
    'const allRooms: RoomDTO[] = data.rooms || [];' + initSettingsCode
  );
  console.log("Added public settings fetch in init()");
}

// 5. Render Allocated Rooms & Stay Dates Card before Guests Table
const guestTableMarker = '{/* PART 3 & 4: GUESTS TABLE (ONE ROW PER GUEST) */}';
const stayDatesCard = `
      {/* PART 2.5: ALLOCATED ROOMS & STAY SCHEDULE */}
      <Card className="p-4 bg-white border border-[#e1d8c6] rounded-2xl shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1d8c6] pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="text-[#14307a]" size={18} />
            <h3 className="font-bold text-sm text-[#14307a]">Stay Schedule & Stay Length</h3>
            <span className="text-xs bg-[#e8eefc] text-[#14307a] font-semibold px-2 py-0.5 rounded-full">
              {allocations.length} {allocations.length === 1 ? "Room" : "Rooms"}
            </span>
          </div>

          {allocations.length > 1 && (
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700 bg-[#f9f7f2] px-3 py-1.5 rounded-xl border border-[#e1d8c6]">
              <input
                type="checkbox"
                checked={sameDatesForAllRooms}
                onChange={(e) => setSameDatesForAllRooms(e.target.checked)}
                className="rounded text-[#14307a] focus:ring-[#14307a]"
              />
              <span>Same stay dates for all rooms</span>
            </label>
          )}
        </div>

        {allocations.length === 0 ? (
          <div className="py-6 text-center text-xs text-neutral-500">
            No rooms allocated yet. Please select at least one room above.
          </div>
        ) : (
          <div className="space-y-3">
            {allocations.map((alloc, rIdx) => {
              if (sameDatesForAllRooms && rIdx > 0) return null;
              const nights = alloc.nights || 1;
              return (
                <div key={alloc.roomId} className="p-3.5 bg-[#f9f7f2] rounded-xl border border-[#e1d8c6] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-neutral-900 bg-white px-2.5 py-1 rounded-lg border border-[#e1d8c6]">
                        Room {alloc.roomNumber}
                      </span>
                      {sameDatesForAllRooms && allocations.length > 1 && (
                        <span className="text-[11px] text-neutral-500 font-medium">
                          (Applies to all {allocations.length} allocated rooms)
                        </span>
                      )}
                    </div>

                    {/* Quick stay buttons */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-neutral-500 font-medium mr-1">Quick:</span>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 1)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +1 Night
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 2)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +2 Nights
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 7)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +1 Week
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                    {/* Check-In Date */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-In Date (IST) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={alloc.checkInDate}
                        onChange={(e) => handleStayDateChange(rIdx, "checkInDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-In Time */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-In Time
                      </label>
                      <input
                        type="time"
                        value={alloc.checkInTime || standardCheckInTime}
                        onChange={(e) => handleStayDateChange(rIdx, "checkInTime", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-Out Date */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-Out Date <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={alloc.checkOutDate}
                        min={alloc.checkInDate}
                        onChange={(e) => handleStayDateChange(rIdx, "checkOutDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-Out Time + Late Check-out Trigger */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-semibold text-neutral-700 block">
                          Check-Out Time
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRoomForLateCheckout(alloc.roomId);
                            setLateCheckOutTimeInput(alloc.checkOutTime || "14:00");
                            setLateCheckOutReasonInput(alloc.lateCheckOutReason || "");
                            setLateCheckOutFeeInput(alloc.lateCheckOutFeePaise ? alloc.lateCheckOutFeePaise / 100 : 0);
                            setLateCheckOutModalOpen(true);
                          }}
                          className="text-[10px] text-[#14307a] font-bold hover:underline"
                        >
                          {alloc.checkOutTime && alloc.checkOutTime !== standardCheckOutTime ? "Edit Late" : "+ Late C/Out"}
                        </button>
                      </div>
                      <div className="px-2.5 py-1.5 bg-neutral-100 border border-neutral-300 rounded-lg text-neutral-700 font-medium flex items-center justify-between">
                        <span>{alloc.checkOutTime || standardCheckOutTime}</span>
                        {alloc.checkOutTime && alloc.checkOutTime !== standardCheckOutTime && (
                          <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-bold">LATE</span>
                        )}
                      </div>
                    </div>

                    {/* Stay Nights */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Total Nights
                      </label>
                      <input
                        type="number"
                        min="1"
                        max={maxStayNights}
                        value={nights}
                        onChange={(e) => handleStayDateChange(rIdx, "nights", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-bold text-center text-[#14307a]"
                      />
                    </div>
                  </div>

                  {/* Inline Stay Validation Warnings */}
                  {alloc.checkOutDate <= alloc.checkInDate && (
                    <div className="flex items-center gap-1.5 text-xs text-rose-600 font-semibold bg-rose-50 p-2 rounded-lg border border-rose-200">
                      <AlertTriangle size={14} />
                      Check-out date must be strictly after check-in date.
                    </div>
                  )}
                  {nights > maxStayNights && (
                    <div className="flex items-center gap-1.5 text-xs text-amber-700 font-semibold bg-amber-50 p-2 rounded-lg border border-amber-200">
                      <AlertTriangle size={14} />
                      Notice: Stay length ({nights} nights) exceeds hotel maximum stay limit ({maxStayNights} nights).
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
`;

if (!content.includes("Stay Schedule & Stay Length")) {
  content = content.replace(guestTableMarker, stayDatesCard + "\n      " + guestTableMarker);
  console.log("Added stay dates card before guest table");
}

// 6. Add modals at end of page
const modalsToAdd = `
      {/* Availability Conflict Dialog */}
      {conflictModalData && (
        <Dialog
          isOpen={Boolean(conflictModalData)}
          onClose={() => setConflictModalData(null)}
          title="Room Booking Conflict Detected"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={16} />
              <div>
                <b className="block text-sm font-bold mb-1">Room {conflictModalData.roomNumber} is not fully available</b>
                <p>
                  A confirmed reservation or maintenance block begins on{" "}
                  <b>{conflictModalData.maxAvailableCheckOutDate || "an upcoming date"}</b>. The requested stay dates overlap.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <span className="font-semibold text-neutral-700 block">Please choose one of the following actions:</span>
              <div className="flex flex-col gap-2">
                {conflictModalData.maxAvailableCheckOutDate && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const targetRoomId = conflictModalData.roomId;
                      const rIdx = allocations.findIndex(a => a.roomId === targetRoomId);
                      if (rIdx !== -1) {
                        handleStayDateChange(rIdx, "checkOutDate", conflictModalData.maxAvailableCheckOutDate);
                      }
                      setConflictModalData(null);
                    }}
                    className="w-full text-left justify-start"
                  >
                    1. Shorten the stay (Check-out on {conflictModalData.maxAvailableCheckOutDate})
                  </Button>
                )}

                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => {
                    const targetRoomId = conflictModalData.roomId;
                    setAllocations(prev => prev.filter(a => a.roomId !== targetRoomId));
                    setConflictModalData(null);
                    setPickerModalOpen(true);
                  }}
                  className="w-full text-left justify-start"
                >
                  2. Choose another room
                </Button>

                <div className="pt-2 border-t border-neutral-200 space-y-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600 block">
                    3. Manager Override: Continue and notify manager
                  </span>
                  <input
                    type="text"
                    placeholder="Enter written manager reason..."
                    value={conflictModalData.managerOverrideReason || ""}
                    onChange={(e) => setConflictModalData(prev => prev ? { ...prev, managerOverrideReason: e.target.value } : null)}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg text-xs"
                  />
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={!conflictModalData.managerOverrideReason?.trim()}
                    onClick={() => {
                      setConflictModalData(null);
                    }}
                    className="w-full text-xs font-semibold"
                  >
                    Continue with Manager Override
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* Late Check-Out Modal */}
      {lateCheckOutModalOpen && (
        <Dialog
          isOpen={lateCheckOutModalOpen}
          onClose={() => setLateCheckOutModalOpen(false)}
          title="Configure Late Check-Out"
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Requested Check-Out Time
              </label>
              <input
                type="time"
                value={lateCheckOutTimeInput}
                onChange={(e) => setLateCheckOutTimeInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Reason for Late Check-out <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Guest has evening flight"
                value={lateCheckOutReasonInput}
                onChange={(e) => setLateCheckOutReasonInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Late Check-out Fee (₹, optional)
              </label>
              <input
                type="number"
                min="0"
                value={lateCheckOutFeeInput}
                onChange={(e) => setLateCheckOutFeeInput(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
              <Button variant="muted" size="sm" onClick={() => setLateCheckOutModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setAllocations(prev => prev.map(a => {
                    if (selectedRoomForLateCheckout && a.roomId !== selectedRoomForLateCheckout && !sameDatesForAllRooms) {
                      return a;
                    }
                    return {
                      ...a,
                      checkOutTime: lateCheckOutTimeInput,
                      lateCheckOutReason: lateCheckOutReasonInput,
                      lateCheckOutFeePaise: Math.round(lateCheckOutFeeInput * 100)
                    };
                  }));
                  setLateCheckOutModalOpen(false);
                }}
              >
                Apply Late Check-Out
              </Button>
            </div>
          </div>
        </Dialog>
      )}
`;

if (!content.includes("conflictModalData")) {
  const endingMarker = '</Card>\n    </div>\n  );';
  if (content.includes(endingMarker)) {
    content = content.replace(endingMarker, modalsToAdd + '\n      </Card>\n    </div>\n  );');
  } else {
    // Look for closing div
    content = content.replace('    </div>\n  );\n};', modalsToAdd + '\n    </div>\n  );\n};');
  }
  console.log("Added conflict dialog and late checkout modal");
}

if (isCRLF) content = content.replace(/\n/g, "\r\n");
fs.writeFileSync(pagePath, content, "utf-8");
console.log("Successfully patched CheckInPage.tsx");
