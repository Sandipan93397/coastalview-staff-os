import React from "react";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { StatTile, ColourTile } from "../components/ui/Tiles";

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();

  // Role-specific home screens
  if (user?.role === "cook") {
    return (
      <div className="bg-[#10161a] text-white p-6 rounded-2xl min-h-[75vh]">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <span>🍳 Kitchen Display System (KDS)</span>
          </h2>
          <span className="text-xs bg-[#ff5a5f] px-3 py-1 rounded-full font-bold">
            Live Tickets: 1 New
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ff5a5f]">
            <span className="text-xs font-bold text-[#ff5a5f] block mb-1">NEW (1)</span>
            <div className="bg-[#10161a] p-3 rounded-lg mt-2">
              <div className="flex justify-between text-xs font-bold">
                <span>KOT-001 · ROOM 104</span>
                <span className="text-amber-400">1 min ago</span>
              </div>
              <div className="text-sm font-semibold mt-2">
                <div>1 × Masala Chai</div>
                <div>2 × Aloo Paratha with Curd</div>
              </div>
              <Button variant="secondary" size="sm" className="w-full mt-3">
                Accept & Start
              </Button>
            </div>
          </div>

          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ffb02e]">
            <span className="text-xs font-bold text-[#ffb02e] block mb-1">PREPARING (0)</span>
            <p className="text-xs text-neutral-400 mt-4 text-center">No orders preparing</p>
          </div>

          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#3ddc97]">
            <span className="text-xs font-bold text-[#3ddc97] block mb-1">READY FOR PICKUP (0)</span>
            <p className="text-xs text-neutral-400 mt-4 text-center">No orders ready</p>
          </div>
        </div>
      </div>
    );
  }

  if (user?.role === "housekeeping") {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-[#14307a]">🧹 Housekeeping Tasks</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          <Card className="border-l-4 border-[#d4343a]">
            <div className="flex justify-between items-start">
              <div>
                <b className="text-lg">Room 105</b>
                <div className="text-xs text-[#6b7468]">Check-out Cleaning</div>
              </div>
              <Badge status="dirty">To Clean</Badge>
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" size="sm" className="flex-1">
                Start Cleaning
              </Button>
            </div>
          </Card>

          <Card className="border-l-4 border-[#d97a14]">
            <div className="flex justify-between items-start">
              <div>
                <b className="text-lg">Room 204</b>
                <div className="text-xs text-[#6b7468]">Guest Linen Request</div>
              </div>
              <Badge status="maintenance">In Progress</Badge>
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="primary" size="sm" className="flex-1">
                Mark Clean & Ready
              </Button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  if (user?.role === "waiter") {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold text-[#14307a]">🍽️ Waiter Order Terminal</h2>
          <Button variant="primary">
            + New Order (POS)
          </Button>
        </div>
        <Card>
          <b className="text-sm block mb-2">Active Room Service Tickets</b>
          <p className="text-xs text-[#6b7468]">
            Orders placed via guest room QR or staff POS appear here for delivery dispatch.
          </p>
        </Card>
      </div>
    );
  }

  // Manager, Owner, and Reception Full PMS Dashboard View
  const floors = [
    { name: "1st Floor", rooms: [101, 102, 103, 104, 105, 106, 107, 108] },
    { name: "2nd Floor", rooms: [201, 202, 203, 204, 205, 206, 207, 208] }
  ];

  return (
    <div className="space-y-6">
      {/* Top Section */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <ColourTile title="Guest Check-in" icon="✅" colorHex="#2fa36b" />
            <ColourTile title="Guest Check-Out" icon="🚪" colorHex="#3aa6a0" />
            <ColourTile title="Reservations" icon="📅" colorHex="#6d7fd1" badgeCount={2} />
            <ColourTile title="Housekeeping" icon="🧹" colorHex="#3bb7d8" />
            <ColourTile title="Restaurant" icon="🍽️" colorHex="#e8825a" />
            <ColourTile title="WhatsApp" icon="💬" colorHex="#35b85a" />
            <ColourTile title="Rooms" icon="🛏️" colorHex="#b565c9" />
            <ColourTile title="Staff" icon="👥" colorHex="#4f8fe0" />
            <ColourTile title="Floors" icon="🏢" colorHex="#2cbfa3" />
            <ColourTile title="Reports" icon="📊" colorHex="#e2b030" />
            <ColourTile title="Settings" icon="⚙️" colorHex="#8a8a8a" />
            <ColourTile title="Expenses & P&L" icon="💲" colorHex="#e0607a" />
          </div>
        </div>

        {/* Operational Overview Card */}
        <Card className="flex flex-col justify-between">
          <b className="text-xs uppercase text-[#6b7468] tracking-wider block mb-2">Operational Overview</b>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Occupancy" value="12%" />
            <StatTile label="Pending In" value="2" />
            <StatTile label="Departures" value="2" />
            <StatTile label="Revenue Today" value="₹5,000" highlight />
          </div>
        </Card>
      </div>

      {/* 16 Rooms Across 2 Floors Interactive Floor Plan Preview */}
      <Card>
        <div className="flex justify-between items-center mb-3">
          <div>
            <b className="text-sm text-[#14307a] block">Room Status – Interactive Floor View</b>
            <span className="text-xs text-[#6b7468]">16 rooms across 2 floors</span>
          </div>
          <div className="flex gap-2">
            <Badge status="available">12 Available</Badge>
            <Badge status="occupied">2 Occupied</Badge>
            <Badge status="dirty">1 Dirty</Badge>
            <Badge status="maintenance">1 Maintenance</Badge>
          </div>
        </div>

        <div className="space-y-3 mt-4">
          {floors.map((floor) => (
            <div key={floor.name} className="flex items-center gap-3">
              <span className="w-20 text-xs font-bold text-[#6b7468]">{floor.name}</span>
              <div className="flex flex-wrap gap-2 flex-1">
                {floor.rooms.map((roomNo) => {
                  let bg = "bg-[#17583a]"; // available
                  if (roomNo === 101 || roomNo === 102) bg = "bg-[#2f6fc9]"; // occupied
                  if (roomNo === 105) bg = "bg-[#d4343a]"; // dirty
                  if (roomNo === 204) bg = "bg-[#d97a14]"; // maintenance

                  return (
                    <button
                      key={roomNo}
                      className={`${bg} text-white font-bold text-xs rounded-lg px-3.5 py-2 min-w-[50px] shadow-xs hover:brightness-110 cursor-pointer min-h-[44px]`}
                    >
                      {roomNo}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
