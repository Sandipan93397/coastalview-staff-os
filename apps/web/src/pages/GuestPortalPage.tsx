import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  MenuItemDTO,
  GuestPortalConfigDTO,
  GuestOrderDTO,
  GuestPaymentChoice,
  formatPaiseToINR
} from "@coastal-view/shared";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Dialog } from "../components/ui/Dialog";
import {
  getOrCreateDeviceId,
  saveFallbackSessionToken,
  loadFallbackSessionToken
} from "../utils/guestSessionStore";
import {
  UtensilsCrossed,
  ShoppingBag,
  ShieldCheck,
  CreditCard,
  Plus,
  Minus,
  Phone,
  ClipboardList,
  AlertCircle,
  Package,
  Star,
  Search,
  CheckCircle2,
  Clock
} from "lucide-react";

type Lang = "en" | "hi";

export interface CartItem {
  id: string;
  name: string;
  pricePaise: number;
  type: "food" | "room_item";
  isFree?: boolean;
  maxLimit?: number;
  quantity: number;
}

const CART_STORAGE_KEY = "guest_portal_cart_v2";
const TRACKED_IDS_KEY = "guest_portal_tracked_orders";

const COPY: Record<
  Lang,
  {
    brand: string;
    subtitle: string;
    foodTab: string;
    roomItemsTab: string;
    myOrdersTab: string;
    searchPlaceholder: string;
    allItems: string;
    freeBadge: string;
    maxLimit: string;
    addBtn: string;
    itemsInTray: string;
    viewTray: string;
    placeOrder: string;
    trayTitle: string;
    notesPlaceholder: string;
    subtotal: string;
    gstLabel: string;
    totalPayable: string;
    checkoutTitle: string;
    checkoutSubtitle: string;
    roomLabel: string;
    roomPlaceholder: string;
    nameLabel: string;
    namePlaceholder: string;
    mobileLast4Label: string;
    mobileLast4Placeholder: string;
    paymentMethodLabel: string;
    addToRoomBill: string;
    addToRoomBillDesc: string;
    payNow: string;
    payNowDesc: string;
    confirmAndPlaceOrder: string;
    sendingOrder: string;
    noOrdersYet: string;
    markReceivedBtn: string;
    rateTitle: string;
    ratePlaceholder: string;
    submitRating: string;
    needHelp: string;
    privacyNotice: string;
    holdNotice: string;
    cancelNotice: string;
    neutralMismatch: string;
    pausedNotice: string;
  }
> = {
  en: {
    brand: "Coastal View",
    subtitle: "In-Room Dining & Guest Services",
    foodTab: "Food & Drinks",
    roomItemsTab: "Room Items",
    myOrdersTab: "My Orders",
    searchPlaceholder: "Search items (e.g. Biryani, Towels, Water)...",
    allItems: "All Items",
    freeBadge: "Complimentary",
    maxLimit: "Max per request",
    addBtn: "+ ADD",
    itemsInTray: "items in tray",
    viewTray: "View Tray & Checkout",
    placeOrder: "Place Order",
    trayTitle: "Your Order Tray",
    notesPlaceholder: "Special requests or delivery notes (optional)...",
    subtotal: "Subtotal",
    gstLabel: "Taxes / GST",
    totalPayable: "Total Payable",
    checkoutTitle: "Confirm Room & Details",
    checkoutSubtitle: "Enter your room and name to send your order directly to staff.",
    roomLabel: "Room Number",
    roomPlaceholder: "e.g. 101",
    nameLabel: "Guest Name",
    namePlaceholder: "Enter your name",
    mobileLast4Label: "Last 4 Digits of Mobile",
    mobileLast4Placeholder: "e.g. 3210",
    paymentMethodLabel: "Payment Choice",
    addToRoomBill: "Add to Room Bill",
    addToRoomBillDesc: "Pay at front desk upon check-out",
    payNow: "Pay Now (Online)",
    payNowDesc: "UPI / Credit or Debit Card",
    confirmAndPlaceOrder: "Confirm & Place Order →",
    sendingOrder: "Sending Order...",
    noOrdersYet: "No active orders in this session yet.",
    markReceivedBtn: "Received",
    rateTitle: "Rate Your Experience",
    ratePlaceholder: "How was the service? Any feedback? (optional)",
    submitRating: "Submit Rating",
    needHelp: "Need help? Call front desk",
    privacyNotice: "Privacy notice: We use your entered room number and name only to confirm and deliver your order.",
    holdNotice: "Order is on hold",
    cancelNotice: "Order was cancelled",
    neutralMismatch: "We couldn't confirm these details. You can still send your order and our team will call your room to confirm, or call reception.",
    pausedNotice: "Ordering without confirmed details is temporarily paused for this room. Please call reception."
  },
  hi: {
    brand: "कोस्टल व्यू",
    subtitle: "इन-रूम डाइनिंग और अतिथि सेवाएं",
    foodTab: "भोजन और पेय",
    roomItemsTab: "कमरे का सामान",
    myOrdersTab: "मेरे ऑर्डर",
    searchPlaceholder: "खोजें (जैसे बिरयानी, तौलिया, पानी)...",
    allItems: "सभी आइटम",
    freeBadge: "मुफ्त",
    maxLimit: "अधिकतम सीमा",
    addBtn: "+ जोड़ें",
    itemsInTray: "ट्रे में आइटम",
    viewTray: "ट्रे देखें और चेकआउट",
    placeOrder: "ऑर्डर दें",
    trayTitle: "आपकी ऑर्डर ट्रे",
    notesPlaceholder: "विशेष अनुरोध या डिलीवरी नोट (वैकल्पिक)...",
    subtotal: "उप-योग",
    gstLabel: "कर / जीएसटी",
    totalPayable: "कुल देय",
    checkoutTitle: "कमरा और विवरण पुष्टि",
    checkoutSubtitle: "स्टाफ को अपना ऑर्डर भेजने के लिए अपना कमरा नंबर और नाम दर्ज करें।",
    roomLabel: "कमरा नंबर",
    roomPlaceholder: "उदा. 101",
    nameLabel: "अतिथि का नाम",
    namePlaceholder: "अपना नाम दर्ज करें",
    mobileLast4Label: "मोबाइल के अंतिम 4 अंक",
    mobileLast4Placeholder: "उदा. 3210",
    paymentMethodLabel: "भुगतान का तरीका",
    addToRoomBill: "कमरे के बिल में जोड़ें",
    addToRoomBillDesc: "चेक-आउट पर रिसेप्शन पर भुगतान करें",
    payNow: "अभी ऑनलाइन भुगतान करें",
    payNowDesc: "यूपीआई / कार्ड",
    confirmAndPlaceOrder: "पुष्टि करें और ऑर्डर भेजें →",
    sendingOrder: "ऑर्डर भेजा जा रहा है...",
    noOrdersYet: "इस सत्र में अभी कोई सक्रिय ऑर्डर नहीं है।",
    markReceivedBtn: "प्राप्त हुआ",
    rateTitle: "अपनी रेटिंग दें",
    ratePlaceholder: "सेवा कैसी लगी? कोई सुझाव? (वैकल्पिक)",
    submitRating: "रेटिंग जमा करें",
    needHelp: "मदद चाहिए? रिसेप्शन पर कॉल करें",
    privacyNotice: "गोपनीयता सूचना: हम आपके दर्ज किए गए कमरे के नंबर और नाम का उपयोग केवल आपके ऑर्डर की पुष्टि और डिलीवरी के लिए करते हैं।",
    holdNotice: "ऑर्डर रोक दिया गया है",
    cancelNotice: "ऑर्डर रद्द कर दिया गया",
    neutralMismatch: "हम इन विवरणों की पुष्टि नहीं कर सके। आप फिर भी अपना ऑर्डर भेज सकते हैं और हमारी टीम पुष्टि के लिए आपके कमरे में कॉल करेगी।",
    pausedNotice: "इस कमरे के लिए बिना पुष्टि वाले विवरण के साथ ऑर्डर अस्थायी रूप से रोका गया है। कृपया रिसेप्शन पर कॉल करें।"
  }
};

