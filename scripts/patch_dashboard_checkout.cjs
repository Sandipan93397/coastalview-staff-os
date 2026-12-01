const fs = require("fs");
const path = require("path");

const dashPath = path.resolve("apps/web/src/pages/DashboardPage.tsx");
let content = fs.readFileSync(dashPath, "utf-8");
const isCRLF = content.includes("\r\n");
content = content.replace(/\r\n/g, "\n");

// 1. Add helper for checkout status badge and counts
const goingToVacateLine = '  const goingToVacate = rooms.filter(r => r.status === "occupied");';
const newGoingToVacate = `  const todayStr = new Date().toISOString().split("T")[0];
  const getCheckoutUrgency = (r: RoomDTO) => {
    const outDate = r.currentStay?.checkOutDate || todayStr;
    const outTime = (r.currentStay as any)?.lateCheckOutTime || "09:30";
    const expectedMs = new Date(\`\${outDate}T\${outTime}:00+05:30\`).getTime();
    const diffMs = expectedMs - Date.now();
    const diffHours = diffMs / (1000 * 60 * 60);

    if (diffMs < 0) {
      const overdueMins = Math.abs(Math.round(diffMs / 60000));
      const label = overdueMins >= 60 ? \`Overdue \${Math.floor(overdueMins / 60)}h \${overdueMins % 60}m\` : \`Overdue \${overdueMins}m\`;
      return { status: "overdue", colorClass: "bg-rose-100 text-rose-800 border-rose-300", label, diffMs };
    } else if (diffHours <= 2) {
      const leftMins = Math.max(1, Math.round(diffMs / 60000));
      return { status: "soon", colorClass: "bg-amber-100 text-amber-800 border-amber-300", label: \`\${leftMins}m left\`, diffMs };
    } else {
      const leftHours = Math.round(diffHours);
      const label = leftHours >= 24 ? \`\${Math.round(leftHours / 24)}d left\` : \`\${leftHours}h left\`;
      return { status: "ok", colorClass: "bg-emerald-100 text-emerald-800 border-emerald-300", label, diffMs };
    }
  };

  const goingToVacate = rooms
    .filter(r => r.status === "occupied")
    .sort((a, b) => getCheckoutUrgency(a).diffMs - getCheckoutUrgency(b).diffMs);

  const departuresTodayCount = goingToVacate.filter(r => (r.currentStay?.checkOutDate || todayStr) === todayStr).length;
  const overdueCount = goingToVacate.filter(r => getCheckoutUrgency(r).status === "overdue").length;`;

if (!content.includes("getCheckoutUrgency")) {
  content = content.replace(goingToVacateLine, newGoingToVacate);
  console.log("Added checkout urgency helpers in DashboardPage.tsx");
}

// 2. Update Overview KPI StatTiles
const oldStatTiles = `            <StatTile label="Occupancy" value={\`\${computedOccupancyPercent}%\`} />
            <StatTile label="Pending In" value={summary.pendingCheckins} />
            <StatTile label="Departures" value={roomStatusCounts.occupied} />
            <StatTile label="Revenue Today" value={formatPaiseToINR(summary.revenueTodayPaise)} highlight />`;

const newStatTiles = `            <StatTile label="Occupancy" value={\`\${computedOccupancyPercent}%\`} />
            <StatTile label="Departures Today" value={departuresTodayCount} />
            <StatTile label="Overdue" value={overdueCount} />
            <StatTile label="Revenue Today" value={formatPaiseToINR(summary.revenueTodayPaise)} highlight />`;

if (content.includes(oldStatTiles)) {
  content = content.replace(oldStatTiles, newStatTiles);
  console.log("Updated Overview KPI cards with Departures Today & Overdue");
}

// 3. Update Going to Vacate section
const oldGoingList = `            {goingToVacate.map(r => (
              <div
                key={r.id}
                className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center"
              >
                <div>
                  <b className="text-sm block">Room {r.roomNumber}</b>
                  <span className="text-xs text-[#6b7468]">
                    {r.currentStay?.guestName || "Guest"} · Checkout scheduled
                  </span>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleRoomClick(r)}
                >
                  Check-out
                </Button>
              </div>
            ))}`;

const newGoingList = `            {goingToVacate.map(r => {
              const urg = getCheckoutUrgency(r);
              const outDate = r.currentStay?.checkOutDate || todayStr;
              const outTime = (r.currentStay as any)?.lateCheckOutTime || "09:30";
              return (
                <div
                  key={r.id}
                  className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <b className="text-sm">Room {r.roomNumber}</b>
                      <span className={\`text-[10px] font-bold px-2 py-0.5 rounded-full border \${urg.colorClass}\`}>
                        {urg.label}
                      </span>
                    </div>
                    <span className="text-xs text-[#6b7468] block mt-0.5">
                      {r.currentStay?.guestName || "Guest"} · C/Out: {outDate} {outTime} IST
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => handleRoomClick(r)}
                    >
                      Extend
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleRoomClick(r)}
                    >
                      Check-out
                    </Button>
                  </div>
                </div>
              );
            })}`;

if (content.includes(oldGoingList)) {
  content = content.replace(oldGoingList, newGoingList);
  console.log("Updated Going to Vacate list with urgency badges and Extend button");
}

if (isCRLF) content = content.replace(/\n/g, "\r\n");
fs.writeFileSync(dashPath, content, "utf-8");
console.log("Successfully patched DashboardPage.tsx");
