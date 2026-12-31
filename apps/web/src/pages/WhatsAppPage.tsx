import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DEFAULT_GOOGLE_REVIEW_URL } from "@coastal-view/shared";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";
import {
  ArrowLeft,
  MessageCircle,
  Send,
  FileText,
  History,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Search,
  Save,
  UserPlus
} from "lucide-react";

interface WhatsAppTemplate {
  id: string;
  key: string;
  name: string;
  category: string;
  body_en: string;
  body_hi: string;
  variables: string[];
  is_active: boolean;
  updated_at: string;
}

interface WhatsAppLog {
  id: string;
  recipient_mobile: string;
  recipient_name?: string;
  template_key: string;
  message_text: string;
  language: "en" | "hi";
  status: "sent" | "delivered" | "read" | "failed" | "blocked_no_consent";
  provider_message_id?: string;
  click_to_chat_url?: string;
  sent_by_name?: string;
  error?: string;
  created_at: string;
}

interface WhatsAppConsent {
  id: string;
  mobile: string;
  guest_name: string;
  opted_in: boolean;
  source: string;
  updated_at: string;
}

interface WhatsAppStats {
  totalSent: number;
  sentToday: number;
  blockedCount: number;
  failedCount: number;
  optedInCount: number;
  optedOutCount: number;
  providerMode: "mock" | "live";
  deliveryChannel?: "cloud_api" | "click_to_chat";
}

interface WhatsAppBookingQuickPick {
  id: string;
  kind: "reservation" | "online" | "group";
  label: string;
  guestName: string;
  guestMobile: string;
  status: string;
  bookingRef: string;
  checkInDate: string;
  checkOutDate: string;
  roomNumber: string;
  roomType: string;
}

function renderPreview(text: string, placeholders: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => placeholders[key] || `[${key}]`);
}

function renderWhatsAppRichText(text: string): React.ReactNode {
  return text.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*[^*\n]+\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {parts.map((part, pIdx) =>
          part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
            <strong key={pIdx} className="font-bold text-neutral-950">
              {part.slice(1, -1)}
            </strong>
          ) : (
            <React.Fragment key={pIdx}>{part}</React.Fragment>
          )
        )}
      </React.Fragment>
    );
  });
}

