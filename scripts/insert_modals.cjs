const fs = require("fs");
const path = require("path");

const pagePath = path.resolve("apps/web/src/pages/CheckInPage.tsx");
let content = fs.readFileSync(pagePath, "utf-8");
const isCRLF = content.includes("\r\n");
content = content.replace(/\r\n/g, "\n");

// Remove void statements
content = content.replace(/  void minStayNights;.*\n/, "");

const modals = `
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

content = content.replace("      <BillPreviewModal", modals + "\n      <BillPreviewModal");

if (isCRLF) content = content.replace(/\n/g, "\r\n");
fs.writeFileSync(pagePath, content, "utf-8");
console.log("Successfully placed modals in CheckInPage.tsx");
