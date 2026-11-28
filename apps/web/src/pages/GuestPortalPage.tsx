import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { MenuItemDTO, formatPaiseToINR } from "@coastal-view/shared";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Dialog } from "../components/ui/Dialog";
import {
  Coffee,
  Droplet,
  Sparkles,
  Luggage,
  BedDouble,
  ShoppingBag,
  ShieldCheck,
  CreditCard,
  Plus,
  Minus,
  X
} from "lucide-react";

export const GuestPortalPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get("token");

  // Guest Session State
  const [isVerified, setIsVerified] = useState(false);
  const [stayInfo, setStayInfo] = useState<{
    stayId: string;
    roomNumber: string;
    guestName: string;
    checkInDate?: string;
    checkOutDate?: string;
  } | null>(null);

  // Manual verification form
  const [verifyRoomNumber, setVerifyRoomNumber] = useState("");
  const [verificationKey, setVerificationKey] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);

  // Menu & Cart State
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [cart, setCart] = useState<{ [itemId: string]: number }>({});
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"room_bill" | "upi">("room_bill");
  const [orderLoading, setOrderLoading] = useState(false);

  // Service Call Feedback
  const [serviceFeedback, setServiceFeedback] = useState<string | null>(null);

  // Active Order Tracking
  const [activeOrder, setActiveOrder] = useState<{
    id: string;
    orderNumber: string;
    status: string;
    approvalStatus: string;
    totalPaise: number;
    items?: { name: string; quantity: number }[];
  } | null>(null);

  // 1. Initial verification check
  useEffect(() => {
    if (tokenFromUrl) {
      // Auto-verify with QR token
      fetch("/api/v1/guest/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenFromUrl })
      })
        .then(res => res.json())
        .then(data => {
          if (data.success && data.stay) {
            setStayInfo(data.stay);
            setIsVerified(true);
          }
        })
        .catch(() => {});
    } else {
      // Check existing cookie
      fetch("/api/v1/guest/stay")
        .then(res => res.json())
        .then(data => {
          if (data.stay) {
            setStayInfo(data.stay);
            setIsVerified(true);
          }
        })
        .catch(() => {});
    }
  }, [tokenFromUrl]);

  // 2. Load menu once verified
  useEffect(() => {
    if (!isVerified) return;

    fetch("/api/v1/guest/menu")
      .then(res => res.json())
      .then(data => {
        setCategories(data.categories || []);
        setMenuItems(data.items || []);
      })
      .catch(() => {});
  }, [isVerified]);

  // 3. Live order tracking poll
  useEffect(() => {
    if (!activeOrder?.id) return;

    const interval = setInterval(() => {
      fetch(`/api/v1/guest/orders/track/${activeOrder.id}`)
        .then(res => res.json())
        .then(data => {
          if (data.order) {
            setActiveOrder(prev => ({ ...prev, ...data.order }));
          }
        })
        .catch(() => {});
    }, 4000);

    return () => clearInterval(interval);
  }, [activeOrder?.id]);

  // Handle manual login
  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError("");
    setVerifyLoading(true);

    try {
      const res = await fetch("/api/v1/guest/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomNumber: verifyRoomNumber.trim(),
          verificationKey: verificationKey.trim()
        })
      });
      const data = await res.json();
      setVerifyLoading(false);

      if (!res.ok) {
        setVerifyError(data.error || "Verification failed");
        return;
      }

      setStayInfo(data.stay);
      setIsVerified(true);
    } catch {
      setVerifyLoading(false);
      setVerifyError("Network error. Please try again.");
    }
  };

  // Cart operations
  const updateQty = (id: string, delta: number) => {
    setCart(prev => {
      const current = prev[id] || 0;
      const next = current + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  };

  const cartEntries = Object.entries(cart)
    .map(([id, qty]) => {
      const item = menuItems.find(m => m.id === id);
      return item ? { item, qty, total: item.pricePaise * qty } : null;
    })
    .filter(Boolean) as { item: MenuItemDTO; qty: number; total: number }[];

  const subtotalPaise = cartEntries.reduce((s, e) => s + e.total, 0);
  const gstPaise = Math.round(subtotalPaise * 0.05);
  const grandTotalPaise = subtotalPaise + gstPaise;

  // Service Request
  const handleServiceRequest = async (type: "water" | "cleaning" | "linen" | "luggage", label: string) => {
    try {
      const res = await fetch("/api/v1/guest/service-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestType: type })
      });
      if (res.ok) {
        setServiceFeedback(`✅ ${label} dispatched! Staff on their way to Room ${stayInfo?.roomNumber}.`);
        setTimeout(() => setServiceFeedback(null), 6000);
      }
    } catch {
      setServiceFeedback("Service request failed. Please dial front desk.");
    }
  };

  // Place Food Order
  const handlePlaceOrder = async () => {
    if (cartEntries.length === 0) return;
    setOrderLoading(true);

    try {
      const orderPayload = {
        paymentMethod,
        items: cartEntries.map(e => ({
          menuItemId: e.item.id,
          quantity: e.qty
        }))
      };

      const res = await fetch("/api/v1/guest/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderPayload)
      });
      const data = await res.json();

      if (!res.ok) {
        alert(data.error || "Failed to place order.");
        setOrderLoading(false);
        return;
      }

      const createdOrder = data.order;

      // If Razorpay Online Payment selected, run test mode verification
      if (paymentMethod === "upi") {
        const rzpRes = await fetch("/api/v1/guest/razorpay/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amountPaise: grandTotalPaise })
        });
        const rzpData = await rzpRes.json();

        // Simulate Razorpay checkout verification
        await fetch("/api/v1/guest/razorpay/verify-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpayOrderId: rzpData.order.id,
            razorpayPaymentId: "pay_test_" + Math.random().toString(36).substring(2, 9),
            razorpaySignature: "test_mock_signature",
            orderId: createdOrder.id
          })
        });

        createdOrder.status = "placed";
        createdOrder.paymentStatus = "paid_upi";
      }

      setActiveOrder({
        ...createdOrder,
        items: cartEntries.map(e => ({ name: e.item.name, quantity: e.qty }))
      });
      setCart({});
      setCartModalOpen(false);
      setOrderLoading(false);
    } catch {
      alert("Error placing order.");
      setOrderLoading(false);
    }
  };

  // 1. Unverified Screen
  if (!isVerified) {
    return (
      <div className="min-h-screen bg-[#f3ece0] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-6 md:p-8 shadow-xl border border-[#e1d8c6] text-center space-y-6">
          <div>
            <span className="text-4xl">🌊</span>
            <h1 className="text-2xl font-bold text-[#14307a] mt-2">Coastal View OS</h1>
            <p className="text-xs text-[#6b7468] uppercase tracking-widest mt-1">
              Guest In-Room Digital Concierge
            </p>
          </div>

          <div className="bg-[#f3ece0]/60 p-4 rounded-2xl text-xs text-[#6b7468] leading-relaxed">
            Welcome to Coastal View Luxury Stay & Dining. Please verify your room details to unlock in-room dining, housekeeping, and front desk assistance.
          </div>

          <form onSubmit={handleVerify} className="space-y-4 text-left">
            {verifyError && (
              <div className="bg-[#fde8e8] text-[#b42323] p-3 rounded-xl text-xs font-semibold">
                ⚠️ {verifyError}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-[#14307a] block mb-1">
                Room Number
              </label>
              <input
                type="text"
                placeholder="e.g. 101, 107, 201, 209"
                value={verifyRoomNumber}
                onChange={e => setVerifyRoomNumber(e.target.value)}
                required
                className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-4 py-2.5 text-sm font-bold text-[#1b2a22] focus:bg-white focus:outline-hidden"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#14307a] block mb-1">
                Guest Last Name or Last 4 Digits of Mobile
              </label>
              <input
                type="text"
                placeholder="e.g. Sen or 3210"
                value={verificationKey}
                onChange={e => setVerificationKey(e.target.value)}
                required
                className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-4 py-2.5 text-sm font-semibold text-[#1b2a22] focus:bg-white focus:outline-hidden"
              />
            </div>

            <Button
              variant="primary"
              type="submit"
              disabled={verifyLoading}
              className="w-full py-3 text-sm font-bold shadow-md"
            >
              {verifyLoading ? "Verifying Room..." : "Unlock In-Room Portal →"}
            </Button>
          </form>

          <div className="text-[11px] text-[#6b7468] flex items-center justify-center gap-1">
            <ShieldCheck size={14} className="text-[#2fa36b]" />
            <span>Secure session tied to your room stay. No password required.</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. Verified In-Room Portal
  const filteredItems = menuItems.filter(
    i => activeCategory === "all" || i.categoryId === activeCategory
  );

  return (
    <div className="min-h-screen bg-[#f3ece0] pb-28 text-[#1b2a22]">
      {/* Top Banner Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#e1d8c6] px-4 py-3 shadow-xs">
        <div className="max-w-xl mx-auto flex justify-between items-center">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-base">🌊</span>
              <b className="text-sm font-extrabold text-[#14307a]">Coastal View</b>
              <span className="bg-[#14307a] text-white text-[11px] font-black px-2 py-0.5 rounded-full">
                ROOM {stayInfo?.roomNumber}
              </span>
            </div>
            <p className="text-xs text-[#6b7468] truncate">
              Welcome, {stayInfo?.guestName || "Guest"}
            </p>
          </div>

          <Button
            variant="muted"
            size="sm"
            onClick={() => {
              setIsVerified(false);
              setStayInfo(null);
            }}
            className="text-[11px]"
          >
            Switch Room
          </Button>
        </div>
      </header>

      <div className="max-w-xl mx-auto p-4 space-y-5">
        {/* Service Feedback Toast */}
        {serviceFeedback && (
          <div className="bg-[#2fa36b] text-white p-3 rounded-2xl text-xs font-bold shadow-md flex justify-between items-center animate-in fade-in">
            <span>{serviceFeedback}</span>
            <button onClick={() => setServiceFeedback(null)} className="p-1">
              <X size={14} />
            </button>
          </div>
        )}

        {/* Quick Service Calls */}
        <Card className="bg-white border-[#e1d8c6] p-4">
          <b className="text-xs text-[#14307a] uppercase tracking-wider block mb-2.5">
            🛎️ 1-Tap Room Assistance
          </b>
          <div className="grid grid-cols-4 gap-2 text-center">
            <button
              onClick={() => handleServiceRequest("water", "Mineral Water")}
              className="bg-[#f3ece0]/60 hover:bg-[#f3ece0] active:scale-95 p-2.5 rounded-2xl flex flex-col items-center gap-1 transition-transform cursor-pointer"
            >
              <Droplet size={20} className="text-[#3bb7d8]" />
              <span className="text-[11px] font-bold text-[#14307a]">Water</span>
            </button>

            <button
              onClick={() => handleServiceRequest("cleaning", "Room Cleaning")}
              className="bg-[#f3ece0]/60 hover:bg-[#f3ece0] active:scale-95 p-2.5 rounded-2xl flex flex-col items-center gap-1 transition-transform cursor-pointer"
            >
              <Sparkles size={20} className="text-[#2fa36b]" />
              <span className="text-[11px] font-bold text-[#14307a]">Clean</span>
            </button>

            <button
              onClick={() => handleServiceRequest("linen", "Fresh Towels & Linen")}
              className="bg-[#f3ece0]/60 hover:bg-[#f3ece0] active:scale-95 p-2.5 rounded-2xl flex flex-col items-center gap-1 transition-transform cursor-pointer"
            >
              <BedDouble size={20} className="text-[#e8825a]" />
              <span className="text-[11px] font-bold text-[#14307a]">Linen</span>
            </button>

            <button
              onClick={() => handleServiceRequest("luggage", "Bell Desk Assistance")}
              className="bg-[#f3ece0]/60 hover:bg-[#f3ece0] active:scale-95 p-2.5 rounded-2xl flex flex-col items-center gap-1 transition-transform cursor-pointer"
            >
              <Luggage size={20} className="text-[#b565c9]" />
              <span className="text-[11px] font-bold text-[#14307a]">Luggage</span>
            </button>
          </div>
        </Card>

        {/* Live Active Order Tracker */}
        {activeOrder && (
          <Card className="bg-[#14307a] text-white p-4">
            <div className="flex justify-between items-center mb-2">
              <span className="font-mono text-xs font-bold text-amber-300">
                {activeOrder.orderNumber}
              </span>
              <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full uppercase font-bold">
                {activeOrder.status === "pending_approval"
                  ? "Awaiting Manager Approval"
                  : activeOrder.status}
              </span>
            </div>

            {/* Stepper Progress */}
            <div className="grid grid-cols-4 gap-1 my-3 text-center text-[10px]">
              <div
                className={`py-1 rounded ${
                  activeOrder.status === "pending_approval"
                    ? "bg-amber-400 text-black font-bold animate-pulse"
                    : "bg-emerald-500 text-white font-bold"
                }`}
              >
                1. Placed
              </div>
              <div
                className={`py-1 rounded ${
                  activeOrder.status === "placed"
                    ? "bg-amber-400 text-black font-bold animate-pulse"
                    : ["preparing", "ready", "delivered"].includes(activeOrder.status)
                    ? "bg-emerald-500 text-white font-bold"
                    : "bg-white/20 text-white/60"
                }`}
              >
                2. Accepted
              </div>
              <div
                className={`py-1 rounded ${
                  activeOrder.status === "preparing"
                    ? "bg-amber-400 text-black font-bold animate-pulse"
                    : ["ready", "delivered"].includes(activeOrder.status)
                    ? "bg-emerald-500 text-white font-bold"
                    : "bg-white/20 text-white/60"
                }`}
              >
                3. Cooking
              </div>
              <div
                className={`py-1 rounded ${
                  activeOrder.status === "ready"
                    ? "bg-amber-400 text-black font-bold animate-pulse"
                    : activeOrder.status === "delivered"
                    ? "bg-emerald-500 text-white font-bold"
                    : "bg-white/20 text-white/60"
                }`}
              >
                4. Delivery
              </div>
            </div>

            <p className="text-xs text-neutral-200">
              {activeOrder.status === "pending_approval" &&
                "Order is awaiting reception verification. Will be sent to kitchen immediately once approved."}
              {activeOrder.status === "placed" &&
                "Order approved & sent to Chef Suresh Das in the kitchen!"}
              {activeOrder.status === "preparing" &&
                "Chef is currently cooking your order fresh in the kitchen."}
              {activeOrder.status === "ready" &&
                "Food is ready! Waiter is on the way up to Room " + stayInfo?.roomNumber + "."}
              {activeOrder.status === "delivered" &&
                "Delivered to your room. Enjoy your meal!"}
            </p>
          </Card>
        )}

        {/* In-Room Dining Menu Section */}
        <div>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-bold text-[#14307a] flex items-center gap-1.5">
              <Coffee size={18} />
              <span>In-Room Dining Menu</span>
            </h2>
            <span className="text-xs text-[#6b7468]">5% Food GST</span>
          </div>

          {/* Category Tabs */}
          <div className="flex gap-1.5 overflow-x-auto pb-2 scrollbar-none">
            <button
              onClick={() => setActiveCategory("all")}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer ${
                activeCategory === "all"
                  ? "bg-[#14307a] text-white"
                  : "bg-white border border-[#e1d8c6] text-[#6b7468]"
              }`}
            >
              All Items ({menuItems.length})
            </button>
            {categories.map(c => (
              <button
                key={c.id}
                onClick={() => setActiveCategory(c.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer ${
                  activeCategory === c.id
                    ? "bg-[#14307a] text-white"
                    : "bg-white border border-[#e1d8c6] text-[#6b7468]"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Items List */}
          <div className="space-y-2.5 mt-3">
            {filteredItems.map(item => {
              const qty = cart[item.id] || 0;
              return (
                <div
                  key={item.id}
                  className="bg-white p-3.5 rounded-2xl border border-[#e1d8c6] flex justify-between items-center gap-3 shadow-xs"
                >
                  <div className="space-y-0.5 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          item.isVeg ? "bg-[#2fa36b]" : "bg-[#d4343a]"
                        }`}
                        title={item.isVeg ? "Pure Veg" : "Non-Veg"}
                      />
                      <b className="text-sm font-bold text-[#1b2a22]">{item.name}</b>
                    </div>
                    <div className="text-xs font-semibold text-[#14307a]">
                      {formatPaiseToINR(item.pricePaise)}
                    </div>
                  </div>

                  {/* Quantity Controls */}
                  {qty === 0 ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => updateQty(item.id, 1)}
                      className="px-4 font-bold"
                    >
                      + ADD
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2 bg-[#f3ece0] px-2 py-1 rounded-xl border border-[#e1d8c6]">
                      <button
                        onClick={() => updateQty(item.id, -1)}
                        className="p-1 text-[#14307a] hover:bg-white rounded-md cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="font-bold text-xs min-w-[16px] text-center">{qty}</span>
                      <button
                        onClick={() => updateQty(item.id, 1)}
                        className="p-1 text-[#14307a] hover:bg-white rounded-md cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Bottom Cart Bar */}
      {cartEntries.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/95 backdrop-blur-md border-t border-[#e1d8c6] z-40 shadow-xl">
          <div className="max-w-xl mx-auto flex justify-between items-center">
            <div>
              <div className="text-xs text-[#6b7468]">
                {cartEntries.reduce((s, e) => s + e.qty, 0)} items in tray
              </div>
              <div className="text-base font-bold text-[#14307a]">
                {formatPaiseToINR(grandTotalPaise)}
              </div>
            </div>

            <Button
              variant="primary"
              onClick={() => setCartModalOpen(true)}
              className="flex items-center gap-2 px-6 font-bold shadow-lg"
            >
              <ShoppingBag size={16} />
              <span>View Tray & Order →</span>
            </Button>
          </div>
        </div>
      )}

      {/* Cart & Checkout Modal */}
      <Dialog
        isOpen={cartModalOpen}
        onClose={() => setCartModalOpen(false)}
        title="🛒 Room Service Tray"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="divide-y divide-[#e1d8c6] max-h-[40vh] overflow-y-auto">
            {cartEntries.map(({ item, qty, total }) => (
              <div key={item.id} className="py-2.5 flex justify-between items-center">
                <div>
                  <b className="text-xs block">{item.name}</b>
                  <span className="text-[11px] text-[#6b7468]">
                    {qty} × {formatPaiseToINR(item.pricePaise)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-xs">{formatPaiseToINR(total)}</span>
                  <div className="flex items-center gap-1 bg-[#f3ece0] rounded-lg p-0.5">
                    <button onClick={() => updateQty(item.id, -1)} className="p-1">
                      <Minus size={12} />
                    </button>
                    <span className="text-xs font-bold px-1">{qty}</span>
                    <button onClick={() => updateQty(item.id, 1)} className="p-1">
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pricing Breakdown */}
          <div className="bg-[#f3ece0] p-3 rounded-xl space-y-1 text-xs">
            <div className="flex justify-between text-[#6b7468]">
              <span>Subtotal:</span>
              <span>{formatPaiseToINR(subtotalPaise)}</span>
            </div>
            <div className="flex justify-between text-[#6b7468]">
              <span>Food GST (5%):</span>
              <span>{formatPaiseToINR(gstPaise)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm text-[#14307a] pt-1 border-t border-black/10">
              <span>Total Payable:</span>
              <span>{formatPaiseToINR(grandTotalPaise)}</span>
            </div>
          </div>

          {/* Payment Method Choice */}
          <div>
            <b className="text-xs text-[#14307a] block mb-2">Select Payment Method:</b>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod("room_bill")}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                  paymentMethod === "room_bill"
                    ? "border-[#14307a] bg-[#14307a]/5 ring-2 ring-[#14307a]"
                    : "border-[#e1d8c6] bg-white opacity-80"
                }`}
              >
                <b className="text-xs block text-[#14307a]">Charge to Room Bill</b>
                <span className="text-[10px] text-[#6b7468]">
                  Added to Room {stayInfo?.roomNumber} folio (Staff approved)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("upi")}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                  paymentMethod === "upi"
                    ? "border-[#2fa36b] bg-[#2fa36b]/5 ring-2 ring-[#2fa36b]"
                    : "border-[#e1d8c6] bg-white opacity-80"
                }`}
              >
                <div className="flex items-center gap-1">
                  <CreditCard size={14} className="text-[#2fa36b]" />
                  <b className="text-xs block text-[#2fa36b]">Pay Online (Razorpay)</b>
                </div>
                <span className="text-[10px] text-[#6b7468]">
                  Instant UPI / GPay / Card (TEST Mode)
                </span>
              </button>
            </div>
          </div>

          <Button
            variant="primary"
            onClick={handlePlaceOrder}
            disabled={orderLoading}
            className="w-full py-3 text-sm font-bold shadow-lg"
          >
            {orderLoading
              ? "Placing Order..."
              : paymentMethod === "room_bill"
              ? "Send Order to Front Desk (Room Bill) →"
              : `Pay ${formatPaiseToINR(grandTotalPaise)} via Razorpay →`}
          </Button>
        </div>
      </Dialog>
    </div>
  );
};