export default function WhatsAppPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"send" | "templates" | "logs" | "consents">("send");
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [consents, setConsents] = useState<WhatsAppConsent[]>([]);
  const [bookings, setBookings] = useState<WhatsAppBookingQuickPick[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string>("");
  const [stats, setStats] = useState<WhatsAppStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Manual Send State
  const [recipientMobile, setRecipientMobile] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>("welcome");
  const [language, setLanguage] = useState<"en" | "hi">("en");
  const [placeholders, setPlaceholders] = useState<Record<string, string>>({
    hotel_name: "Coastal View Hotel",
    room_number: "",
    booking_ref: "",
    check_in_date: "",
    check_out_date: "",
    room_type: "",
    invoice_number: "",
    amount: "",
    invoice_link: "",
    review_link: DEFAULT_GOOGLE_REVIEW_URL
  });
  const [autofillSummary, setAutofillSummary] = useState<string>("");
  const [autofillLoading, setAutofillLoading] = useState<boolean>(false);
  const lastFetchedDigitsRef = useRef<string>("");
  const [customMessage, setCustomMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [lastClickUrl, setLastClickUrl] = useState<string | null>(null);

  // Template Editing State
  const [editingDrafts, setEditingDrafts] = useState<Record<string, { body_en: string; body_hi: string; is_active: boolean }>>({});
  const [savingTplId, setSavingTplId] = useState<string | null>(null);

  // Log Filters
  const [logStatusFilter, setLogStatusFilter] = useState("all");
  const [logSearch, setLogSearch] = useState("");

  // Consent Search & Add
  const [consentSearch, setConsentSearch] = useState("");
  const [newConsentMobile, setNewConsentMobile] = useState("");
  const [newConsentName, setNewConsentName] = useState("");
  const [newConsentOptedIn, setNewConsentOptedIn] = useState(true);

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [tplRes, logRes, conRes, bkgRes] = await Promise.all([
        fetch("/api/v1/whatsapp/templates"),
        fetch(`/api/v1/whatsapp/logs?status=${encodeURIComponent(logStatusFilter)}&search=${encodeURIComponent(logSearch)}`),
        fetch(`/api/v1/whatsapp/consents?search=${encodeURIComponent(consentSearch)}`),
        fetch("/api/v1/whatsapp/bookings")
      ]);

      if (tplRes.ok) {
        const tData = await tplRes.json();
        setTemplates(tData.templates || []);
        if (tData.provider?.hotelName || tData.provider?.reviewUrl) {
          setPlaceholders(prev => ({
            ...prev,
            ...(tData.provider?.hotelName ? { hotel_name: tData.provider.hotelName } : {}),
            ...(tData.provider?.reviewUrl ? { review_link: tData.provider.reviewUrl } : {})
          }));
        }
        const drafts: Record<string, { body_en: string; body_hi: string; is_active: boolean }> = {};
        for (const t of tData.templates || []) {
          drafts[t.id] = { body_en: t.body_en, body_hi: t.body_hi, is_active: t.is_active };
        }
        setEditingDrafts(drafts);
      }
      if (logRes.ok) {
        const lData = await logRes.json();
        setLogs(lData.logs || []);
        setStats(lData.stats || null);
      }
      if (conRes.ok) {
        const cData = await conRes.json();
        setConsents(cData.consents || []);
      }
      if (bkgRes.ok) {
        const bData = await bkgRes.json();
        setBookings(bData.bookings || []);
      }
    } catch {
      showBanner("err", "Failed to load WhatsApp data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, [logStatusFilter]);

  const fetchGuestDetails = async (
    mobile: string,
    opts?: { overwriteName?: boolean; force?: boolean; templateKey?: string; bookingId?: string }
  ) => {
    const digits = mobile.replace(/\D/g, "");
    const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (last10.length < 10 && !opts?.bookingId) {
      setAutofillSummary("");
      return;
    }
    const tplKey = opts?.templateKey || selectedTemplateKey;
    const cacheKey = `${last10}|${tplKey}|${opts?.bookingId || ""}`;
    if (!opts?.force && lastFetchedDigitsRef.current === cacheKey) {
      return;
    }
    lastFetchedDigitsRef.current = cacheKey;
    setAutofillLoading(true);
    try {
      const qs = new URLSearchParams({
        mobile,
        templateKey: tplKey,
        ...(opts?.bookingId ? { bookingId: opts.bookingId } : {})
      });
      const res = await fetch(`/api/v1/whatsapp/guest-details?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.guestMobile && !mobile.trim()) {
        setRecipientMobile(data.guestMobile);
      }
      if (data.guestName && (opts?.overwriteName || !recipientName.trim())) {
        setRecipientName(data.guestName);
      }
      if (data.placeholders) {
        setPlaceholders(prev => ({
          ...prev,
          hotel_name: data.placeholders.hotel_name || prev.hotel_name,
          room_number: data.placeholders.room_number || "",
          booking_ref: data.placeholders.booking_ref || "",
          check_in_date: data.placeholders.check_in_date || "",
          check_out_date: data.placeholders.check_out_date || "",
          room_type: data.placeholders.room_type || "",
          invoice_number: data.placeholders.invoice_number || "",
          amount: data.placeholders.amount || "",
          invoice_link: data.placeholders.invoice_link || "",
          review_link: data.placeholders.review_link || prev.review_link || DEFAULT_GOOGLE_REVIEW_URL
        }));
      }
      setAutofillSummary(
        data.summary
          ? `Auto-fetched: ${data.summary}`
          : data.found
            ? "Guest record found (no room/booking linked yet)"
            : ""
      );
    } catch {
      // Ignore transient autofill network errors
    } finally {
      setAutofillLoading(false);
    }
  };

  useEffect(() => {
    const digits = recipientMobile.replace(/\D/g, "");
    if (digits.length < 10 && !selectedBookingId) {
      lastFetchedDigitsRef.current = "";
      setAutofillSummary("");
      return;
    }
    const timer = setTimeout(() => {
      void fetchGuestDetails(recipientMobile, {
        templateKey: selectedTemplateKey,
        bookingId: selectedBookingId || undefined
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [recipientMobile, selectedTemplateKey]);

  const currentTemplate = useMemo(
    () => templates.find(t => t.key === selectedTemplateKey) || null,
    [templates, selectedTemplateKey]
  );

  const previewText = useMemo(() => {
    if (selectedTemplateKey === "custom") {
      return customMessage || "Type a custom message...";
    }
    if (!currentTemplate) return "";
    const raw = language === "hi" ? currentTemplate.body_hi : currentTemplate.body_en;
    return renderPreview(raw, {
      ...placeholders,
      guest_name: recipientName || placeholders.guest_name || "Guest"
    });
  }, [selectedTemplateKey, currentTemplate, language, placeholders, recipientName, customMessage]);

  const recipientConsent = useMemo(() => {
    const clean = recipientMobile.replace(/\D/g, "").slice(-10);
    if (clean.length < 10) return null;
    return consents.find(c => c.mobile.replace(/\D/g, "").slice(-10) === clean) || null;
  }, [recipientMobile, consents]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientMobile || recipientMobile.replace(/\D/g, "").length < 10) {
      showBanner("err", "Enter a valid 10-digit mobile number.");
      return;
    }

    const isCloudApi = stats?.providerMode === "live";
    if (!isCloudApi && recipientConsent?.opted_in === false) {
      showBanner("err", "Guest has opted out of WhatsApp communications. Update consent status to send.");
      return;
    }

    setSending(true);
    setLastClickUrl(null);
    try {
      const mergedVars: Record<string, string> = {
        ...placeholders,
        guest_name: recipientName || placeholders.guest_name || "Guest"
      };
      const rawBody =
        selectedTemplateKey === "custom"
          ? customMessage
          : currentTemplate
            ? language === "hi"
              ? currentTemplate.body_hi
              : currentTemplate.body_en
            : "";
      const renderedBody = rawBody.replace(/\{\{(\w+)\}\}/g, (_, key) =>
        mergedVars[key] !== undefined && mergedVars[key] !== "" ? String(mergedVars[key]) : `{{${key}}}`
      );

      if (!isCloudApi && renderedBody) {
        const result = await dispatchClickToWhatsApp({
          recipientMobile,
          recipientName: recipientName || "Guest",
          templateKey: selectedTemplateKey,
          language,
          placeholders,
          messageText: renderedBody,
          openWhatsAppApp: true
        });
        setLastClickUrl(result.url);
        if (result.blockedByConsent) {
          showBanner("err", result.error || "Guest has opted out of WhatsApp communications.");
        } else if (result.error) {
          showBanner("ok", "Opened WhatsApp Web/App (Note: server log warning: " + result.error + ")");
        } else {
          showBanner("ok", `Logged & opened WhatsApp for ${recipientMobile}`);
        }
        fetchAll();
        return;
      }

      const res = await fetch("/api/v1/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientMobile,
          recipientName: recipientName || "Guest",
          templateKey: selectedTemplateKey,
          language,
          placeholders,
          ...(selectedTemplateKey === "custom" ? { messageText: customMessage } : {})
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to send WhatsApp message.");
      } else {
        showBanner("ok", `Message ${data.log.status.toUpperCase()} to ${recipientMobile}`);
        if (data.clickToChatUrl) setLastClickUrl(data.clickToChatUrl);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error sending message.");
    } finally {
      setSending(false);
    }
  };

  const handleSaveTemplate = async (tplId: string) => {
    const draft = editingDrafts[tplId];
    if (!draft) return;
    setSavingTplId(tplId);
    try {
      const res = await fetch(`/api/v1/whatsapp/templates/${tplId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft)
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Could not update template (Manager/Owner only).");
      } else {
        showBanner("ok", `Template "${data.template.name}" saved.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error saving template.");
    } finally {
      setSavingTplId(null);
    }
  };

  const handleToggleConsent = async (mobile: string, guestName: string, optedIn: boolean) => {
    try {
      const res = await fetch("/api/v1/whatsapp/consents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, guestName, optedIn, source: "manual" })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to update consent.");
      } else {
        showBanner("ok", `${guestName} (${mobile}) ${optedIn ? "Opted In" : "Opted Out"}.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error updating consent.");
    }
  };

  const handleAddConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newConsentMobile || newConsentMobile.replace(/\D/g, "").length < 10) {
      showBanner("err", "Valid 10-digit mobile number required.");
      return;
    }
    await handleToggleConsent(newConsentMobile, newConsentName || "Guest", newConsentOptedIn);
    setNewConsentMobile("");
    setNewConsentName("");
  };

  return (
    <div className="min-h-screen bg-[#f8f9fa] pb-12 font-sans text-neutral-800">
      {/* Header */}
      <div className="bg-[#14307a] text-white px-4 py-4 shadow-md">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/dashboard")}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-lg md:text-2xl font-bold flex items-center gap-2">
                <MessageCircle size={22} className="text-[#35b85a]" />
                WhatsApp Guest Messaging
              </h1>
              <p className="text-xs text-white/75">
                Templates, Manual Send, Delivery Log &amp; Guest Consent
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
            >
              {stats?.providerMode === "live" ? "Live Cloud API" : "1-Click WhatsApp Web (Free)"}
            </span>
            <button
              onClick={fetchAll}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all"
              title="Refresh"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border-b ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-300 text-emerald-800"
              : "bg-rose-50 border-rose-300 text-rose-800"
          }`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="underline ml-4">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="max-w-6xl mx-auto px-4 mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Sent Today</div>
          <div className="text-xl font-bold text-[#14307a] mt-0.5">{stats?.sentToday ?? 0}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Total Sent</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5">{stats?.totalSent ?? 0}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Opted-In Guests</div>
          <div className="text-xl font-bold text-neutral-800 mt-0.5">{stats?.optedInCount ?? 0}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Blocked (Opt-Out)</div>
          <div className="text-xl font-bold text-rose-600 mt-0.5">{stats?.blockedCount ?? 0}</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex overflow-x-auto border-b border-neutral-200 bg-white rounded-t-xl px-2">
          {[
            { id: "send", label: "Manual Send", icon: Send },
            { id: "templates", label: "Templates", icon: FileText },
            { id: "logs", label: "Message Log", icon: History },
            { id: "consents", label: "Consent Status", icon: ShieldCheck }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 whitespace-nowrap transition-all ${
                  active
                    ? "border-[#14307a] text-[#14307a] bg-blue-50/40"
                    : "border-transparent text-neutral-500 hover:text-neutral-800"
                }`}
              >
                <Icon size={15} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="bg-white rounded-b-xl border border-t-0 border-neutral-200 p-4 md:p-6 shadow-xs">
          {/* TAB 1: MANUAL SEND */}
          {activeTab === "send" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleSend} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-neutral-700">
                        Guest Mobile *
                      </label>
                      {recipientMobile.replace(/\D/g, "").length >= 10 && (
                        <button
                          type="button"
                          onClick={() =>
                            void fetchGuestDetails(recipientMobile, {
                              overwriteName: true,
                              force: true,
                              templateKey: selectedTemplateKey,
                              bookingId: selectedBookingId || undefined
                            })
                          }
                          className="text-[11px] font-semibold text-[#14307a] hover:underline flex items-center gap-1"
                        >
                          <RefreshCw size={11} className={autofillLoading ? "animate-spin" : ""} />
                          {autofillLoading ? "Fetching..." : "Auto-Fetch Details"}
                        </button>
                      )}
                    </div>
                    <input
                      type="tel"
                      value={recipientMobile}
                      onChange={e => {
                        setRecipientMobile(e.target.value);
                        setSelectedBookingId("");
                      }}
                      placeholder="e.g. 9876543210"
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-[#14307a]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Guest Name
                    </label>
                    <input
                      type="text"
                      value={recipientName}
                      onChange={e => setRecipientName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-[#14307a]"
                    />
                  </div>
                </div>

                {autofillSummary && (
                  <div className="p-2 rounded-lg text-xs font-semibold bg-blue-50 text-[#14307a] border border-blue-200 flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-blue-600 shrink-0" />
                    <span>{autofillSummary}</span>
                  </div>
                )}

                {recipientConsent && (
                  <div
                    className={`p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                      recipientConsent.opted_in
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-rose-50 text-rose-800 border border-rose-200"
                    }`}
                  >
                    {recipientConsent.opted_in ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
                    <span>
                      Consent Status:{" "}
                      <b>{recipientConsent.opted_in ? "Opted In" : "Opted Out (Sending Blocked)"}</b>
                    </span>
                  </div>
                )}

                {(bookings.length > 0 || consents.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {bookings.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                          Quick-Pick Reservation / Booking
                        </label>
                        <select
                          value={selectedBookingId}
                          onChange={e => {
                            const bid = e.target.value;
                            setSelectedBookingId(bid);
                            const b = bookings.find(x => x.id === bid);
                            if (b) {
                              setRecipientMobile(b.guestMobile);
                              setRecipientName(b.guestName);
                              const nextTpl =
                                selectedTemplateKey === "invoice"
                                  ? "invoice"
                                  : b.status === "checked_out"
                                    ? "checkout_thanks"
                                    : ["confirmed", "pending", "pending_confirmation", "held", "tentative"].includes(b.status)
                                      ? "booking_confirmation"
                                      : selectedTemplateKey;
                              setSelectedTemplateKey(nextTpl);
                              setPlaceholders(prev => ({
                                ...prev,
                                booking_ref: b.bookingRef,
                                check_in_date: b.checkInDate,
                                check_out_date: b.checkOutDate,
                                room_number: b.roomNumber,
                                room_type: b.roomType
                              }));
                              void fetchGuestDetails(b.guestMobile, {
                                overwriteName: true,
                                force: true,
                                templateKey: nextTpl,
                                bookingId: b.id
                              });
                            }
                          }}
                          className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-blue-50/40"
                        >
                          <option value="">-- Select a reservation / booking --</option>
                          {bookings.map(b => (
                            <option key={b.id} value={b.id}>
                              {b.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {consents.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                          Quick-Pick from Guest Directory
                        </label>
                        <select
                          value=""
                          onChange={e => {
                            const found = consents.find(c => c.id === e.target.value);
                            if (found) {
                              setSelectedBookingId("");
                              setRecipientMobile(found.mobile);
                              setRecipientName(found.guest_name);
                              void fetchGuestDetails(found.mobile, {
                                overwriteName: true,
                                force: true,
                                templateKey: selectedTemplateKey
                              });
                            }
                          }}
                          className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-neutral-50"
                        >
                          <option value="">-- Select an existing guest --</option>
                          {consents.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.guest_name} ({c.mobile}) {c.opted_in ? "✓ Opted In" : "✗ Opted Out"}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Template
                    </label>
                    <select
                      value={selectedTemplateKey}
                      onChange={e => setSelectedTemplateKey(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                    >
                      {templates.map(t => (
                        <option key={t.key} value={t.key}>
                          {t.name} {!t.is_active ? "(Disabled)" : ""}
                        </option>
                      ))}
                      <option value="custom">Custom Free-Form Message</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Language
                    </label>
                    <div className="flex gap-2">
                      {(["en", "hi"] as const).map(l => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setLanguage(l)}
                          className={`flex-1 py-2 text-xs font-semibold rounded-lg border ${
                            language === l
                              ? "bg-[#14307a] text-white border-[#14307a]"
                              : "bg-white text-neutral-700 border-neutral-300"
                          }`}
                        >
                          {l === "en" ? "English" : "हिन्दी (Hindi)"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {selectedTemplateKey === "custom" ? (
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Custom Message *
                    </label>
                    <textarea
                      rows={4}
                      value={customMessage}
                      onChange={e => setCustomMessage(e.target.value)}
                      placeholder="Write your WhatsApp message..."
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                      required
                    />
                  </div>
                ) : (
                  currentTemplate && (
                    <div className="bg-neutral-50 p-3 rounded-lg border border-neutral-200 space-y-2.5">
                      <div className="text-[11px] font-bold text-neutral-600 uppercase">
                        Template Variables
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {currentTemplate.variables
                          .filter(v => v !== "guest_name")
                          .map(v => (
                            <div key={v}>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-0.5">
                                {v.replace(/_/g, " ")}
                              </label>
                              <input
                                type="text"
                                value={placeholders[v] || ""}
                                onChange={e =>
                                  setPlaceholders(prev => ({ ...prev, [v]: e.target.value }))
                                }
                                placeholder={`Enter ${v}`}
                                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                              />
                            </div>
                          ))}
                      </div>
                    </div>
                  )
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={sending}
                    className="px-4 py-2.5 bg-[#35b85a] hover:bg-[#2ca04d] text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-2 disabled:opacity-50"
                  >
                    <Send size={14} />
                    {sending ? "Sending..." : "Send via WhatsApp"}
                  </button>
                  {lastClickUrl && (
                    <a
                      href={lastClickUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-semibold rounded-lg flex items-center gap-1.5"
                    >
                      <ExternalLink size={14} />
                      Open wa.me Link
                    </a>
                  )}
                </div>
              </form>

              {/* Live Preview Card */}
              <div className="bg-[#e5ddd5] rounded-xl p-4 border border-neutral-300 flex flex-col justify-between min-h-[260px]">
                <div>
                  <div className="text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-3">
                    Live WhatsApp Preview ({language === "hi" ? "Hindi" : "English"})
                  </div>
                  <div className="bg-white rounded-xl rounded-tl-none p-3.5 shadow-sm max-w-md text-xs text-neutral-800 whitespace-pre-wrap leading-relaxed">
                    {renderWhatsAppRichText(previewText)}
                    <div className="text-[10px] text-neutral-400 text-right mt-2">
                      {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ✓✓
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-neutral-600 mt-4">
                  Connected via <strong>1-Click WhatsApp Web/App (Free, no Meta App)</strong>: clicking{" "}
                  <strong>Send via WhatsApp</strong> verifies consent, saves an audit log, and opens WhatsApp directly with this message ready to send.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: TEMPLATES */}
          {activeTab === "templates" && (
            <div className="space-y-4">
              <div className="text-xs text-neutral-600">
                Edit bilingual message templates used across check-in, reservations, billing, and checkout.
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {templates.map(tpl => {
                  const draft = editingDrafts[tpl.id] || {
                    body_en: tpl.body_en,
                    body_hi: tpl.body_hi,
                    is_active: tpl.is_active
                  };
                  return (
                    <div
                      key={tpl.id}
                      className="border border-neutral-200 rounded-xl p-4 bg-neutral-50/50 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-bold text-neutral-900">{tpl.name}</h3>
                          <span className="text-[10px] font-mono text-neutral-500">
                            key: {tpl.key}
                          </span>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.is_active}
                            onChange={e =>
                              setEditingDrafts(prev => ({
                                ...prev,
                                [tpl.id]: { ...draft, is_active: e.target.checked }
                              }))
                            }
                          />
                          Active
                        </label>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {tpl.variables.map(v => (
                          <span
                            key={v}
                            className="px-2 py-0.5 bg-blue-100 text-[#14307a] rounded text-[10px] font-mono"
                          >
                            {`{{${v}}}`}
                          </span>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                          English Body
                        </label>
                        <textarea
                          rows={3}
                          value={draft.body_en}
                          onChange={e =>
                            setEditingDrafts(prev => ({
                              ...prev,
                              [tpl.id]: { ...draft, body_en: e.target.value }
                            }))
                          }
                          className="w-full p-2 text-xs border border-neutral-300 rounded-lg bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                          Hindi Body (हिन्दी)
                        </label>
                        <textarea
                          rows={3}
                          value={draft.body_hi}
                          onChange={e =>
                            setEditingDrafts(prev => ({
                              ...prev,
                              [tpl.id]: { ...draft, body_hi: e.target.value }
                            }))
                          }
                          className="w-full p-2 text-xs border border-neutral-300 rounded-lg bg-white"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          onClick={() => handleSaveTemplate(tpl.id)}
                          disabled={savingTplId === tpl.id}
                          className="px-3.5 py-1.5 bg-[#14307a] hover:bg-[#0f245c] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                        >
                          <Save size={13} />
                          {savingTplId === tpl.id ? "Saving..." : "Save Template"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: MESSAGE LOG */}
          {activeTab === "logs" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 justify-between">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <div className="relative flex-1 max-w-xs">
                    <Search size={14} className="absolute left-3 top-2.5 text-neutral-400" />
                    <input
                      type="text"
                      value={logSearch}
                      onChange={e => setLogSearch(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && fetchAll()}
                      placeholder="Search mobile, guest, message..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <button
                    onClick={fetchAll}
                    className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold rounded-lg"
                  >
                    Filter
                  </button>
                </div>

                <select
                  value={logStatusFilter}
                  onChange={e => setLogStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="sent">Sent</option>
                  <option value="delivered">Delivered</option>
                  <option value="blocked_no_consent">Blocked (No Consent)</option>
                  <option value="failed">Failed</option>
                </select>
              </div>

              {logs.length === 0 ? (
                <div className="py-12 text-center text-xs text-neutral-400">
                  No WhatsApp messages logged yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {logs.map(log => (
                    <div
                      key={log.id}
                      className="border border-neutral-200 rounded-xl p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-neutral-900">
                            {log.recipient_name || "Guest"}
                          </span>
                          <span className="text-xs font-mono text-neutral-600">
                            {log.recipient_mobile}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-semibold uppercase">
                            {log.template_key} ({log.language})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              log.status === "sent" || log.status === "delivered" || log.status === "read"
                                ? "bg-emerald-100 text-emerald-800"
                                : log.status === "blocked_no_consent"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {log.status.replace(/_/g, " ")}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-700">{log.message_text}</p>
                        <div className="text-[10px] text-neutral-400">
                          {new Date(log.created_at).toLocaleString()} • By {log.sent_by_name || "System"}
                        </div>
                      </div>
                      {log.click_to_chat_url && (
                        <a
                          href={log.click_to_chat_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold rounded-lg flex items-center gap-1 self-start sm:self-center shrink-0"
                        >
                          <ExternalLink size={12} />
                          wa.me
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CONSENT STATUS */}
          {activeTab === "consents" && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddConsent}
                className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3"
              >
                <div className="flex-1 min-w-[140px]">
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    value={newConsentMobile}
                    onChange={e => setNewConsentMobile(e.target.value)}
                    placeholder="9876543210"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                    required
                  />
                </div>
                <div className="flex-1 min-w-[140px]">
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    Guest Name
                  </label>
                  <input
                    type="text"
                    value={newConsentName}
                    onChange={e => setNewConsentName(e.target.value)}
                    placeholder="Guest Name"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    Status
                  </label>
                  <select
                    value={newConsentOptedIn ? "in" : "out"}
                    onChange={e => setNewConsentOptedIn(e.target.value === "in")}
                    className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                  >
                    <option value="in">Opted In</option>
                    <option value="out">Opted Out</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#14307a] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                >
                  <UserPlus size={14} />
                  Save Consent
                </button>
              </form>

              <div className="flex items-center gap-2 max-w-xs">
                <Search size={14} className="text-neutral-400" />
                <input
                  type="text"
                  value={consentSearch}
                  onChange={e => setConsentSearch(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && fetchAll()}
                  placeholder="Search guest or mobile..."
                  className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg"
                />
                <button
                  onClick={fetchAll}
                  className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold rounded-lg"
                >
                  Search
                </button>
              </div>

              <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
                {consents.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-400">
                    No consent records found.
                  </div>
                ) : (
                  consents.map(c => (
                    <div
                      key={c.id}
                      className="p-3 bg-white flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-neutral-900">{c.guest_name}</div>
                        <div className="text-[11px] font-mono text-neutral-500">
                          {c.mobile} • source: {c.source}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                            c.opted_in
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {c.opted_in ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                          {c.opted_in ? "OPTED IN" : "OPTED OUT"}
                        </span>
                        <button
                          onClick={() => handleToggleConsent(c.mobile, c.guest_name, !c.opted_in)}
                          className={`px-3 py-1 text-xs font-semibold rounded-lg border ${
                            c.opted_in
                              ? "border-rose-300 text-rose-700 hover:bg-rose-50"
                              : "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          {c.opted_in ? "Mark Opt-Out" : "Mark Opt-In"}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
