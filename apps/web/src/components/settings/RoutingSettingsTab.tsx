import React, { useEffect, useState } from "react";
import { DEFAULT_ROUTING_SETTINGS, RoutingSettingsDTO } from "@coastal-view/shared";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { Save } from "lucide-react";

export const RoutingSettingsTab: React.FC = () => {
  const [cfg, setCfg] = useState<RoutingSettingsDTO>(DEFAULT_ROUTING_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/routing/settings")
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.settings) setCfg(d.settings);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/v1/routing/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg)
      });
      if (res.ok) {
        const d = await res.json();
        setCfg(d.settings);
        setSavedMsg("Routing settings saved.");
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-sm text-slate-500">Loading routing settings...</div>;

  return (
    <div className="space-y-4">
      {savedMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-3 py-2 rounded-lg">
          {savedMsg}
        </div>
      )}

      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900">Alarm Dispatch Rules (Ring Everyone Together)</h3>
            <p className="text-xs text-slate-500">
              Choose whether jobs ring all eligible on-duty staff together (first accept wins) or one at a time.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            Active Default: Ring Everyone Together
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(["housekeeping", "waiter", "cook"] as const).map(role => {
            const val = cfg.dispatchModeByRole?.[role] ?? (role === "housekeeping" && cfg.housekeepingDispatchMode === "one_at_a_time" ? "one_at_a_time" : "ring_together");
            return (
              <div key={role} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <label className="block text-xs font-bold uppercase text-slate-700" htmlFor={`dispatch-${role}`}>
                  {role} Dispatch Mode
                </label>
                <select
                  id={`dispatch-${role}`}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  value={val}
                  onChange={e => {
                    const nextMode = e.target.value as "ring_together" | "one_at_a_time";
                    setCfg({
                      ...cfg,
                      ...(role === "housekeeping"
                        ? { housekeepingDispatchMode: nextMode === "ring_together" ? "ring_both" : "one_at_a_time" }
                        : {}),
                      dispatchModeByRole: {
                        housekeeping: cfg.dispatchModeByRole?.housekeeping ?? "ring_together",
                        waiter: cfg.dispatchModeByRole?.waiter ?? "ring_together",
                        cook: cfg.dispatchModeByRole?.cook ?? "ring_together",
                        [role]: nextMode
                      }
                    });
                  }}
                >
                  <option value="ring_together">Ring everyone together (first accept wins)</option>
                  <option value="one_at_a_time">One at a time (lowest load first)</option>
                </select>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700" htmlFor="busy-behavior-select">
              People who are busy get
            </label>
            <select
              id="busy-behavior-select"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              value={cfg.busyStaffBehavior ?? "silent_notification"}
              onChange={e =>
                setCfg({
                  ...cfg,
                  busyStaffBehavior: e.target.value as "silent_notification" | "ring" | "nothing"
                })
              }
            >
              <option value="silent_notification">Silent notification only (default)</option>
              <option value="ring">Ring loudly anyway</option>
              <option value="nothing">Nothing (skip while busy)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700" htmlFor="pickup-rule-select">
              Ready-for-pickup rings
            </label>
            <select
              id="pickup-rule-select"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              value={cfg.pickupDispatchRule ?? "everyone_at_once"}
              onChange={e =>
                setCfg({
                  ...cfg,
                  pickupDispatchRule: e.target.value as "everyone_at_once" | "owner_first"
                })
              }
            >
              <option value="everyone_at_once">Everyone at once (owner card marked "Your order")</option>
              <option value="owner_first">Owner first for {cfg.offerTimeoutsSec.pickupOwner}s, then everyone</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={(cfg.staggerFewerJobsSec ?? 0) > 0}
            onChange={e => setCfg({ ...cfg, staggerFewerJobsSec: e.target.checked ? 5 : 0 })}
          />
          <span>Stagger ring by 5 seconds to the person with fewer jobs today</span>
        </label>

        <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-blue-900">
          <strong>Live Preview:</strong>{" "}
          Housekeeping ({cfg.dispatchModeByRole?.housekeeping ?? "ring_together"}), Waiter ({cfg.dispatchModeByRole?.waiter ?? "ring_together"}), Cook ({cfg.dispatchModeByRole?.cook ?? "ring_together"}). Busy staff:{" "}
          <span className="font-semibold">{cfg.busyStaffBehavior ?? "silent_notification"}</span>. Pickup:{" "}
          <span className="font-semibold">{cfg.pickupDispatchRule ?? "everyone_at_once"}</span>.{" "}
          {(cfg.staggerFewerJobsSec ?? 0) > 0 ? "5s fairness stagger ON." : "Instant simultaneous ring."}
        </div>
      </Card>

      <Card className="p-4 space-y-4">
        <h3 className="font-bold text-slate-900">Team & Reception Permissions</h3>
        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.managerHasReceptionPermissions}
            onChange={e => setCfg({ ...cfg, managerHasReceptionPermissions: e.target.checked })}
          />
          <span>Manager has reception permissions (handles check-in &amp; guest-order approval)</span>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.preferLeadCookOnEqualLoad !== false}
            onChange={e => setCfg({ ...cfg, preferLeadCookOnEqualLoad: e.target.checked })}
          />
          <span>Offer kitchen tickets to the lead cook first when cooks have equal load</span>
        </label>
      </Card>

      <Card className="p-4 space-y-4">
        <h3 className="font-bold text-slate-900">Capacities & Job Weights</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Waiter Capacity</label>
            <input
              type="number"
              step="0.5"
              value={cfg.capacities.waiter}
              onChange={e => setCfg({ ...cfg, capacities: { ...cfg.capacities, waiter: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Cook Capacity</label>
            <input
              type="number"
              step="1"
              value={cfg.capacities.cook}
              onChange={e => setCfg({ ...cfg, capacities: { ...cfg.capacities, cook: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Housekeeper Capacity</label>
            <input
              type="number"
              step="0.5"
              value={cfg.capacities.housekeeping}
              onChange={e => setCfg({ ...cfg, capacities: { ...cfg.capacities, housekeeping: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Waiter In-Kitchen Weight</label>
            <input
              type="number"
              step="0.1"
              value={cfg.weights.waiterInKitchen}
              onChange={e => setCfg({ ...cfg, weights: { ...cfg.weights, waiterInKitchen: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">HK Quick Delivery Weight</label>
            <input
              type="number"
              step="0.1"
              value={cfg.weights.housekeepingDelivery}
              onChange={e => setCfg({ ...cfg, weights: { ...cfg.weights, housekeepingDelivery: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">HK Cleaning Weight</label>
            <input
              type="number"
              step="0.1"
              value={cfg.weights.housekeepingCleaning}
              onChange={e => setCfg({ ...cfg, weights: { ...cfg.weights, housekeepingCleaning: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
        </div>
      </Card>

      <Card className="p-4 space-y-4">
        <h3 className="font-bold text-slate-900">Offer Timeouts & Escalations (seconds)</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Waiter (sec)</label>
            <input
              type="number"
              value={cfg.offerTimeoutsSec.waiter}
              onChange={e => setCfg({ ...cfg, offerTimeoutsSec: { ...cfg.offerTimeoutsSec, waiter: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Cook (sec)</label>
            <input
              type="number"
              value={cfg.offerTimeoutsSec.cook}
              onChange={e => setCfg({ ...cfg, offerTimeoutsSec: { ...cfg.offerTimeoutsSec, cook: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Housekeeping (sec)</label>
            <input
              type="number"
              value={cfg.offerTimeoutsSec.housekeeping}
              onChange={e => setCfg({ ...cfg, offerTimeoutsSec: { ...cfg.offerTimeoutsSec, housekeeping: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Manager (sec)</label>
            <input
              type="number"
              value={cfg.offerTimeoutsSec.manager}
              onChange={e => setCfg({ ...cfg, offerTimeoutsSec: { ...cfg.offerTimeoutsSec, manager: Number(e.target.value) } })}
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.ringAllIfAllBusyEnabled}
              onChange={e => setCfg({ ...cfg, ringAllIfAllBusyEnabled: e.target.checked })}
            />
            <span>If everyone is busy, ring all on-duty people together after X seconds</span>
          </label>
          {cfg.ringAllIfAllBusyEnabled && (
            <div className="max-w-xs">
              <input
                type="number"
                value={cfg.ringAllAfterSec}
                onChange={e => setCfg({ ...cfg, ringAllAfterSec: Number(e.target.value) })}
                className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
              />
            </div>
          )}
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="font-bold text-slate-900">Owner Quiet Hours & Notifications</h3>
        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.ownerQuietHours.enabled}
            onChange={e => setCfg({ ...cfg, ownerQuietHours: { ...cfg.ownerQuietHours, enabled: e.target.checked } })}
          />
          <span>Respect quiet hours for non-urgent owner alerts</span>
        </label>
        <div className="flex items-center gap-3 text-sm">
          <input
            type="time"
            value={cfg.ownerQuietHours.start}
            onChange={e => setCfg({ ...cfg, ownerQuietHours: { ...cfg.ownerQuietHours, start: e.target.value } })}
            className="border border-slate-300 rounded-lg px-2.5 py-1"
          />
          <span>to</span>
          <input
            type="time"
            value={cfg.ownerQuietHours.end}
            onChange={e => setCfg({ ...cfg, ownerQuietHours: { ...cfg.ownerQuietHours, end: e.target.value } })}
            className="border border-slate-300 rounded-lg px-2.5 py-1"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.ownerAlwaysNotify}
            onChange={e => setCfg({ ...cfg, ownerAlwaysNotify: e.target.checked })}
          />
          <span>Always notify me too (Owner receives copy of routed jobs)</span>
        </label>
      </Card>

      <Card className="p-4 space-y-4">
        <h3 className="font-bold text-slate-900">Kitchen Timers &amp; Alarm Guardrails</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Kitchen Amber (min)</label>
            <input
              type="number"
              value={cfg.kitchenTimers?.amberMinutes ?? 10}
              onChange={e =>
                setCfg({
                  ...cfg,
                  kitchenTimers: {
                    amberMinutes: Number(e.target.value),
                    redMinutes: cfg.kitchenTimers?.redMinutes ?? 20
                  }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Kitchen Red (min)</label>
            <input
              type="number"
              value={cfg.kitchenTimers?.redMinutes ?? 20}
              onChange={e =>
                setCfg({
                  ...cfg,
                  kitchenTimers: {
                    amberMinutes: cfg.kitchenTimers?.amberMinutes ?? 10,
                    redMinutes: Number(e.target.value)
                  }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Max Critical Ring (sec)</label>
            <input
              type="number"
              value={cfg.alarmRules?.maxCriticalRingSec ?? 120}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, maxCriticalRingSec: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Urgent Ring (sec)</label>
            <input
              type="number"
              value={cfg.alarmRules?.urgentRingSec ?? 30}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, urgentRingSec: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Seen Reminder (sec)</label>
            <input
              type="number"
              value={cfg.alarmRules?.seenReminderSec ?? 60}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, seenReminderSec: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Burst Window (sec)</label>
            <input
              type="number"
              value={cfg.alarmRules?.burstWindowSec ?? 30}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, burstWindowSec: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ring Cooldown (sec)</label>
            <input
              type="number"
              value={cfg.alarmRules?.perPersonCooldownSec ?? 10}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, perPersonCooldownSec: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Orphan Offer Age (min)</label>
            <input
              type="number"
              value={cfg.alarmRules?.orphanOfferMaxMinutes ?? 5}
              onChange={e =>
                setCfg({
                  ...cfg,
                  alarmRules: { ...cfg.alarmRules, orphanOfferMaxMinutes: Number(e.target.value) }
                })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-1.5"
            />
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          <Save className="w-4 h-4 mr-1.5" />
          {saving ? "Saving..." : "Save Routing Settings"}
        </Button>
      </div>
    </div>
  );
};
