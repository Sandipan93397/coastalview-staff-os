import React, { useState } from "react";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { StatTile, ColourTile } from "../components/ui/Tiles";
import { Dialog } from "../components/ui/Dialog";
import { ProgressRing, AlarmBanner } from "../components/ui/Widgets";
import { formatPaiseToINR } from "@coastal-view/shared";

export const DesignPreviewPage: React.FC = () => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [showAlert, setShowAlert] = useState(true);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#14307a]">Design System & Component Preview</h1>
          <p className="text-xs text-[#6b7468]">
            Verifying warm beige UI theme, Indian currency formatting, accessibility & mobile responsiveness.
          </p>
        </div>
        <Button variant="navy" onClick={() => setDialogOpen(true)}>
          Test Modal Dialog
        </Button>
      </div>

      {/* Alarm Banner Component */}
      {showAlert && (
        <AlarmBanner
          room="104"
          guestName="Rahul Sen"
          items="1x Masala Chai, 2x Aloo Paratha with Curd"
          onAccept={() => alert("Order Accepted")}
          onReject={() => setShowAlert(false)}
        />
      )}

      {/* Grid of Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <b className="text-sm text-[#14307a] block mb-2">Indian Number Formatting</b>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[#6b7468]">Room 101 Tariff:</span>
              <b className="font-mono">{formatPaiseToINR(250000)}</b>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6b7468]">Suite 201 Tariff:</span>
              <b className="font-mono">{formatPaiseToINR(300000)}</b>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6b7468]">Daily Revenue:</span>
              <b className="font-mono text-[#1f7a4d]">{formatPaiseToINR(4500000)}</b>
            </div>
          </div>
        </Card>

        <Card>
          <b className="text-sm text-[#14307a] block mb-2">Occupancy & Metric Rings</b>
          <div className="flex justify-around items-center pt-2">
            <ProgressRing progress={68} label="Occupancy (11/16)" />
            <ProgressRing progress={90} label="Cleaning Done" />
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <b className="text-sm text-[#14307a] block mb-2">Operational Overview Stat Tiles</b>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <StatTile label="Occupancy" value="68%" />
            <StatTile label="Pending In" value="2" />
            <StatTile label="Departures" value="3" />
            <StatTile label="Today Revenue" value="₹45,000" highlight />
          </div>
        </Card>
      </div>

      {/* Buttons & Status Badges */}
      <Card>
        <b className="text-sm text-[#14307a] block mb-3">Button Variants (44px min touch target)</b>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="primary">Primary Green (#1f7a4d)</Button>
          <Button variant="secondary">Secondary Orange (#d97a14)</Button>
          <Button variant="destructive">Destructive Red (#d4343a)</Button>
          <Button variant="navy">Navy Table Header (#14307a)</Button>
          <Button variant="muted">Muted Slate (#7a808a)</Button>
          <Button variant="pill">Pill Outline</Button>
        </div>

        <b className="text-sm text-[#14307a] block mt-6 mb-3">Room & Ticket Status Badges</b>
        <div className="flex flex-wrap gap-2">
          <Badge status="available">Available (16)</Badge>
          <Badge status="occupied">Occupied (9)</Badge>
          <Badge status="dirty">Dirty / Cleaning (2)</Badge>
          <Badge status="maintenance">Maintenance (1)</Badge>
          <Badge status="blocked">Blocked</Badge>
          <Badge status="new">KOT: New</Badge>
          <Badge status="preparing">KOT: Preparing</Badge>
          <Badge status="ready">KOT: Ready</Badge>
        </div>
      </Card>

      {/* Module Action Gradient Tiles */}
      <Card>
        <b className="text-sm text-[#14307a] block mb-3">Module Action Tiles (from Prototype)</b>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          <ColourTile title="Guest Check-in" icon="✅" colorHex="#2fa36b" onClick={() => {}} />
          <ColourTile title="Guest Check-Out" icon="🚪" colorHex="#3aa6a0" onClick={() => {}} />
          <ColourTile title="Reservations" icon="📅" colorHex="#6d7fd1" badgeCount={2} onClick={() => {}} />
          <ColourTile title="Housekeeping" icon="🧹" colorHex="#3bb7d8" onClick={() => {}} />
          <ColourTile title="Restaurant" icon="🍽️" colorHex="#e8825a" badgeCount={1} onClick={() => {}} />
          <ColourTile title="WhatsApp" icon="💬" colorHex="#35b85a" onClick={() => {}} />
          <ColourTile title="Rooms" icon="🛏️" colorHex="#b565c9" onClick={() => {}} />
          <ColourTile title="Staff" icon="👥" colorHex="#4f8fe0" onClick={() => {}} />
          <ColourTile title="Floors" icon="🏢" colorHex="#2cbfa3" onClick={() => {}} />
          <ColourTile title="Reports" icon="📊" colorHex="#e2b030" onClick={() => {}} />
          <ColourTile title="Settings" icon="⚙️" colorHex="#8a8a8a" onClick={() => {}} />
          <ColourTile title="Expenses & P&L" icon="💲" colorHex="#e0607a" onClick={() => {}} />
        </div>
      </Card>

      {/* Navy Header Table Preview */}
      <Card className="p-0 overflow-hidden">
        <div className="bg-[#14307a] text-white px-4 py-3 font-semibold text-sm flex justify-between items-center">
          <span>Allocated Rooms Table (Navy Header Standard)</span>
          <span className="text-xs font-normal">2 Rooms Selected</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e1d8c6] text-[#6b7468] bg-[#f3ece0]/40">
                <th className="p-3">ROOM</th>
                <th className="p-3">RENT/NIGHT</th>
                <th className="p-3">GST</th>
                <th className="p-3">LEAD GUEST</th>
                <th className="p-3">STATUS</th>
                <th className="p-3">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1d8c6]">
              <tr>
                <td className="p-3 font-bold text-[#14307a]">101</td>
                <td className="p-3 font-mono">₹2,500.00</td>
                <td className="p-3 font-mono">₹300.00</td>
                <td className="p-3">Rahul Sen (+91 9876543210)</td>
                <td className="p-3"><Badge status="occupied">Occupied</Badge></td>
                <td className="p-3">
                  <Button variant="navy" size="sm">Setup</Button>
                </td>
              </tr>
              <tr>
                <td className="p-3 font-bold text-[#14307a]">201</td>
                <td className="p-3 font-mono">₹3,000.00</td>
                <td className="p-3 font-mono">₹360.00</td>
                <td className="p-3">Meera Das (+91 9123456780)</td>
                <td className="p-3"><Badge status="available">Available</Badge></td>
                <td className="p-3">
                  <Button variant="primary" size="sm">Check In</Button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Test Dialog */}
      <Dialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Interactive Dialog Preview"
      >
        <p className="text-xs text-[#6b7468] mb-4">
          This accessible dialog matches the Coastal View navy header design specifications.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="muted" size="sm" onClick={() => setDialogOpen(false)}>
            Close
          </Button>
          <Button variant="primary" size="sm" onClick={() => setDialogOpen(false)}>
            Confirm
          </Button>
        </div>
      </Dialog>
    </div>
  );
};
