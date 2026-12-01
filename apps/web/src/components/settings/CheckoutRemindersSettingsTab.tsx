import React, { useState, useEffect } from "react";
import { Button } from "../ui/Button";
import { Clock, Bell, AlertTriangle, CheckCircle, Eye, Save } from "lucide-react";

export const CheckoutRemindersSettingsTab: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<any>({
    standardCheckOutTime: "09:30",
    standardCheckInTime: "12:00",
    minimumStayNights: 1,
    maximumStayNights: 30,
    dayUseEnabled: false,
    openStayEnabled: false,
    earlyCheckOutPolicy: "charge_as_booked",
    lateCheckOutFeeBands: [],
    lateCheckOutManagerThresholdPaise: 50000,
    reminderSteps: [],
    quietHoursStart: "21:30",
    quietHoursEnd: "06:30",
    overdueGraceMinutes: 15,
    staffAlertEveningTime: "17:00",
    staffAlertMorningTime: "06:30",
    housekeepingAdvanceHours: 2,
    overdueEscalationMinutes: 60,
    guestRequestLinkEnabled: true
  });
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewStep, setPreviewStep] = useState<number>(1);
  const [previewLang, setPreviewLang] = useState<"en" | "hi">("en");

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/v1/settings/checkout-reminders");
        if (res.ok) {
          const data = await res.json();
          if (data.settings) setSettings(data.settings);
        }
      } catch (err) {
        console.error("Failed to load checkout reminder settings", err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/v1/settings/checkout-reminders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings,
          reason: "Updated Check-out & Reminders policy via Settings UI"
        })
      });
      const data = await res.json();
      if (res.ok) {
        setStatusMsg({
          type: "success",
          text: data.warning || "Check-out & Reminders settings saved successfully."
        });
      } else {
        setStatusMsg({ type: "error", text: data.error || "Failed to save settings" });
      }
    } catch {
      setStatusMsg({ type: "error", text: "Network error while saving settings" });
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async (step: number, lang: "en" | "hi") => {
    setPreviewStep(step);
    setPreviewLang(lang);
    try {
      const res = await fetch("/api/v1/reminders/preview-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step, lang })
      });
      if (res.ok) {
        const data = await res.json();
        setPreviewText(data.preview?.text || "");
      }
    } catch {
      setPreviewText("Preview unavailable.");
    }
  };

  if (loading) {
    return <div className="p-6 text-xs text-neutral-500">Loading Check-out & Reminders configuration...</div>;
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-start gap-2 text-amber-900">
        <AlertTriangle className="shrink-0 mt-0.5 text-amber-600" size={16} />
        <div>
          <b className="font-bold block">Policy Scope Notice</b>
          <span>
            Changes to check-out times, reminder schedules, and templates apply to future reminders. Already-scheduled stays keep their current schedule unless modified.
          </span>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl border flex items-center gap-2 font-semibold ${
            statusMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <CheckCircle size={16} />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Section 1: Stay Timing & Policies */}
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] space-y-4">
        <div className="flex items-center gap-2 border-b border-[#e1d8c6] pb-2">
          <Clock size={16} className="text-[#14307a]" />
          <h4 className="font-bold text-sm text-[#14307a]">Standard Stay Timing & Policies</h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Standard Check-In Time (IST)</label>
            <input
              type="time"
              value={settings.standardCheckInTime}
              onChange={(e) => setSettings({ ...settings, standardCheckInTime: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Standard Check-Out Time (IST)</label>
            <input
              type="time"
              value={settings.standardCheckOutTime}
              onChange={(e) => setSettings({ ...settings, standardCheckOutTime: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Min Stay (Nights)</label>
            <input
              type="number"
              min="1"
              value={settings.minimumStayNights}
              onChange={(e) => setSettings({ ...settings, minimumStayNights: Number(e.target.value) })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Max Stay (Nights)</label>
            <input
              type="number"
              min="1"
              max="365"
              value={settings.maximumStayNights}
              onChange={(e) => setSettings({ ...settings, maximumStayNights: Number(e.target.value) })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Early Check-out Policy</label>
            <select
              value={settings.earlyCheckOutPolicy}
              onChange={(e) => setSettings({ ...settings, earlyCheckOutPolicy: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg bg-white"
            >
              <option value="charge_as_booked">Charge as booked (Default)</option>
              <option value="refund_by_policy">Refund unused nights by policy</option>
            </select>
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="dayUse"
              checked={settings.dayUseEnabled}
              onChange={(e) => setSettings({ ...settings, dayUseEnabled: e.target.checked })}
              className="rounded text-[#14307a]"
            />
            <label htmlFor="dayUse" className="font-semibold text-neutral-700 cursor-pointer">
              Allow Day-Use Bookings (0 nights)
            </label>
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="openStay"
              checked={settings.openStayEnabled}
              onChange={(e) => setSettings({ ...settings, openStayEnabled: e.target.checked })}
              className="rounded text-[#14307a]"
            />
            <label htmlFor="openStay" className="font-semibold text-neutral-700 cursor-pointer">
              Allow Open Stay (Manager only)
            </label>
          </div>
        </div>
      </div>

      {/* Section 2: Quiet Hours & Staff Alerts */}
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] space-y-4">
        <div className="flex items-center gap-2 border-b border-[#e1d8c6] pb-2">
          <Bell size={16} className="text-[#14307a]" />
          <h4 className="font-bold text-sm text-[#14307a]">Quiet Hours, Grace Period & Staff Alerts</h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Quiet Hours Start (IST)</label>
            <input
              type="time"
              value={settings.quietHoursStart}
              onChange={(e) => setSettings({ ...settings, quietHoursStart: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Quiet Hours End (IST)</label>
            <input
              type="time"
              value={settings.quietHoursEnd}
              onChange={(e) => setSettings({ ...settings, quietHoursEnd: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Overdue Grace (Minutes)</label>
            <input
              type="number"
              min="5"
              value={settings.overdueGraceMinutes}
              onChange={(e) => setSettings({ ...settings, overdueGraceMinutes: Number(e.target.value) })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Manager Escalation (Minutes)</label>
            <input
              type="number"
              min="15"
              value={settings.overdueEscalationMinutes}
              onChange={(e) => setSettings({ ...settings, overdueEscalationMinutes: Number(e.target.value) })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Evening List Alert (IST)</label>
            <input
              type="time"
              value={settings.staffAlertEveningTime}
              onChange={(e) => setSettings({ ...settings, staffAlertEveningTime: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Morning List Alert (IST)</label>
            <input
              type="time"
              value={settings.staffAlertMorningTime}
              onChange={(e) => setSettings({ ...settings, staffAlertMorningTime: e.target.value })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div>
            <label className="font-semibold text-neutral-700 block mb-1">Housekeeping Advance (Hours)</label>
            <input
              type="number"
              min="1"
              value={settings.housekeepingAdvanceHours}
              onChange={(e) => setSettings({ ...settings, housekeepingAdvanceHours: Number(e.target.value) })}
              className="w-full p-2 border border-[#e1d8c6] rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2 pt-5">
            <input
              type="checkbox"
              id="reqLink"
              checked={settings.guestRequestLinkEnabled}
              onChange={(e) => setSettings({ ...settings, guestRequestLinkEnabled: e.target.checked })}
              className="rounded text-[#14307a]"
            />
            <label htmlFor="reqLink" className="font-semibold text-neutral-700 cursor-pointer">
              Include Guest Extension Link
            </label>
          </div>
        </div>
      </div>

      {/* Section 3: Reminder Steps & Live Preview */}
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] space-y-4">
        <div className="flex items-center justify-between border-b border-[#e1d8c6] pb-2">
          <h4 className="font-bold text-sm text-[#14307a]">Guest Check-Out Reminder Schedule & Templates</h4>
          <span className="text-[11px] text-neutral-500">
            DPDP Compliant · Lead guest name only · No marketing content
          </span>
        </div>

        <div className="space-y-3">
          {(settings.reminderSteps || []).map((st: any, idx: number) => (
            <div key={st.step} className="p-3 bg-[#f9f7f2] rounded-xl border border-[#e1d8c6] space-y-2">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold text-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={st.enabled}
                    onChange={(e) => {
                      const next = [...settings.reminderSteps];
                      next[idx].enabled = e.target.checked;
                      setSettings({ ...settings, reminderSteps: next });
                    }}
                    className="rounded text-[#14307a]"
                  />
                  <span>Step {st.step}: {st.label}</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePreview(st.step, "en")}
                    className="text-[11px] text-[#14307a] font-semibold flex items-center gap-1 hover:underline"
                  >
                    <Eye size={12} /> Preview EN
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePreview(st.step, "hi")}
                    className="text-[11px] text-[#14307a] font-semibold flex items-center gap-1 hover:underline"
                  >
                    <Eye size={12} /> Preview HI
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-[11px] text-neutral-500 block mb-1">English Template</span>
                  <textarea
                    rows={2}
                    value={st.templateEn}
                    onChange={(e) => {
                      const next = [...settings.reminderSteps];
                      next[idx].templateEn = e.target.value;
                      setSettings({ ...settings, reminderSteps: next });
                    }}
                    className="w-full p-2 border border-[#e1d8c6] rounded-lg bg-white text-[11px]"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-neutral-500 block mb-1">Hindi Template</span>
                  <textarea
                    rows={2}
                    value={st.templateHi}
                    onChange={(e) => {
                      const next = [...settings.reminderSteps];
                      next[idx].templateHi = e.target.value;
                      setSettings({ ...settings, reminderSteps: next });
                    }}
                    className="w-full p-2 border border-[#e1d8c6] rounded-lg bg-white text-[11px]"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {previewText && (
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-blue-900 font-bold">
              <span>Sample Preview (Step {previewStep} · {previewLang.toUpperCase()})</span>
              <button type="button" onClick={() => setPreviewText(null)} className="text-[11px] underline">
                Close
              </button>
            </div>
            <p className="text-blue-800 whitespace-pre-wrap">{previewText}</p>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <Button
          variant="primary"
          onClick={handleSave}
          disabled={saving}
          className="px-6 py-2.5 flex items-center gap-2 font-bold"
        >
          <Save size={16} />
          {saving ? "Saving Policies..." : "Save Check-out & Reminder Settings"}
        </Button>
      </div>
    </div>
  );
};