export const GuestPortalPage: React.FC = () => {
  const [lang, setLang] = useState<Lang>("en");
  const t = COPY[lang];

  // Config
  const [config, setConfig] = useState<GuestPortalConfigDTO>({
    portalEnabled: true,
    requireMobileLast4: false,
    orderingHours: { start: "07:00", end: "23:00" },
    receptionPhone: "+91 98765 43210",
    onlinePaymentsEnabled: true,
    turnstileSiteKey: null,
    highValueThresholdPaise: 300000,
    maxItemsPerOrder: 20,
    maxOrderValuePaise: 1500000
  });

  // Active view tab
  const [activeTab, setActiveTab] = useState<"food" | "room_items" | "orders">("food");

  // Catalogue data
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [roomItems, setRoomItems] = useState<any[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Sticky Cart stored in localStorage (no personal data)
  const [cart, setCart] = useState<{ [id: string]: CartItem }>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Tray Modal & Checkout Verification Popup
  const [trayModalOpen, setTrayModalOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState("");
  const [paymentChoice, setPaymentChoice] = useState<GuestPaymentChoice>("room_bill");

  // Verification popup fields
  const [roomNumberInput, setRoomNumberInput] = useState("");
  const [guestNameInput, setGuestNameInput] = useState("");
  const [mobileLast4Input, setMobileLast4Input] = useState("");
  const [companyFax, setCompanyFax] = useState(""); // Honeypot
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [priceChangePrompt, setPriceChangePrompt] = useState<{
    oldTotalPaise: number;
    newSubtotalPaise: number;
    newTaxPaise: number;
    newTotalPaise: number;
    message: string;
  } | null>(null);

  // Orders and Tracking
  const [verifiedStay, setVerifiedStay] = useState<any>(null);
  const [myOrders, setMyOrders] = useState<GuestOrderDTO[]>([]);
  const [trackedOrderIds, setTrackedOrderIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(TRACKED_IDS_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Rating Modal
  const [ratingModalOrder, setRatingModalOrder] = useState<GuestOrderDTO | null>(null);
  const [ratingValue, setRatingValue] = useState<number>(5);
  const [ratingFeedback, setRatingFeedback] = useState<string>("");
  const [ratingSubmitting, setRatingSubmitting] = useState<boolean>(false);

  // Sync cart to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {}
  }, [cart]);

  // Sync tracked order IDs to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(TRACKED_IDS_KEY, JSON.stringify(trackedOrderIds));
    } catch {}
  }, [trackedOrderIds]);

  // Fetch initial config, menu, and room items (Browse without login)
  useEffect(() => {
    // 1. Config
    fetch("/api/v1/guest/config")
      .then(r => r.json())
      .then(data => {
        if (data.config) setConfig(data.config);
        if (data.activeStay) setVerifiedStay(data.activeStay);
      })
      .catch(() => {});

    // 2. Food Menu
    fetch("/api/v1/guest/menu")
      .then(r => r.json())
      .then(data => {
        setCategories(data.categories || []);
        setMenuItems(data.items || []);
      })
      .catch(() => {});

    // 3. Room Items Catalogue
    fetch("/api/v1/guest/room-items")
      .then(r => r.json())
      .then(data => {
        setRoomItems(data.items || []);
      })
      .catch(() => {});
  }, []);

  const guestFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const fallback = await loadFallbackSessionToken();
    const headers = new Headers(init.headers || {});
    if (fallback && !headers.has("X-Guest-Session")) {
      headers.set("X-Guest-Session", fallback);
    }
    return fetch(url, {
      ...init,
      credentials: "include",
      headers
    });
  }, []);

  // Poll orders
  const loadOrders = useCallback(async () => {
    try {
      const res = await guestFetch("/api/v1/guest/orders");
      if (res.ok) {
        const data = await res.json();
        setMyOrders(data.orders || []);
      }
    } catch {}
  }, [guestFetch]);

  useEffect(() => {
    loadOrders();
    const interval = setInterval(loadOrders, 3500);
    return () => clearInterval(interval);
  }, [loadOrders]);

  // Cart operations
  const addFoodItem = (item: MenuItemDTO) => {
    setCart(prev => {
      const cur = prev[item.id];
      const qty = (cur?.quantity || 0) + 1;
      return {
        ...prev,
        [item.id]: {
          id: item.id,
          name: item.name,
          pricePaise: item.pricePaise,
          type: "food",
          quantity: qty
        }
      };
    });
  };

  const addRoomItem = (item: any) => {
    const maxLimit = item.limitPerRequest || 5;
    setCart(prev => {
      const cur = prev[item.id];
      const curQty = cur?.quantity || 0;
      if (curQty >= maxLimit) return prev;
      return {
        ...prev,
        [item.id]: {
          id: item.id,
          name: item.name,
          pricePaise: item.isFree ? 0 : item.pricePaise || 0,
          type: "room_item",
          isFree: item.isFree,
          maxLimit,
          quantity: curQty + 1
        }
      };
    });
  };

  const updateCartQty = (id: string, delta: number) => {
    setCart(prev => {
      const item = prev[id];
      if (!item) return prev;
      const nextQty = item.quantity + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      if (item.maxLimit && nextQty > item.maxLimit) return prev;
      return {
        ...prev,
        [id]: { ...item, quantity: nextQty }
      };
    });
  };

  const cartList = useMemo(() => Object.values(cart), [cart]);
  const totalItemCount = useMemo(() => cartList.reduce((acc, it) => acc + it.quantity, 0), [cartList]);
  const cartSubtotalPaise = useMemo(
    () => cartList.reduce((acc, it) => acc + (it.pricePaise || 0) * it.quantity, 0),
    [cartList]
  );
  const cartGstPaise = useMemo(() => Math.round(cartSubtotalPaise * 0.05), [cartSubtotalPaise]);
  const cartGrandTotalPaise = cartSubtotalPaise + cartGstPaise;

  const cartType = useMemo<"food" | "room_items">(() => {
    const hasFood = cartList.some(i => i.type === "food");
    return hasFood ? "food" : "room_items";
  }, [cartList]);

  // Handle Order Placement from Checkout Popup
  const submitGuestOrder = async (acceptPriceVersion = false) => {
    if (cartList.length === 0) return;
    if (!roomNumberInput.trim() || !guestNameInput.trim()) {
      setOrderError("Please enter your room number and name.");
      return;
    }

    setOrderSubmitting(true);
    setOrderError("");

    try {
      const deviceId = await getOrCreateDeviceId();
      const payload = {
        type: cartType,
        roomNumber: roomNumberInput.trim(),
        guestName: guestNameInput.trim(),
        mobileLast4: config.requireMobileLast4 ? mobileLast4Input.trim() : undefined,
        paymentChoice: cartType === "food" ? paymentChoice : "room_bill",
        notes: orderNotes.trim() || undefined,
        companyFax, // Honeypot
        turnstileToken: turnstileRequired ? turnstileToken.trim() : undefined,
        deviceId,
        acceptPriceVersion,
        items: cartList.map(it => ({
          menuItemId: it.id,
          roomItemId: it.id,
          name: it.name,
          quantity: it.quantity,
          cartPricePaise: it.pricePaise
        }))
      };

      const res = await guestFetch("/api/v1/guest/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      setOrderSubmitting(false);

      if (res.status === 409 && (data.code === "PRICE_CHANGED" || data.error === "PRICE_CHANGED")) {
        setPriceChangePrompt({
          oldTotalPaise: Number(data.oldTotalPaise || 0),
          newSubtotalPaise: Number(data.newSubtotalPaise || 0),
          newTaxPaise: Number(data.newTaxPaise || 0),
          newTotalPaise: Number(data.newTotalPaise || 0),
          message: data.message || "Menu prices updated since you added items to your tray."
        });
        return;
      }

      if (res.status === 403 && data.turnstileRequired) {
        setTurnstileRequired(true);
        setOrderError(data.error || "Security check required. Please verify.");
        return;
      }

      if (!res.ok) {
        setOrderError(data.message || data.error || "Unable to place order.");
        return;
      }

      // Save fallback token if provided
      if (data.sessionFallbackToken) {
        await saveFallbackSessionToken(data.sessionFallbackToken);
      }

      // Record order ID in tracked orders
      if (data.order?.id) {
        setTrackedOrderIds(prev => [data.order.id, ...prev.filter(id => id !== data.order.id)]);
      }

      // Clear cart
      setPriceChangePrompt(null);
      setCart({});
      localStorage.removeItem(CART_STORAGE_KEY);
      setOrderNotes("");
      setCheckoutModalOpen(false);
      setTrayModalOpen(false);
      setActiveTab("orders");
      await loadOrders();
    } catch {
      setOrderSubmitting(false);
      setOrderError("Network error while submitting order. Please try again.");
    }
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitGuestOrder(false);
  };

  // Handle Mark Received and Rating
  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingModalOrder) return;
    setRatingSubmitting(true);
    try {
      const trackingKey = ratingModalOrder.trackingId || ratingModalOrder.id;
      await guestFetch(`/api/v1/guest/orders/${trackingKey}/received`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: ratingValue,
          feedback: ratingFeedback.trim() || undefined
        })
      });
      setRatingModalOrder(null);
      setRatingFeedback("");
      setRatingSubmitting(false);
      await loadOrders();
    } catch {
      setRatingSubmitting(false);
      setRatingModalOrder(null);
    }
  };

  // Filtered Food Menu items
  const filteredMenuItems = useMemo(() => {
    return menuItems.filter(item => {
      const matchCat = activeCategory === "all" || item.categoryId === activeCategory;
      const matchQuery = !searchQuery || item.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchQuery;
    });
  }, [menuItems, activeCategory, searchQuery]);

  // Filtered Room items
  const filteredRoomItems = useMemo(() => {
    return roomItems.filter(item => {
      return !searchQuery || item.name.toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [roomItems, searchQuery]);

  // Render Order Tracker Card
  const renderOrderTracker = (order: GuestOrderDTO) => {
    const isCancelled = order.status === "cancelled" || order.approvalStatus === "declined";
    const isOnHold = order.status === "on_hold";
    const isDelivered = order.status === "delivered";

    // Status display badge text
    let badgeText = "Received";
    let badgeClass = "bg-blue-100 text-blue-800";

    switch (order.status) {
      case "new":
      case "pending_approval":
        badgeText = "Received (Reviewing)";
        badgeClass = "bg-blue-100 text-blue-900";
        break;
      case "on_hold":
        badgeText = "On Hold";
        badgeClass = "bg-amber-100 text-amber-900 animate-pulse";
        break;
      case "confirmed":
        badgeText = "Confirmed";
        badgeClass = "bg-emerald-100 text-emerald-900";
        break;
      case "waiter_assigned":
        badgeText = "Waiter Assigned";
        badgeClass = "bg-indigo-100 text-indigo-900";
        break;
      case "preparing":
        badgeText = "Preparing in Kitchen";
        badgeClass = "bg-orange-100 text-orange-900";
        break;
      case "ready":
        badgeText = "Ready for Pickup";
        badgeClass = "bg-teal-100 text-teal-900";
        break;
      case "on_the_way":
        badgeText = "On the Way to Room";
        badgeClass = "bg-purple-100 text-purple-900";
        break;
      case "delivered":
        badgeText = "Delivered";
        badgeClass = "bg-emerald-600 text-white font-bold";
        break;
      case "cancelled":
        badgeText = "Cancelled";
        badgeClass = "bg-red-100 text-red-900";
        break;
      default:
        badgeText = order.status;
    }

    return (
      <Card key={order.id} className="p-4 bg-white border border-[#e1d8c6] shadow-sm space-y-3" data-testid={`order-card-${order.id}`}>
        <div className="flex justify-between items-start gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-black text-[#14307a]">{order.orderNumber}</span>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600">
                {order.type === "room_items" ? "Room Items" : "Food Order"}
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">Room {order.roomNumber}</p>
          </div>
          <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${badgeClass}`} data-testid={`order-status-${order.id}`}>
            {badgeText}
          </span>
        </div>

        {/* Hold Notice */}
        {isOnHold && (
          <div className="bg-amber-50 border border-amber-300 p-2.5 rounded-xl text-xs text-amber-900 flex items-start gap-2">
            <Clock size={16} className="text-amber-700 shrink-0 mt-0.5" />
            <div>
              <b className="block">{t.holdNotice}</b>
              <span>{order.holdReason || "Our team is processing your request and will update shortly."}</span>
            </div>
          </div>
        )}

        {/* Cancel Notice */}
        {isCancelled && (
          <div className="bg-red-50 border border-red-300 p-2.5 rounded-xl text-xs text-red-900 flex items-start gap-2">
            <AlertCircle size={16} className="text-red-700 shrink-0 mt-0.5" />
            <div>
              <b className="block">{t.cancelNotice}</b>
              <span>{order.cancelTellGuest || order.rejectionReason || "Order could not be fulfilled."}</span>
            </div>
          </div>
        )}

        {/* Progress Timeline */}
        {!isCancelled && !isOnHold && (
          <div className="space-y-1.5 py-1">
            <div className="grid grid-cols-4 gap-1 text-[10px] text-center font-bold">
              <div className={`py-1 rounded ${["new", "pending_approval", "confirmed", "waiter_assigned", "preparing", "ready", "on_the_way", "delivered"].includes(order.status) ? "bg-[#14307a] text-white" : "bg-neutral-100 text-neutral-400"}`}>
                1. Received
              </div>
              <div className={`py-1 rounded ${["confirmed", "waiter_assigned", "preparing", "ready", "on_the_way", "delivered"].includes(order.status) ? "bg-[#14307a] text-white" : "bg-neutral-100 text-neutral-400"}`}>
                2. Confirmed
              </div>
              <div className={`py-1 rounded ${["preparing", "ready", "on_the_way", "delivered"].includes(order.status) ? "bg-[#14307a] text-white" : "bg-neutral-100 text-neutral-400"}`}>
                3. {order.type === "room_items" ? "Packing" : "Cooking"}
              </div>
              <div className={`py-1 rounded ${["on_the_way", "delivered"].includes(order.status) ? "bg-[#2fa36b] text-white" : "bg-neutral-100 text-neutral-400"}`}>
                4. Delivery
              </div>
            </div>
          </div>
        )}

        {/* ETA Notice */}
        {order.etaMinutes && !isDelivered && !isCancelled && (
          <div className="text-[11px] text-[#14307a] font-semibold flex items-center gap-1.5">
            <Clock size={12} />
            <span>Estimated delivery in ~{order.etaMinutes} minutes</span>
          </div>
        )}

        {/* Items Summary */}
        <div className="border-t border-neutral-100 pt-2 space-y-1 text-xs">
          {order.items.map((it, idx) => (
            <div key={idx} className="flex justify-between items-center text-neutral-800">
              <span>{it.quantity} × {it.name}</span>
              <span className="font-semibold">{it.totalPaise ? formatPaiseToINR(it.totalPaise) : "Free"}</span>
            </div>
          ))}
          <div className="flex justify-between items-center font-bold text-[#14307a] pt-1.5 border-t border-neutral-100">
            <span>{t.totalPayable}</span>
            <span>{formatPaiseToINR(order.totalPaise)}</span>
          </div>
        </div>

        {/* Mark Received & Rating Button */}
        {isDelivered && (
          <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2">
            <span className="text-xs text-[#2fa36b] font-semibold flex items-center gap-1">
              <CheckCircle2 size={14} /> Delivered
            </span>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setRatingModalOrder(order)}
              className="px-4 py-1.5 text-xs font-bold flex items-center gap-1.5"
            >
              <Star size={13} className="fill-amber-300 text-amber-300" />
              <span>{order.guestRating ? `Rated ${order.guestRating}★` : t.markReceivedBtn}</span>
            </Button>
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="min-h-screen bg-[#f3ece0] text-[#1b2a22] pb-32">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#e1d8c6] px-4 py-3 shadow-xs">
        <div className="max-w-xl mx-auto flex justify-between items-center gap-2">
          <div>
            <h1 className="text-base font-extrabold text-[#14307a]">{t.brand}</h1>
            <p className="text-[11px] text-[#6b7468] uppercase tracking-wider">{t.subtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Switch */}
            <div className="inline-flex rounded-full border border-[#e1d8c6] bg-[#f3ece0] p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                  lang === "en" ? "bg-[#14307a] text-white" : "text-[#14307a]"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang("hi")}
                className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                  lang === "hi" ? "bg-[#14307a] text-white" : "text-[#14307a]"
                }`}
              >
                हिन्दी
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <div className="max-w-xl mx-auto p-4 space-y-4">
        {verifiedStay && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-center justify-between text-xs text-amber-900 shadow-xs">
            <div>
              <span className="font-bold block">Check-out {verifiedStay.checkOutDate} at {verifiedStay.checkOutTime || "09:30 AM"}</span>
              <span className="text-[11px] text-amber-700">Room {verifiedStay.roomNumber}</span>
            </div>
            {verifiedStay.extensionToken && (
              <a
                href={`/request-extension/${verifiedStay.extensionToken}`}
                className="bg-white border border-amber-300 text-amber-900 font-bold px-2.5 py-1.5 rounded-lg hover:bg-amber-100 transition-colors"
              >
                Request Extension
              </a>
            )}
          </div>
        )}
        {/* Navigation Tabs: Food & Drinks | Room Items | My Orders */}
        <div className="grid grid-cols-3 gap-1.5 bg-white p-1 rounded-2xl border border-[#e1d8c6] shadow-xs">
          <button
            type="button"
            data-testid="tab-food"
            onClick={() => setActiveTab("food")}
            className={`py-2 px-1 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === "food" ? "bg-[#14307a] text-white shadow-xs" : "text-[#14307a] hover:bg-neutral-50"
            }`}
          >
            <UtensilsCrossed size={14} />
            <span className="truncate">{t.foodTab}</span>
          </button>

          <button
            type="button"
            data-testid="tab-room-items"
            onClick={() => setActiveTab("room_items")}
            className={`py-2 px-1 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === "room_items" ? "bg-[#14307a] text-white shadow-xs" : "text-[#14307a] hover:bg-neutral-50"
            }`}
          >
            <Package size={14} />
            <span className="truncate">{t.roomItemsTab}</span>
          </button>

          <button
            type="button"
            data-testid="tab-my-orders"
            onClick={() => setActiveTab("orders")}
            className={`py-2 px-1 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors relative ${
              activeTab === "orders" ? "bg-[#14307a] text-white shadow-xs" : "text-[#14307a] hover:bg-neutral-50"
            }`}
          >
            <ClipboardList size={14} />
            <span className="truncate">{t.myOrdersTab}</span>
            {myOrders.length > 0 && (
              <span className="bg-red-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                {myOrders.length}
              </span>
            )}
          </button>
        </div>

        {/* Global Search Bar on browsing tabs */}
        {activeTab !== "orders" && (
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-3 text-neutral-400" />
            <input
              type="text"
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-[#e1d8c6] rounded-2xl pl-10 pr-4 py-2 text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[#14307a]/20"
            />
          </div>
        )}

        {/* TAB 1: FOOD & DRINKS */}
        {activeTab === "food" && (
          <div className="space-y-4">
            {/* Category Filter Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  activeCategory === "all"
                    ? "bg-[#14307a] text-white shadow-xs"
                    : "bg-white border border-[#e1d8c6] text-[#6b7468]"
                }`}
              >
                {t.allItems} ({menuItems.length})
              </button>
              {categories.map(c => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => setActiveCategory(c.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    activeCategory === c.id
                      ? "bg-[#14307a] text-white shadow-xs"
                    : "bg-white border border-[#e1d8c6] text-[#6b7468]"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {/* Menu Items List */}
            <div className="space-y-2.5">
              {filteredMenuItems.map(item => {
                const inCart = cart[item.id]?.quantity || 0;
                return (
                  <div
                    key={item.id}
                    data-testid={`menu-item-${item.id}`}
                    className="bg-white p-3.5 rounded-2xl border border-[#e1d8c6] flex justify-between items-center gap-3 shadow-xs"
                  >
                    <div className="space-y-0.5 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            item.isVeg ? "bg-[#2fa36b]" : "bg-[#d4343a]"
                          }`}
                          title={item.isVeg ? "Veg" : "Non-Veg"}
                        />
                        <b className="text-sm font-bold text-[#1b2a22]">{item.name}</b>
                      </div>
                      {item.note && <p className="text-[11px] text-neutral-500 line-clamp-1">{item.note}</p>}
                      <div className="text-xs font-bold text-[#14307a]">
                        {formatPaiseToINR(item.pricePaise)}
                      </div>
                    </div>

                    {inCart === 0 ? (
                      <Button
                        variant="primary"
                        size="sm"
                        data-testid={`add-food-${item.id}`}
                        onClick={() => addFoodItem(item)}
                        className="px-4 font-bold"
                      >
                        {t.addBtn}
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2 bg-[#f3ece0] px-2 py-1 rounded-xl border border-[#e1d8c6]">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, -1)}
                          className="p-1 text-[#14307a] hover:bg-white rounded-md cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="font-bold text-xs min-w-[16px] text-center">{inCart}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, 1)}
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
        )}

        {/* TAB 2: ROOM ITEMS */}
        {activeTab === "room_items" && (
          <div className="space-y-3">
            <div className="text-xs text-neutral-600 bg-white p-3 rounded-2xl border border-[#e1d8c6]">
              Request towels, toiletries, drinking water, or room appliances directly to your door.
            </div>

            <div className="space-y-2.5">
              {filteredRoomItems.map(item => {
                const inCart = cart[item.id]?.quantity || 0;
                const maxLimit = item.limitPerRequest || 5;
                return (
                  <div
                    key={item.id}
                    data-testid={`room-item-${item.id}`}
                    className="bg-white p-3.5 rounded-2xl border border-[#e1d8c6] flex justify-between items-center gap-3 shadow-xs"
                  >
                    <div className="space-y-0.5 flex-1">
                      <b className="text-sm font-bold text-[#1b2a22] block">{item.name}</b>
                      <div className="flex items-center gap-2">
                        {item.isFree ? (
                          <span className="text-[11px] font-bold text-[#2fa36b] bg-emerald-50 px-2 py-0.5 rounded-full">
                            {t.freeBadge}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-[#14307a]">
                            {formatPaiseToINR(item.pricePaise)}
                          </span>
                        )}
                        <span className="text-[11px] text-neutral-400">
                          {t.maxLimit}: {maxLimit}
                        </span>
                      </div>
                    </div>

                    {inCart === 0 ? (
                      <Button
                        variant="primary"
                        size="sm"
                        data-testid={`add-room-item-${item.id}`}
                        onClick={() => addRoomItem(item)}
                        className="px-4 font-bold"
                      >
                        {t.addBtn}
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2 bg-[#f3ece0] px-2 py-1 rounded-xl border border-[#e1d8c6]">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, -1)}
                          className="p-1 text-[#14307a] hover:bg-white rounded-md cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="font-bold text-xs min-w-[16px] text-center">{inCart}</span>
                        <button
                          type="button"
                          disabled={inCart >= maxLimit}
                          onClick={() => updateCartQty(item.id, 1)}
                          className={`p-1 rounded-md cursor-pointer ${
                            inCart >= maxLimit ? "text-neutral-300" : "text-[#14307a] hover:bg-white"
                          }`}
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
        )}

        {/* TAB 3: MY ORDERS */}
        {activeTab === "orders" && (
          <div className="space-y-3">
            {myOrders.length === 0 ? (
              <Card className="bg-white border-[#e1d8c6] p-8 text-center text-xs text-neutral-500 space-y-2">
                <ClipboardList size={28} className="mx-auto text-neutral-300" />
                <p>{t.noOrdersYet}</p>
                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => setActiveTab("food")}
                  className="font-bold text-xs mt-2"
                >
                  Browse Menu →
                </Button>
              </Card>
            ) : (
              myOrders.map(renderOrderTracker)
            )}
          </div>
        )}

        {/* Reception Help Line */}
        <div className="text-center text-xs text-[#6b7468] flex items-center justify-center gap-1.5 pt-4">
          <Phone size={13} className="text-[#14307a]" />
          <span>{t.needHelp}:</span>
          <a href={`tel:${config.receptionPhone.replace(/[^\d+]/g, "")}`} className="font-bold text-[#14307a] underline">
            {config.receptionPhone}
          </a>
        </div>

        {/* DPDP Statutory Privacy Notice [CONFIRM WITH LAWYER] */}
        <div className="text-[11px] text-[#6b7468] bg-[#f8f6f2] p-3 rounded-xl border border-[#e1d8c6] flex items-start gap-2 leading-relaxed">
          <ShieldCheck size={15} className="text-[#2fa36b] shrink-0 mt-0.5" />
          <span>{t.privacyNotice}</span>
        </div>
      </div>

      {/* STICKY CART BAR AT BOTTOM */}
      {totalItemCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/95 backdrop-blur-md border-t border-[#e1d8c6] z-40 shadow-xl">
          <div className="max-w-xl mx-auto flex justify-between items-center gap-3">
            <div>
              <div className="text-xs text-[#6b7468]">
                {totalItemCount} {t.itemsInTray}
              </div>
              <div className="text-base font-black text-[#14307a]">
                {formatPaiseToINR(cartGrandTotalPaise)}
              </div>
            </div>

            <Button
              variant="primary"
              data-testid="view-tray-btn"
              onClick={() => {
                setOrderError("");
                setTrayModalOpen(true);
              }}
              className="flex items-center gap-2 px-5 py-2.5 font-bold shadow-lg"
            >
              <ShoppingBag size={16} />
              <span>{t.viewTray}</span>
            </Button>
          </div>
        </div>
      )}

      {/* MODAL 1: ORDER TRAY REVIEW */}
      <Dialog
        isOpen={trayModalOpen}
        onClose={() => setTrayModalOpen(false)}
        title={t.trayTitle}
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="divide-y divide-[#e1d8c6] max-h-[35vh] overflow-y-auto pr-1">
            {cartList.map(it => (
              <div key={it.id} className="py-2.5 flex justify-between items-center">
                <div>
                  <b className="text-xs block text-neutral-900">{it.name}</b>
                  <span className="text-[11px] text-neutral-500">
                    {it.quantity} × {it.pricePaise ? formatPaiseToINR(it.pricePaise) : "Free"}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-xs text-[#14307a]">
                    {formatPaiseToINR((it.pricePaise || 0) * it.quantity)}
                  </span>
                  <div className="flex items-center gap-1 bg-[#f3ece0] rounded-lg p-0.5">
                    <button type="button" onClick={() => updateCartQty(it.id, -1)} className="p-1">
                      <Minus size={12} />
                    </button>
                    <span className="text-xs font-bold px-1">{it.quantity}</span>
                    <button
                      type="button"
                      disabled={it.maxLimit ? it.quantity >= it.maxLimit : false}
                      onClick={() => updateCartQty(it.id, 1)}
                      className="p-1"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <textarea
            rows={2}
            placeholder={t.notesPlaceholder}
            value={orderNotes}
            onChange={e => setOrderNotes(e.target.value)}
            className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs focus:bg-white focus:outline-hidden"
          />

          <div className="bg-[#f3ece0] p-3 rounded-xl space-y-1 text-xs">
            <div className="flex justify-between text-[#6b7468]">
              <span>{t.subtotal}:</span>
              <span>{formatPaiseToINR(cartSubtotalPaise)}</span>
            </div>
            <div className="flex justify-between text-[#6b7468]">
              <span>{t.gstLabel}:</span>
              <span>{formatPaiseToINR(cartGstPaise)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm text-[#14307a] pt-1 border-t border-black/10">
              <span>{t.totalPayable}:</span>
              <span>{formatPaiseToINR(cartGrandTotalPaise)}</span>
            </div>
          </div>

          <Button
            variant="primary"
            data-testid="place-order-btn"
            onClick={() => {
              setOrderError("");
              setCheckoutModalOpen(true);
            }}
            className="w-full py-3 text-sm font-bold shadow-lg"
          >
            {t.placeOrder} →
          </Button>
        </div>
      </Dialog>

      {/* MODAL 2: CHECKOUT VERIFICATION POPUP (ROOM NUMBER + NAME + PAYMENT) */}
      <Dialog
        isOpen={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        title={t.checkoutTitle}
        maxWidth="md"
      >
        <form onSubmit={handleConfirmOrder} className="space-y-4">
          <p className="text-xs text-neutral-600 leading-relaxed">
            {t.checkoutSubtitle}
          </p>

          {orderError && (
            <div className="bg-red-50 border border-red-300 text-red-900 p-3 rounded-xl text-xs font-semibold">
              {orderError}
            </div>
          )}

          {priceChangePrompt && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 p-3 rounded-xl space-y-2 text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle size={14} className="text-amber-700" />
                <span>Price Updated</span>
              </div>
              <p>{priceChangePrompt.message}</p>
              <div className="bg-white/80 rounded-lg p-2 space-y-1 border border-amber-200">
                <div className="flex justify-between">
                  <span>Updated Subtotal:</span>
                  <span className="font-semibold">{formatPaiseToINR(priceChangePrompt.newSubtotalPaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Taxes / GST:</span>
                  <span className="font-semibold">{formatPaiseToINR(priceChangePrompt.newTaxPaise)}</span>
                </div>
                <div className="flex justify-between font-bold text-[#14307a] pt-1 border-t border-amber-100">
                  <span>New Total Payable:</span>
                  <span>{formatPaiseToINR(priceChangePrompt.newTotalPaise)}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={orderSubmitting}
                  onClick={() => submitGuestOrder(true)}
                  className="flex-1 font-bold"
                >
                  Confirm New Total & Send
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setPriceChangePrompt(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* Honeypot field */}
          <div aria-hidden="true" className="hidden">
            <label htmlFor="companyFax">Fax</label>
            <input
              id="companyFax"
              name="companyFax"
              type="text"
              tabIndex={-1}
              value={companyFax}
              onChange={e => setCompanyFax(e.target.value)}
            />
          </div>

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">{t.roomLabel}</label>
            <input
              type="text"
              data-testid="guest-room-input"
              placeholder={t.roomPlaceholder}
              value={roomNumberInput}
              onChange={e => setRoomNumberInput(e.target.value)}
              required
              className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-4 py-2 text-sm font-bold text-[#1b2a22] focus:bg-white focus:outline-hidden"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">{t.nameLabel}</label>
            <input
              type="text"
              data-testid="guest-name-input"
              placeholder={t.namePlaceholder}
              value={guestNameInput}
              onChange={e => setGuestNameInput(e.target.value)}
              required
              className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-4 py-2 text-sm font-semibold text-[#1b2a22] focus:bg-white focus:outline-hidden"
            />
          </div>

          {config.requireMobileLast4 && (
            <div>
              <label className="text-xs font-bold text-[#14307a] block mb-1">{t.mobileLast4Label}</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                data-testid="guest-mobile-last4-input"
                placeholder={t.mobileLast4Placeholder}
                value={mobileLast4Input}
                onChange={e => setMobileLast4Input(e.target.value.replace(/\D/g, "").slice(0, 4))}
                required
                className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-4 py-2 text-sm font-bold tracking-widest text-[#1b2a22] focus:bg-white focus:outline-hidden"
              />
            </div>
          )}

          {/* Payment method selector for Food orders */}
          {cartType === "food" && (
            <div>
              <b className="text-xs text-[#14307a] block mb-2">{t.paymentMethodLabel}:</b>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="pay-room-bill-btn"
                  onClick={() => setPaymentChoice("room_bill")}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                    paymentChoice === "room_bill"
                      ? "border-[#14307a] bg-[#14307a]/5 ring-2 ring-[#14307a]"
                      : "border-[#e1d8c6] bg-white opacity-80"
                  }`}
                >
                  <b className="text-xs block text-[#14307a]">{t.addToRoomBill}</b>
                  <span className="text-[10px] text-[#6b7468]">{t.addToRoomBillDesc}</span>
                </button>

                {config.onlinePaymentsEnabled && (
                  <button
                    type="button"
                    data-testid="pay-now-btn"
                    onClick={() => setPaymentChoice("pay_now")}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      paymentChoice === "pay_now"
                        ? "border-[#2fa36b] bg-[#2fa36b]/5 ring-2 ring-[#2fa36b]"
                        : "border-[#e1d8c6] bg-white opacity-80"
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <CreditCard size={14} className="text-[#2fa36b]" />
                      <b className="text-xs block text-[#2fa36b]">{t.payNow}</b>
                    </div>
                    <span className="text-[10px] text-[#6b7468]">{t.payNowDesc}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {turnstileRequired && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
              <p className="text-xs text-amber-900 font-semibold">Security check required. Please enter token:</p>
              <input
                type="text"
                data-testid="guest-turnstile-input"
                placeholder="Verification token"
                value={turnstileToken}
                onChange={e => setTurnstileToken(e.target.value)}
                className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-xs"
              />
            </div>
          )}

          <Button
            variant="primary"
            type="submit"
            data-testid="submit-order-btn"
            disabled={orderSubmitting}
            className="w-full py-3 text-sm font-bold shadow-lg"
          >
            {orderSubmitting ? t.sendingOrder : t.confirmAndPlaceOrder}
          </Button>
        </form>
      </Dialog>

      {/* MODAL 3: GUEST RATING MODAL */}
      <Dialog
        isOpen={Boolean(ratingModalOrder)}
        onClose={() => setRatingModalOrder(null)}
        title={t.rateTitle}
        maxWidth="sm"
      >
        <form onSubmit={handleRatingSubmit} className="space-y-4">
          <div className="flex justify-center items-center gap-2 py-2">
            {[1, 2, 3, 4, 5].map(star => (
              <button
                key={star}
                type="button"
                onClick={() => setRatingValue(star)}
                className="p-1 cursor-pointer transition-transform hover:scale-110"
              >
                <Star
                  size={32}
                  className={`${
                    star <= ratingValue ? "fill-amber-400 text-amber-400" : "text-neutral-300"
                  }`}
                />
              </button>
            ))}
          </div>

          <textarea
            rows={3}
            placeholder={t.ratePlaceholder}
            value={ratingFeedback}
            onChange={e => setRatingFeedback(e.target.value)}
            className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs focus:bg-white focus:outline-hidden"
          />

          <Button
            variant="primary"
            type="submit"
            disabled={ratingSubmitting}
            className="w-full py-2.5 text-xs font-bold shadow-md"
          >
            {ratingSubmitting ? "Submitting..." : t.submitRating}
          </Button>
        </form>
      </Dialog>
    </div>
  );
};
