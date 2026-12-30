import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  MenuItemDTO,
  MenuCategoryDTO,
  GuestPortalConfigDTO,
  GuestOrderDTO,
  GuestPaymentChoice,
  GuestSessionDTO,
  formatPaiseToINR,
  resolveMenuItemPhotoUrl,
  resolveRoomItemPhotoUrl
} from "@coastal-view/shared";
import {
  getOrCreateDeviceId,
  saveFallbackSessionToken,
  loadFallbackSessionToken
} from "../utils/guestSessionStore";
import {
  CoastalSunPalmSvg,
  CoastalWaveDividerSvg,
  CoastalShellIcon,
  DishIllustrationPlaceholder
} from "../components/guest/CoastalIllustrations";
import { GUEST_COPY, GuestLang } from "../components/guest/guestPortalCopy";
import { OrderTrackerCard } from "../components/guest/OrderTrackerCard";
import {
  Search,
  X,
  ShoppingBag,
  UtensilsCrossed,
  Package,
  ClipboardList,
  Plus,
  Minus,
  Trash2,
  Phone,
  Clock,
  Flame,
  Sparkles,
  Award,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  CreditCard,
  Star,
  Globe
} from "lucide-react";

export interface CartItem {
  cartKey: string;
  id: string;
  name: string;
  nameHi?: string;
  pricePaise: number;
  taxPercent: number;
  prepTimeMinutes: number;
  type: "food" | "room_item";
  isFree?: boolean;
  maxLimit?: number;
  variantId?: string;
  variantName?: string;
  optionId?: string;
  optionName?: string;
  modifierNames?: string[];
  itemNote?: string;
  quantity: number;
}

interface MenuNotice {
  id: string;
  title: string;
  body: string;
  enabled: boolean;
}

interface RoomItemEntry {
  id: string;
  name: string;
  photoUrl?: string | null;
  limitPerRequest: number;
  isFree: boolean;
  pricePaise: number;
  isActive: boolean;
}

const CART_STORAGE_KEY = "guest_portal_cart_v3";
const TRACKED_IDS_KEY = "guest_portal_tracked_orders";
const LANG_STORAGE_KEY = "guest_portal_lang";

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = (hhmm || "07:00").split(":");
  const h = Number(hStr);
  const m = Number(mStr || 0);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function isKitchenOpenNow(startHHMM?: string, endHHMM?: string): boolean {
  if (!startHHMM || !endHHMM) return true;
  const now = new Date();
  const istMinutes = ((now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440 + 1440) % 1440;
  const [sh, sm] = startHHMM.split(":").map(Number);
  const [eh, em] = endHHMM.split(":").map(Number);
  const startMin = sh * 60 + (sm || 0);
  const endMin = eh * 60 + (em || 0);
  if (startMin <= endMin) {
    return istMinutes >= startMin && istMinutes <= endMin;
  }
  return istMinutes >= startMin || istMinutes <= endMin;
}

const DIET_META: Record<"V" | "E" | "N", { sr: string; border: string; text: string; bg: string }> = {
  V: { sr: "Vegetarian", border: "border-[#15803D]", text: "text-[#15803D]", bg: "bg-[#ECFDF5]" },
  E: { sr: "Egg", border: "border-[#B45309]", text: "text-[#B45309]", bg: "bg-[#FFFBEB]" },
  N: { sr: "Non-vegetarian", border: "border-[#B91C1C]", text: "text-[#B91C1C]", bg: "bg-[#FEF2F2]" }
};

export const GuestPortalPage: React.FC = () => {
  const [lang, setLang] = useState<GuestLang>(() => {
    try {
      return localStorage.getItem(LANG_STORAGE_KEY) === "hi" ? "hi" : "en";
    } catch {
      return "en";
    }
  });
  const copy = GUEST_COPY[lang];

  const [activeTab, setActiveTab] = useState<"food" | "room_items" | "orders">("food");
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [loadingMenu, setLoadingMenu] = useState<boolean>(true);
  const [menuLoadError, setMenuLoadError] = useState<boolean>(false);

  const [config, setConfig] = useState<GuestPortalConfigDTO>({
    requireMobileLast4: false,
    receptionPhone: "+91 78120 27551",
    turnstileSiteKey: null,
    highValueThresholdPaise: 300000,
    maxItemsPerOrder: 20,
    maxOrderValuePaise: 1500000,
    portalEnabled: true,
    onlinePaymentsEnabled: false,
    orderingHours: { start: "07:00", end: "23:00" },
    hotelName: "Hotel Coastal View",
    tagline: "In-room dining and guest services",
    gstPricingMode: "exclusive"
  });

  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [notices, setNotices] = useState<MenuNotice[]>([]);
  const [roomItems, setRoomItems] = useState<RoomItemEntry[]>([]);
  const [brokenFoodImgs, setBrokenFoodImgs] = useState<Record<string, boolean>>({});
  const [brokenRoomImgs, setBrokenRoomImgs] = useState<Record<string, boolean>>({});

  // Search, Category Sync, and Diet Filters
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [dietFilter, setDietFilter] = useState<"ALL" | "V" | "E" | "N">("ALL");
  const [under100Only, setUnder100Only] = useState<boolean>(false);
  const [quickPrepOnly, setQuickPrepOnly] = useState<boolean>(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string>("");
  const categoryRefs = useRef<Record<string, HTMLElement | null>>({});

  // Cart (persisted locally without PII)
  const [cart, setCart] = useState<Record<string, CartItem>>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [orderNotes, setOrderNotes] = useState<string>("");
  const [cartDrawerOpen, setCartDrawerOpen] = useState<boolean>(false);

  // Variant / Option / Modifier Bottom Sheet
  const [customizingItem, setCustomizingItem] = useState<MenuItemDTO | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>("");
  const [selectedOptionId, setSelectedOptionId] = useState<string>("");
  const [selectedModifierIds, setSelectedModifierIds] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState<string>("");
  const [customQty, setCustomQty] = useState<number>(1);

  // Guest Session & Place Order Popup
  const [sessionInfo, setSessionInfo] = useState<GuestSessionDTO | null>(null);
  const [switchingRoom, setSwitchingRoom] = useState<boolean>(false);
  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [roomInput, setRoomInput] = useState<string>("");
  const [nameInput, setNameInput] = useState<string>("");
  const [mobileLast4Input, setMobileLast4Input] = useState<string>("");
  const [paymentChoice, setPaymentChoice] = useState<GuestPaymentChoice>("room_bill");
  const [companyFax, setCompanyFax] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<{ room?: string; name?: string; mobileLast4?: string }>({});
  const [popupPhase, setPopupPhase] = useState<"idle" | "checking" | "confirmed" | "mismatch" | "error">("idle");
  const [popupMessage, setPopupMessage] = useState<string>("");
  const [lastPlacedOrderNum, setLastPlacedOrderNum] = useState<string>("");

  // Orders & Rating
  const [myOrders, setMyOrders] = useState<GuestOrderDTO[]>([]);
  const [ratingModalOrder, setRatingModalOrder] = useState<GuestOrderDTO | null>(null);
  const [ratingValue, setRatingValue] = useState<number>(5);
  const [ratingFeedback, setRatingFeedback] = useState<string>("");
  const [ratingSubmitting, setRatingSubmitting] = useState<boolean>(false);
  const [privacyOpen, setPrivacyOpen] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {}
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {}
  }, [cart]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const guestFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const fallback = await loadFallbackSessionToken();
    const headers = new Headers(init.headers || {});
    if (fallback && !headers.has("X-Guest-Session")) {
      headers.set("X-Guest-Session", fallback);
    }
    return fetch(url, { ...init, credentials: "include", headers });
  }, []);

  const loadPortalData = useCallback(async () => {
    setLoadingMenu(true);
    setMenuLoadError(false);
    try {
      const [cfgRes, menuRes, roomRes] = await Promise.all([
        fetch("/api/v1/guest/config"),
        fetch("/api/v1/guest/menu"),
        fetch("/api/v1/guest/room-items")
      ]);
      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        if (cfgData.config) setConfig(prev => ({ ...prev, ...cfgData.config }));
      }
      if (menuRes.ok) {
        const menuData = await menuRes.json();
        const cats: MenuCategoryDTO[] = (menuData.categories || []).sort(
          (a: MenuCategoryDTO, b: MenuCategoryDTO) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
        );
        setCategories(cats);
        setMenuItems(menuData.items || []);
        setNotices(menuData.notices || []);
        if (cats.length > 0) setActiveCategoryId(prev => prev || cats[0].id);
      } else {
        setMenuLoadError(true);
      }
      if (roomRes.ok) {
        const rData = await roomRes.json();
        setRoomItems(rData.items || []);
      }
    } catch {
      setMenuLoadError(true);
    } finally {
      setLoadingMenu(false);
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const res = await guestFetch("/api/v1/guest/session");
      if (res.ok) {
        const data = await res.json();
        if (data.session) {
          setSessionInfo(data.session);
          if (data.session.verificationStatus === "verified") {
            setRoomInput(data.session.roomNumberEntered);
            setNameInput(data.session.enteredName);
          }
        }
      }
    } catch {}
  }, [guestFetch]);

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
    loadPortalData();
    loadSession();
    loadOrders();
    const timer = setInterval(loadOrders, 4000);
    return () => clearInterval(timer);
  }, [loadPortalData, loadSession, loadOrders]);

  const kitchenOpen = useMemo(() => {
    if (config.portalEnabled === false) return false;
    return isKitchenOpenNow(config.orderingHours?.start, config.orderingHours?.end);
  }, [config]);

  const orderingBlocked = config.portalEnabled === false || !kitchenOpen;

  // Filter menu items
  const filteredMenuItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter(item => {
      if (dietFilter !== "ALL") {
        const d = (item.diet || (item.isVeg ? "V" : "N")).toUpperCase();
        if (d !== dietFilter) return false;
      }
      if (under100Only && item.pricePaise > 10000) return false;
      if (quickPrepOnly && (item.prepTimeMinutes ?? 15) > 15) return false;
      if (q) {
        const hay = `${item.name} ${item.nameHi || ""} ${item.description || ""} ${item.note || ""} ${item.categoryName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, dietFilter, under100Only, quickPrepOnly, searchQuery]);

  const groupedCategories = useMemo(() => {
    const groups: { category: MenuCategoryDTO; items: MenuItemDTO[] }[] = [];
    for (const cat of categories) {
      const catItems = filteredMenuItems
        .filter(i => i.categoryId === cat.id)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      if (catItems.length > 0) {
        groups.push({ category: cat, items: catItems });
      }
    }
    const uncategorized = filteredMenuItems.filter(
      i => !categories.some(c => c.id === i.categoryId)
    );
    if (uncategorized.length > 0) {
      groups.push({
        category: { id: "other", name: "Chef Specials", sortOrder: 999, isActive: true } as MenuCategoryDTO,
        items: uncategorized
      });
    }
    return groups;
  }, [categories, filteredMenuItems]);

  // Sticky category bar scroll spy
  useEffect(() => {
    if (activeTab !== "food" || groupedCategories.length === 0) return;
    const onScroll = () => {
      const offset = 190;
      let current = groupedCategories[0].category.id;
      for (const grp of groupedCategories) {
        const el = categoryRefs.current[grp.category.id];
        if (el) {
          const top = el.getBoundingClientRect().top;
          if (top <= offset) {
            current = grp.category.id;
          }
        }
      }
      setActiveCategoryId(current);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [activeTab, groupedCategories]);

  const scrollToCategory = (catId: string) => {
    setActiveCategoryId(catId);
    const el = categoryRefs.current[catId];
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 148;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    }
  };

  // Cart helpers
  const itemQtyInCart = useCallback(
    (itemId: string) =>
      Object.values(cart)
        .filter(c => c.id === itemId)
        .reduce((s, c) => s + c.quantity, 0),
    [cart]
  );

  const openCustomizeSheet = (item: MenuItemDTO) => {
    if (item.isSoldOut || orderingBlocked) return;
    setCustomizingItem(item);
    setSelectedVariantId(item.variants?.[0]?.id || "");
    setSelectedOptionId(item.options?.[0]?.id || "");
    setSelectedModifierIds([]);
    setCustomNote("");
    setCustomQty(1);
  };

  const addSimpleFoodItem = (item: MenuItemDTO) => {
    if (item.isSoldOut || orderingBlocked) return;
    const hasChoices =
      (item.variants && item.variants.length > 0) ||
      (item.options && item.options.length > 0) ||
      (item.modifiers && item.modifiers.length > 0);
    if (hasChoices) {
      openCustomizeSheet(item);
      return;
    }
    const cartKey = item.id;
    setCart(prev => ({
      ...prev,
      [cartKey]: {
        cartKey,
        id: item.id,
        name: item.name,
        nameHi: item.nameHi,
        pricePaise: item.pricePaise,
        taxPercent: item.taxPercent || 5,
        prepTimeMinutes: item.prepTimeMinutes || 15,
        type: "food",
        quantity: (prev[cartKey]?.quantity || 0) + 1
      }
    }));
  };

  const confirmCustomItemToCart = () => {
    if (!customizingItem) return;
    const variant = customizingItem.variants?.find(v => v.id === selectedVariantId);
    const option = customizingItem.options?.find(o => o.id === selectedOptionId);
    const mods = (customizingItem.modifiers || []).filter(m => selectedModifierIds.includes(m.id));
    const unitPrice =
      (variant ? variant.pricePaise : customizingItem.pricePaise) +
      (option ? option.extraPricePaise : 0) +
      mods.reduce((s, m) => s + (m.pricePaise || 0), 0);

    const displayParts = [
      variant?.name,
      option?.name,
      ...mods.map(m => m.name)
    ].filter(Boolean);
    const displayName =
      displayParts.length > 0
        ? `${customizingItem.name} (${displayParts.join(", ")})`
        : customizingItem.name;

    const cartKey = `${customizingItem.id}__${variant?.id || ""}__${option?.id || ""}__${selectedModifierIds.join(",")}__${customNote.trim()}`;
    setCart(prev => ({
      ...prev,
      [cartKey]: {
        cartKey,
        id: customizingItem.id,
        name: displayName,
        nameHi: customizingItem.nameHi,
        pricePaise: unitPrice,
        taxPercent: customizingItem.taxPercent || 5,
        prepTimeMinutes: customizingItem.prepTimeMinutes || 15,
        type: "food",
        variantId: variant?.id,
        variantName: variant?.name,
        optionId: option?.id,
        optionName: option?.name,
        modifierNames: mods.map(m => m.name),
        itemNote: customNote.trim() || undefined,
        quantity: (prev[cartKey]?.quantity || 0) + customQty
      }
    }));
    setCustomizingItem(null);
  };

  const addRoomItemToCart = (item: RoomItemEntry) => {
    if (config.portalEnabled === false) return;
    const maxLimit = item.limitPerRequest || 5;
    const cartKey = `room_${item.id}`;
    setCart(prev => {
      const curQty = prev[cartKey]?.quantity || 0;
      if (curQty >= maxLimit) return prev;
      return {
        ...prev,
        [cartKey]: {
          cartKey,
          id: item.id,
          name: item.name,
          pricePaise: item.isFree ? 0 : item.pricePaise || 0,
          taxPercent: item.isFree ? 0 : 18,
          prepTimeMinutes: 10,
          type: "room_item",
          isFree: item.isFree,
          maxLimit,
          quantity: curQty + 1
        }
      };
    });
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart(prev => {
      const cur = prev[cartKey];
      if (!cur) return prev;
      const next = cur.quantity + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[cartKey];
        return copy;
      }
      if (cur.maxLimit && next > cur.maxLimit) return prev;
      return { ...prev, [cartKey]: { ...cur, quantity: next } };
    });
  };

  const updateSimpleFoodQty = (itemId: string, delta: number) => {
    const key = Object.keys(cart).find(k => cart[k].id === itemId);
    if (key) updateCartQty(key, delta);
  };

  const cartList = useMemo(() => Object.values(cart), [cart]);
  const totalItemCount = useMemo(() => cartList.reduce((s, i) => s + i.quantity, 0), [cartList]);
  const cartSubtotalPaise = useMemo(
    () => cartList.reduce((s, i) => s + i.pricePaise * i.quantity, 0),
    [cartList]
  );
  const cartTaxPaise = useMemo(() => {
    if (config.gstPricingMode === "inclusive") return 0;
    return cartList.reduce(
      (s, i) => s + Math.round((i.pricePaise * i.quantity * (i.taxPercent || 0)) / 100),
      0
    );
  }, [cartList, config.gstPricingMode]);
  const cartGrandTotalPaise = cartSubtotalPaise + cartTaxPaise;
  const estEtaMinutes = useMemo(() => {
    if (cartList.length === 0) return 15;
    return Math.max(...cartList.map(i => i.prepTimeMinutes || 15));
  }, [cartList]);
  const cartType = useMemo<"food" | "room_items">(
    () => (cartList.some(i => i.type === "food") ? "food" : "room_items"),
    [cartList]
  );

  const activeOrdersCount = useMemo(
    () =>
      myOrders.filter(o => !["delivered", "cancelled", "rejected"].includes((o.status || "").toLowerCase())).length,
    [myOrders]
  );

  const openPlaceOrderPopup = () => {
    if (cartList.length === 0) return;
    setFieldErrors({});
    setPopupPhase("idle");
    setPopupMessage("");
    setSwitchingRoom(false);
    setCheckoutOpen(true);
  };

  const submitGuestOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartList.length === 0) return;

    const useExistingVerified =
      sessionInfo?.verificationStatus === "verified" && !switchingRoom;

    const effectiveRoom = useExistingVerified ? sessionInfo.roomNumberEntered : roomInput.trim();
    const effectiveName = useExistingVerified ? sessionInfo.enteredName : nameInput.trim();

    const errs: { room?: string; name?: string; mobileLast4?: string } = {};
    if (!effectiveRoom) errs.room = copy.roomError;
    if (!effectiveName) errs.name = copy.nameError;
    if (!useExistingVerified && config.requireMobileLast4 && !/^\d{4}$/.test(mobileLast4Input.trim())) {
      errs.mobileLast4 = copy.mobileLast4Error;
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setPopupPhase("checking");
    setPopupMessage("");

    try {
      const deviceId = await getOrCreateDeviceId();
      const combinedNotes = [
        orderNotes.trim(),
        ...cartList.filter(i => i.itemNote).map(i => `${i.name}: ${i.itemNote}`)
      ]
        .filter(Boolean)
        .join(" | ");

      const payload: any = {
        type: cartType,
        paymentChoice: cartType === "food" ? paymentChoice : "room_bill",
        notes: combinedNotes || undefined,
        companyFax,
        deviceId,
        items: cartList.map(it => ({
          menuItemId: it.id,
          roomItemId: it.id,
          variantId: it.variantId,
          variantName: it.variantName,
          name: it.name,
          quantity: it.quantity,
          cartPricePaise: it.pricePaise
        }))
      };

      if (!useExistingVerified) {
        payload.roomNumber = effectiveRoom;
        payload.guestName = effectiveName;
        if (config.requireMobileLast4) payload.mobileLast4 = mobileLast4Input.trim();
      }

      const res = await guestFetch("/api/v1/guest/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        setPopupPhase("error");
        setPopupMessage(
          res.status === 429 && data.paused
            ? copy.pausedNotice
            : data.message || data.error || copy.neutralMismatch(config.receptionPhone)
        );
        return;
      }

      if (data.sessionFallbackToken) {
        await saveFallbackSessionToken(data.sessionFallbackToken);
      }

      if (data.order?.trackingId || data.order?.id) {
        const tid = data.order.trackingId || data.order.id;
        try {
          const prev = JSON.parse(localStorage.getItem(TRACKED_IDS_KEY) || "[]");
          localStorage.setItem(TRACKED_IDS_KEY, JSON.stringify([tid, ...prev.filter((x: string) => x !== tid)]));
        } catch {}
      }

      setLastPlacedOrderNum(data.order?.orderNumber || "");
      setCart({});
      localStorage.removeItem(CART_STORAGE_KEY);
      setOrderNotes("");

      if (data.verificationStatus === "verified") {
        setPopupPhase("confirmed");
        setPopupMessage(copy.confirmedState);
      } else {
        setPopupPhase("mismatch");
        setPopupMessage(data.verificationMessage || copy.neutralMismatch(config.receptionPhone));
      }

      await Promise.all([loadSession(), loadOrders()]);
    } catch {
      setPopupPhase("error");
      setPopupMessage(copy.offlineBanner);
    }
  };

  const handleReorder = (order: GuestOrderDTO) => {
    const nextCart: Record<string, CartItem> = {};
    for (const oi of order.items) {
      const mi = menuItems.find(m => m.id === oi.menuItemId || m.name === oi.name);
      if (mi && mi.isSoldOut) continue;
      const id = oi.menuItemId || oi.name;
      nextCart[id] = {
        cartKey: id,
        id,
        name: oi.name,
        pricePaise: oi.unitPricePaise,
        taxPercent: mi?.taxPercent || 5,
        prepTimeMinutes: mi?.prepTimeMinutes || 15,
        type: order.type === "room_items" ? "room_item" : "food",
        quantity: oi.quantity
      };
    }
    setCart(nextCart);
    setActiveTab(order.type === "room_items" ? "room_items" : "food");
    setCartDrawerOpen(true);
  };

  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingModalOrder) return;
    setRatingSubmitting(true);
    try {
      const key = ratingModalOrder.trackingId || ratingModalOrder.id;
      await guestFetch(`/api/v1/guest/orders/${key}/received`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: ratingValue, feedback: ratingFeedback.trim() || undefined })
      });
      setRatingModalOrder(null);
      setRatingFeedback("");
      await loadOrders();
    } finally {
      setRatingSubmitting(false);
    }
  };

  const customizingUnitPrice = useMemo(() => {
    if (!customizingItem) return 0;
    const v = customizingItem.variants?.find(x => x.id === selectedVariantId);
    const o = customizingItem.options?.find(x => x.id === selectedOptionId);
    const m = (customizingItem.modifiers || [])
      .filter(x => selectedModifierIds.includes(x.id))
      .reduce((s, x) => s + (x.pricePaise || 0), 0);
    return (v ? v.pricePaise : customizingItem.pricePaise) + (o ? o.extraPricePaise : 0) + m;
  }, [customizingItem, selectedVariantId, selectedOptionId, selectedModifierIds]);

  const statusLine = useMemo(() => {
    if (config.portalEnabled === false) return copy.portalDisabledNotice;
    if (kitchenOpen) {
      return copy.kitchenOpenUntil(formatTime12h(config.orderingHours?.end || "23:00"));
    }
    return copy.kitchenClosedOpensAt(formatTime12h(config.orderingHours?.start || "07:00"));
  }, [config, kitchenOpen, copy]);

  const renderCartBody = (inPanel: boolean) => (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6DCCB]">
        <h2 className="text-lg font-bold text-[#122B4A] flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-[#0E5A68]" aria-hidden="true" />
          <span>{copy.cartTitle}</span>
          {totalItemCount > 0 ? (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#E6F4F6] text-[#0E5A68] tabular-nums">
              {totalItemCount}
            </span>
          ) : null}
        </h2>
        <div className="flex items-center gap-2">
          {cartList.length > 0 ? (
            <button
              type="button"
              onClick={() => setCart({})}
              className="text-xs font-semibold text-[#64748B] hover:text-[#B91C1C] px-2 py-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68]"
            >
              {copy.clearCart}
            </button>
          ) : null}
          {!inPanel ? (
            <button
              type="button"
              onClick={() => setCartDrawerOpen(false)}
              aria-label={copy.closeBtn}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#122B4A] hover:bg-[#FAF6EE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68]"
            >
              <X className="w-5 h-5" />
            </button>
          ) : null}
        </div>
      </div>

      {cartList.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <CoastalShellIcon className="w-10 h-10 mx-auto opacity-80" />
          <p className="font-semibold text-[#122B4A]">{copy.emptyCartTitle}</p>
          <p className="text-xs text-[#4B5E73] max-w-[240px] mx-auto">{copy.emptyCartDesc}</p>
        </div>
      ) : (
        <>
          <ul className="flex-1 overflow-y-auto divide-y divide-[#EFE7D8] py-2 space-y-2 max-h-[340px]">
            {cartList.map(item => (
              <li key={item.cartKey} className="pt-2.5 first:pt-0 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#122B4A] leading-snug break-words">
                    {lang === "hi" && item.nameHi ? item.nameHi : item.name}
                  </p>
                  {item.itemNote ? (
                    <p className="text-xs text-[#0E5A68] mt-0.5 italic">“{item.itemNote}”</p>
                  ) : null}
                  <p className="text-xs text-[#4B5E73] tabular-nums mt-0.5">
                    {item.isFree ? copy.freeBadge : formatPaiseToINR(item.pricePaise * item.quantity)}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <div className="inline-flex items-center rounded-xl border border-[#0E5A68]/30 bg-[#FAF6EE]">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.cartKey, -1)}
                      aria-label={copy.decreaseQtyAria(item.name)}
                      className="min-h-[40px] min-w-[36px] flex items-center justify-center text-[#0E5A68] hover:bg-[#E6F4F6] rounded-l-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 text-sm font-bold text-[#122B4A] tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.cartKey, 1)}
                      aria-label={copy.increaseQtyAria(item.name)}
                      className="min-h-[40px] min-w-[36px] flex items-center justify-center text-[#0E5A68] hover:bg-[#E6F4F6] rounded-r-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.cartKey, -item.quantity)}
                    aria-label={copy.removeItemAria(item.name)}
                    className="min-h-[40px] min-w-[36px] flex items-center justify-center text-[#64748B] hover:text-[#B91C1C] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="pt-3 border-t border-[#E6DCCB] space-y-3">
            <textarea
              value={orderNotes}
              onChange={e => setOrderNotes(e.target.value)}
              rows={2}
              placeholder={copy.kitchenNotesPlaceholder}
              aria-label={copy.kitchenNotesPlaceholder}
              className="w-full rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] px-3 py-2 text-sm text-[#122B4A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#0E5A68]"
            />

            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-[#4B5E73]">
                <span>{copy.subtotal}</span>
                <span className="tabular-nums font-medium">{formatPaiseToINR(cartSubtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-[#4B5E73]">
                <span>{config.gstPricingMode === "inclusive" ? copy.gstInclusive : copy.gstExclusive}</span>
                <span className="tabular-nums font-medium">
                  {config.gstPricingMode === "inclusive" ? "Included" : formatPaiseToINR(cartTaxPaise)}
                </span>
              </div>
              <div className="flex justify-between text-base font-bold text-[#122B4A] pt-1 border-t border-[#EFE7D8]">
                <span>{copy.totalPayable}</span>
                <span className="tabular-nums">{formatPaiseToINR(cartGrandTotalPaise)}</span>
              </div>
              <p className="text-xs text-[#0E5A68] font-medium flex items-center gap-1 pt-0.5">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {copy.estTime(estEtaMinutes)}
              </p>
            </div>

            <button
              type="button"
              disabled={orderingBlocked && cartType === "food"}
              onClick={openPlaceOrderPopup}
              data-testid="place-order-btn"
              className="w-full min-h-[48px] rounded-xl bg-[#D95D14] hover:bg-[#C04E0E] disabled:bg-[#CBD5E1] disabled:text-[#475569] text-white font-bold text-base shadow-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]"
            >
              {copy.placeOrder} · {formatPaiseToINR(cartGrandTotalPaise)}
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#122B4A] overflow-x-hidden pb-28 lg:pb-12">
      {/* 1. COMPACT BRANDED HERO HEADER */}
      <header className="relative bg-gradient-to-br from-[#122B4A] via-[#153E5C] to-[#0E5A68] text-white">
        <div className="max-w-6xl mx-auto px-4 pt-4 pb-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {config.logoUrl ? (
              <img
                src={config.logoUrl}
                alt={config.hotelName || copy.brandDefault}
                className="w-12 h-12 rounded-2xl object-cover bg-white/95 p-1 shadow-sm shrink-0"
                onError={e => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <CoastalShellIcon className="w-7 h-7" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                {config.hotelName || copy.brandDefault}
              </h1>
              <p className="text-xs sm:text-sm text-[#E2F1F4] truncate">
                {lang === "hi" ? copy.taglineDefault : config.tagline || copy.taglineDefault}
              </p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-white/15 text-white">
                <span
                  className={`w-2 h-2 rounded-full ${kitchenOpen ? "bg-[#4ADE80]" : "bg-[#FCA5A5]"}`}
                  aria-hidden="true"
                />
                <span>{statusLine}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <CoastalSunPalmSvg className="hidden sm:block w-14 h-14 opacity-90" />
            <button
              type="button"
              onClick={() => setLang(l => (l === "en" ? "hi" : "en"))}
              aria-label="Toggle language"
              data-testid="lang-toggle-btn"
              className="min-h-[48px] px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors duration-150"
            >
              <Globe className="w-4 h-4" aria-hidden="true" />
              <span>{lang === "en" ? "हिन्दी" : "English"}</span>
            </button>
          </div>
        </div>
        <CoastalWaveDividerSvg className="w-full h-5 block -mb-px" />
      </header>

      {/* Offline / Kitchen Closed Banners */}
      {isOffline ? (
        <div role="status" className="bg-[#FEF3C7] border-b border-[#F59E0B]/40 text-[#78350F] px-4 py-2.5 text-xs sm:text-sm">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-medium">
              <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              {copy.offlineBanner}
            </span>
            <button
              type="button"
              onClick={loadPortalData}
              className="min-h-[36px] px-3 rounded-lg bg-white border border-[#D97706]/40 text-xs font-bold"
            >
              {copy.retryBtn}
            </button>
          </div>
        </div>
      ) : null}

      {orderingBlocked ? (
        <div role="status" className="bg-[#FEE2E2] border-b border-[#EF4444]/30 text-[#7F1D1D] px-4 py-2.5 text-xs sm:text-sm font-medium">
          <div className="max-w-6xl mx-auto flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{statusLine}</span>
          </div>
        </div>
      ) : null}

      {/* Top Navigation Tabs */}
      <nav aria-label="Guest portal sections" className="bg-[#FDFBF7] border-b border-[#E6DCCB]">
        <div className="max-w-6xl mx-auto px-4 flex gap-2 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab("food")}
            className={`flex-1 sm:flex-initial min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
              activeTab === "food"
                ? "bg-[#122B4A] text-white shadow-sm"
                : "bg-[#F4ECE0] text-[#122B4A] hover:bg-[#EAE0CF]"
            }`}
          >
            <UtensilsCrossed className="w-4 h-4" aria-hidden="true" />
            <span>{copy.foodTab}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("room_items")}
            className={`flex-1 sm:flex-initial min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
              activeTab === "room_items"
                ? "bg-[#122B4A] text-white shadow-sm"
                : "bg-[#F4ECE0] text-[#122B4A] hover:bg-[#EAE0CF]"
            }`}
          >
            <Package className="w-4 h-4" aria-hidden="true" />
            <span>{copy.roomItemsTab}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            data-testid="my-orders-tab"
            className={`flex-1 sm:flex-initial min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
              activeTab === "orders"
                ? "bg-[#122B4A] text-white shadow-sm"
                : "bg-[#F4ECE0] text-[#122B4A] hover:bg-[#EAE0CF]"
            }`}
          >
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
            <span>{copy.myOrdersTab}</span>
            {activeOrdersCount > 0 ? (
              <span
                data-testid="active-orders-badge"
                className="px-2 py-0.5 text-xs font-extrabold rounded-full bg-[#D95D14] text-white tabular-nums"
              >
                {activeOrdersCount}
              </span>
            ) : null}
          </button>
        </div>
      </nav>

      {/* MAIN CONTENT + DESKTOP SIDE CART */}
      <main className="max-w-6xl mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 min-w-0 space-y-4">
          {activeTab === "food" ? (
            <>
              {/* 2. PROMINENT SEARCH BAR */}
              <div className="relative">
                <Search className="w-5 h-5 text-[#4B5E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  aria-label={copy.searchPlaceholder}
                  className="w-full min-h-[48px] pl-11 pr-12 rounded-2xl bg-white border border-[#D4C7B2] text-sm text-[#122B4A] placeholder:text-[#64748B] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#0E5A68]"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label={copy.clearSearchAria}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4B5E73] hover:text-[#122B4A]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : null}
              </div>

              {/* 3. STICKY CATEGORY BAR + 4. DIET FILTER CHIPS */}
              <div className="sticky top-0 z-20 bg-[#FDFBF7]/95 backdrop-blur-sm py-2 -mx-4 px-4 border-b border-[#EFE7D8] space-y-2">
                {groupedCategories.length > 0 ? (
                  <div className="relative">
                    <div
                      className="flex items-center gap-2 overflow-x-auto no-scrollbar pr-6"
                      role="tablist"
                      aria-label="Menu categories"
                    >
                      {groupedCategories.map(({ category }) => {
                        const isActive = activeCategoryId === category.id;
                        return (
                          <button
                            key={category.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => scrollToCategory(category.id)}
                            className={`min-h-[44px] px-4 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
                              isActive
                                ? "bg-[#0E5A68] text-white shadow-sm"
                                : "bg-white border border-[#D4C7B2] text-[#122B4A] hover:bg-[#F5EFE4]"
                            }`}
                          >
                            {category.name}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#FDFBF7] to-transparent"
                    />
                  </div>
                ) : null}

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {(["ALL", "V", "E", "N"] as const).map(code => {
                    const active = dietFilter === code;
                    const label =
                      code === "ALL"
                        ? copy.dietAll
                        : code === "V"
                          ? copy.dietVeg
                          : code === "E"
                            ? copy.dietEgg
                            : copy.dietNonVeg;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDietFilter(code)}
                        className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
                          active
                            ? "bg-[#122B4A] text-white border-[#122B4A]"
                            : "bg-white text-[#122B4A] border-[#D4C7B2] hover:bg-[#F5EFE4]"
                        }`}
                      >
                        {code !== "ALL" ? (
                          <span
                            className={`w-4 h-4 text-[10px] font-extrabold border rounded-[3px] inline-flex items-center justify-center bg-white ${DIET_META[code].border} ${DIET_META[code].text}`}
                            aria-hidden="true"
                          >
                            {code}
                          </span>
                        ) : null}
                        <span>{label}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    aria-pressed={under100Only}
                    onClick={() => setUnder100Only(v => !v)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
                      under100Only
                        ? "bg-[#0E5A68] text-white border-[#0E5A68]"
                        : "bg-white text-[#122B4A] border-[#D4C7B2]"
                    }`}
                  >
                    {copy.under100}
                  </button>

                  <button
                    type="button"
                    aria-pressed={quickPrepOnly}
                    onClick={() => setQuickPrepOnly(v => !v)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] ${
                      quickPrepOnly
                        ? "bg-[#0E5A68] text-white border-[#0E5A68]"
                        : "bg-white text-[#122B4A] border-[#D4C7B2]"
                    }`}
                  >
                    {copy.quickPrep}
                  </button>
                </div>
              </div>

              {/* 5. MENU LIST GROUPED UNDER CATEGORY HEADINGS */}
              {loadingMenu ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true">
                  {[1, 2, 3, 4].map(n => (
                    <div key={n} className="h-36 rounded-2xl bg-[#EFE7D8]/70 animate-pulse" />
                  ))}
                </div>
              ) : menuLoadError ? (
                <div className="rounded-2xl bg-white border border-[#E6DCCB] p-6 text-center space-y-3">
                  <AlertCircle className="w-8 h-8 text-[#B91C1C] mx-auto" />
                  <p className="text-sm font-semibold text-[#122B4A]">{copy.offlineBanner}</p>
                  <button
                    type="button"
                    onClick={loadPortalData}
                    className="min-h-[48px] px-5 rounded-xl bg-[#0E5A68] text-white font-bold text-sm inline-flex items-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>{copy.retryBtn}</span>
                  </button>
                </div>
              ) : groupedCategories.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E6DCCB] p-8 text-center space-y-3">
                  <CoastalShellIcon className="w-10 h-10 mx-auto" />
                  <h3 className="font-bold text-[#122B4A]">{copy.noResultsTitle}</h3>
                  <p className="text-sm text-[#4B5E73]">{copy.noResultsDesc}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setDietFilter("ALL");
                      setUnder100Only(false);
                      setQuickPrepOnly(false);
                    }}
                    className="min-h-[48px] px-5 rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
                  >
                    {copy.resetFilters}
                  </button>
                </div>
              ) : (
                <div className="space-y-7">
                  {groupedCategories.map(({ category, items }) => (
                    <section
                      key={category.id}
                      ref={el => {
                        categoryRefs.current[category.id] = el;
                      }}
                      aria-labelledby={`cat-heading-${category.id}`}
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#E6DCCB] pb-1.5">
                        <h2 id={`cat-heading-${category.id}`} className="text-lg font-extrabold text-[#122B4A]">
                          {category.name}
                        </h2>
                        <span className="text-xs font-semibold text-[#4B5E73] tabular-nums">
                          {items.length}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {items.map(item => {
                          const dietCode = ((item.diet || (item.isVeg ? "V" : "N")).toUpperCase() as "V" | "E" | "N");
                          const dietInfo = DIET_META[dietCode] || DIET_META.V;
                          const hasChoices =
                            (item.variants && item.variants.length > 0) ||
                            (item.options && item.options.length > 0) ||
                            (item.modifiers && item.modifiers.length > 0);
                          const minVariantPrice =
                            item.variants && item.variants.length > 0
                              ? Math.min(...item.variants.map(v => v.pricePaise))
                              : item.pricePaise;
                          const qtyInCart = itemQtyInCart(item.id);
                          const disabled = item.isSoldOut || orderingBlocked;

                          return (
                            <article
                              key={item.id}
                              data-testid={`menu-card-${item.id}`}
                              className={`rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-3.5 flex gap-3 transition-shadow duration-150 ${
                                item.isSoldOut ? "opacity-65 grayscale" : "hover:shadow-md"
                              }`}
                            >
                              {/* Thumbnail / Illustrated Placeholder */}
                              <div className="w-24 h-24 rounded-xl overflow-hidden shrink-0 bg-[#FAF6EE] border border-[#EDE3D2] relative">
                                {(() => {
                                  const resolvedSrc = brokenFoodImgs[item.id]
                                    ? null
                                    : resolveMenuItemPhotoUrl({
                                        name: item.name,
                                        categoryName: item.categoryName,
                                        diet: dietCode,
                                        photoUrl: item.photoUrl
                                      });
                                  return resolvedSrc ? (
                                    <img
                                      src={resolvedSrc}
                                      alt={item.name}
                                      loading="lazy"
                                      width={96}
                                      height={96}
                                      onError={() =>
                                        setBrokenFoodImgs(prev => ({ ...prev, [item.id]: true }))
                                      }
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <DishIllustrationPlaceholder
                                      itemName={item.name}
                                      categoryName={item.categoryName}
                                      diet={dietCode}
                                    />
                                  );
                                })()}
                                {item.isSoldOut ? (
                                  <span className="absolute inset-x-1 bottom-1 text-center text-[10px] font-extrabold uppercase tracking-wide bg-[#122B4A]/90 text-white py-0.5 rounded-md">
                                    {copy.backSoon}
                                  </span>
                                ) : null}
                              </div>

                              {/* Details + Action */}
                              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                                <div>
                                  <div className="flex items-start gap-2">
                                    {/* Square Diet Badge with Letter V/E/N + SR text */}
                                    <span
                                      className={`mt-0.5 w-5 h-5 shrink-0 border-2 rounded-[4px] inline-flex items-center justify-center text-[11px] font-extrabold ${dietInfo.border} ${dietInfo.text} ${dietInfo.bg}`}
                                    >
                                      <span aria-hidden="true">{dietCode}</span>
                                      <span className="sr-only">{dietInfo.sr}</span>
                                    </span>
                                    <h3 className="font-bold text-[#122B4A] text-sm sm:text-base leading-snug break-words">
                                      {lang === "hi" && item.nameHi ? item.nameHi : item.name}
                                    </h3>
                                  </div>

                                  {(item.description || item.note) ? (
                                    <p className="text-xs text-[#4B5E73] mt-1 line-clamp-2">
                                      {item.description || item.note}
                                    </p>
                                  ) : null}

                                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E5A68] bg-[#E6F4F6] px-2 py-0.5 rounded-full">
                                      <Clock className="w-3 h-3" aria-hidden="true" />
                                      {copy.prepMin(item.prepTimeMinutes || 15)}
                                    </span>
                                    {item.spiceLevel && item.spiceLevel > 0 ? (
                                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#B91C1C]" aria-label={`Spice level ${item.spiceLevel}`}>
                                        {Array.from({ length: Math.min(3, item.spiceLevel) }).map((_, idx) => (
                                          <Flame key={idx} className="w-3 h-3 fill-current" aria-hidden="true" />
                                        ))}
                                      </span>
                                    ) : null}
                                    {item.isPopular ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#92400E] bg-[#FEF3C7] px-2 py-0.5 rounded-full">
                                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                                        {copy.popularTag}
                                      </span>
                                    ) : null}
                                    {item.isChefsPick ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#122B4A] bg-[#E0E7FF] px-2 py-0.5 rounded-full">
                                        <Award className="w-3 h-3" aria-hidden="true" />
                                        {copy.chefsPickTag}
                                      </span>
                                    ) : null}
                                    {item.allergens && item.allergens.length > 0 ? (
                                      <span className="text-[11px] text-[#64748B]">
                                        {item.allergens.join(", ")}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-1">
                                  <span className="text-sm sm:text-base font-extrabold text-[#122B4A] tabular-nums">
                                    {hasChoices && item.variants && item.variants.length > 0
                                      ? copy.fromPrice(formatPaiseToINR(minVariantPrice))
                                      : formatPaiseToINR(item.pricePaise)}
                                  </span>

                                  {qtyInCart > 0 && !hasChoices && !disabled ? (
                                    <div className="inline-flex items-center rounded-xl bg-[#0E5A68] text-white shadow-sm">
                                      <button
                                        type="button"
                                        onClick={() => updateSimpleFoodQty(item.id, -1)}
                                        aria-label={copy.decreaseQtyAria(item.name)}
                                        className="min-h-[48px] min-w-[44px] flex items-center justify-center rounded-l-xl hover:bg-[#0B4854] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]"
                                      >
                                        <Minus className="w-4 h-4" />
                                      </button>
                                      <span className="px-2 text-sm font-bold tabular-nums">{qtyInCart}</span>
                                      <button
                                        type="button"
                                        onClick={() => updateSimpleFoodQty(item.id, 1)}
                                        aria-label={copy.increaseQtyAria(item.name)}
                                        className="min-h-[48px] min-w-[44px] flex items-center justify-center rounded-r-xl hover:bg-[#0B4854] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]"
                                      >
                                        <Plus className="w-4 h-4" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={disabled}
                                      onClick={() => addSimpleFoodItem(item)}
                                      className="min-h-[48px] px-4 rounded-xl bg-[#D95D14] hover:bg-[#C04E0E] disabled:bg-[#E2E8F0] disabled:text-[#64748B] text-white text-sm font-bold shadow-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]"
                                    >
                                      {item.isSoldOut
                                        ? copy.backSoon
                                        : qtyInCart > 0
                                          ? `${copy.addBtn} (${qtyInCart})`
                                          : hasChoices
                                            ? copy.customizeBtn
                                            : copy.addBtn}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          ) : null}

          {/* 10. ROOM ITEMS TAB */}
          {activeTab === "room_items" ? (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {roomItems.map(item => {
                const qty = cart[`room_${item.id}`]?.quantity || 0;
                const atLimit = qty >= (item.limitPerRequest || 5);
                return (
                  <article
                    key={item.id}
                    className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-16 rounded-xl bg-[#FAF6EE] border border-[#E6DCCB] flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
                        {(() => {
                          const resolvedRoomSrc = brokenRoomImgs[item.id]
                            ? null
                            : resolveRoomItemPhotoUrl({
                                id: item.id,
                                name: item.name,
                                photoUrl: item.photoUrl
                              });
                          return resolvedRoomSrc ? (
                            <img
                              src={resolvedRoomSrc}
                              alt={item.name}
                              loading="lazy"
                              width={64}
                              height={64}
                              onError={() =>
                                setBrokenRoomImgs(prev => ({ ...prev, [item.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-7 h-7 text-[#0E5A68]" aria-hidden="true" />
                          );
                        })()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-[#122B4A] text-sm sm:text-base truncate">{item.name}</h3>
                        <p className="text-xs font-semibold text-[#0E5A68] mt-0.5">
                          {item.isFree ? copy.freeBadge : formatPaiseToINR(item.pricePaise)}
                        </p>
                        <p className="text-[11px] text-[#64748B]">{copy.maxLimit(item.limitPerRequest || 5)}</p>
                      </div>
                    </div>

                    {qty > 0 ? (
                      <div className="inline-flex items-center rounded-xl bg-[#0E5A68] text-white shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(`room_${item.id}`, -1)}
                          aria-label={copy.decreaseQtyAria(item.name)}
                          className="min-h-[48px] min-w-[44px] flex items-center justify-center rounded-l-xl"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="px-2 text-sm font-bold tabular-nums">{qty}</span>
                        <button
                          type="button"
                          disabled={atLimit}
                          onClick={() => updateCartQty(`room_${item.id}`, 1)}
                          aria-label={copy.increaseQtyAria(item.name)}
                          className="min-h-[48px] min-w-[44px] flex items-center justify-center rounded-r-xl disabled:opacity-50"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={config.portalEnabled === false}
                        onClick={() => addRoomItemToCart(item)}
                        className="min-h-[48px] px-4 rounded-xl bg-[#D95D14] hover:bg-[#C04E0E] text-white text-sm font-bold shrink-0"
                      >
                        {copy.addBtn}
                      </button>
                    )}
                  </article>
                );
              })}
            </section>
          ) : null}

          {/* 9. MY ORDERS TRACKER TAB */}
          {activeTab === "orders" ? (
            <section className="space-y-4">
              {myOrders.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E6DCCB] p-8 text-center space-y-3">
                  <ClipboardList className="w-10 h-10 text-[#0E5A68] mx-auto" />
                  <h2 className="font-bold text-[#122B4A]">{copy.noOrdersTitle}</h2>
                  <p className="text-sm text-[#4B5E73] max-w-sm mx-auto">{copy.noOrdersDesc}</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("food")}
                    className="min-h-[48px] px-5 rounded-xl bg-[#D95D14] text-white font-bold text-sm"
                  >
                    {copy.browseMenuBtn}
                  </button>
                </div>
              ) : (
                myOrders.map(order => (
                  <OrderTrackerCard
                    key={order.id}
                    order={order}
                    copy={copy}
                    receptionPhone={config.receptionPhone}
                    onReorder={handleReorder}
                    onRate={o => {
                      setRatingModalOrder(o);
                      setRatingValue(5);
                      setRatingFeedback("");
                    }}
                  />
                ))
              )}
            </section>
          ) : null}
        </div>

        {/* 13. DESKTOP SIDE CART PANEL */}
        <aside className="hidden lg:block lg:col-span-4 sticky top-4 rounded-2xl bg-white border border-[#E6DCCB] shadow-md p-4">
          {renderCartBody(true)}
        </aside>
      </main>

      {/* 12. FOOTER */}
      <footer className="max-w-6xl mx-auto px-4 mt-10 pt-6 border-t border-[#E6DCCB] text-xs text-[#4B5E73] space-y-3">
        {notices.length > 0 ? (
          <div className="rounded-2xl bg-[#F7F1E6] border border-[#E6DCCB] p-3.5 space-y-1">
            <p className="font-bold text-[#122B4A]">{copy.noticesHeading}</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {notices.map(n => (
                <li key={n.id}>
                  <strong>{n.title}:</strong> {n.body}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold text-[#122B4A]">{config.hotelName || copy.brandDefault}</p>
            {config.hotelAddress ? <p>{config.hotelAddress}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`tel:${config.receptionPhone.replace(/\s+/g, "")}`}
              className="inline-flex items-center gap-1.5 font-bold text-[#0E5A68] hover:underline min-h-[44px]"
            >
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{config.receptionPhone}</span>
            </a>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="font-semibold text-[#122B4A] underline min-h-[44px]"
            >
              {copy.privacyLinkLabel}
            </button>
          </div>
        </div>
      </footer>

      {/* 7. STICKY BOTTOM CART BAR (Mobile/Tablet) */}
      {totalItemCount > 0 ? (
        <div
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-[#FDFBF7] via-[#FDFBF7]/95 to-transparent pointer-events-none"
          data-testid="sticky-cart-bar"
        >
          <button
            type="button"
            onClick={() => setCartDrawerOpen(true)}
            className="pointer-events-auto w-full max-w-xl mx-auto min-h-[54px] px-4 rounded-2xl bg-[#122B4A] text-white shadow-xl flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D95D14]"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#D95D14] flex items-center justify-center font-extrabold text-sm tabular-nums">
                {totalItemCount}
              </span>
              <div className="text-left">
                <p className="text-xs text-[#CBD5E1]">{copy.itemsCount(totalItemCount)}</p>
                <p className="text-sm font-extrabold tabular-nums">
                  {formatPaiseToINR(cartGrandTotalPaise)}
                </p>
              </div>
            </div>
            <span className="font-bold text-sm bg-[#D95D14] px-4 py-2 rounded-xl">
              {copy.viewCart}
            </span>
          </button>
        </div>
      ) : null}

      {/* MOBILE CART DRAWER */}
      {cartDrawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden flex items-end bg-[#122B4A]/50 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={copy.cartTitle}
            className="w-full max-h-[88vh] rounded-t-3xl bg-white p-4 shadow-2xl overflow-y-auto"
          >
            {renderCartBody(false)}
          </div>
        </div>
      ) : null}

      {/* 6. VARIANT / OPTION / MODIFIER BOTTOM SHEET */}
      {customizingItem ? (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-[#122B4A]/55 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={customizingItem.name}
            className="w-full sm:max-w-md max-h-[90vh] rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl overflow-y-auto space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#122B4A]">
                  {lang === "hi" && customizingItem.nameHi ? customizingItem.nameHi : customizingItem.name}
                </h2>
                {customizingItem.description ? (
                  <p className="text-xs text-[#4B5E73] mt-0.5">{customizingItem.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                aria-label={copy.closeBtn}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#122B4A] hover:bg-[#FAF6EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {customizingItem.variants && customizingItem.variants.length > 0 ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-[#122B4A]">{copy.chooseVariant}</legend>
                {customizingItem.variants.map(v => (
                  <label
                    key={v.id}
                    className={`min-h-[48px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 cursor-pointer ${
                      selectedVariantId === v.id
                        ? "border-[#0E5A68] bg-[#E6F4F6]/60"
                        : "border-[#D4C7B2] bg-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-semibold text-[#122B4A]">
                      <input
                        type="radio"
                        name="variant"
                        checked={selectedVariantId === v.id}
                        onChange={() => setSelectedVariantId(v.id)}
                        className="w-5 h-5 accent-[#0E5A68]"
                      />
                      {v.name}
                    </span>
                    <span className="text-sm font-bold tabular-nums text-[#122B4A]">
                      {formatPaiseToINR(v.pricePaise)}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}

            {customizingItem.options && customizingItem.options.length > 0 ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold text-[#122B4A]">{copy.chooseOption}</legend>
                {customizingItem.options.map(o => (
                  <label
                    key={o.id}
                    className={`min-h-[48px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 cursor-pointer ${
                      selectedOptionId === o.id
                        ? "border-[#0E5A68] bg-[#E6F4F6]/60"
                        : "border-[#D4C7B2] bg-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 text-sm font-semibold text-[#122B4A]">
                      <input
                        type="radio"
                        name="option"
                        checked={selectedOptionId === o.id}
                        onChange={() => setSelectedOptionId(o.id)}
                        className="w-5 h-5 accent-[#0E5A68]"
                      />
                      {o.name}
                    </span>
                    <span className="text-sm font-bold tabular-nums text-[#4B5E73]">
                      {o.extraPricePaise > 0 ? `+${formatPaiseToINR(o.extraPricePaise)}` : copy.freeBadge}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}

            <div>
              <label htmlFor="custom-item-note" className="block text-sm font-bold text-[#122B4A] mb-1">
                {copy.itemNotesLabel}
              </label>
              <input
                id="custom-item-note"
                type="text"
                value={customNote}
                onChange={e => setCustomNote(e.target.value)}
                placeholder={copy.itemNotesPlaceholder}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-sm text-[#122B4A]"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <div className="inline-flex items-center rounded-xl border border-[#D4C7B2] bg-[#FAF6EE]">
                <button
                  type="button"
                  onClick={() => setCustomQty(q => Math.max(1, q - 1))}
                  aria-label={copy.decreaseQtyAria(customizingItem.name)}
                  className="min-h-[48px] min-w-[44px] flex items-center justify-center text-[#122B4A]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-3 font-bold tabular-nums">{customQty}</span>
                <button
                  type="button"
                  onClick={() => setCustomQty(q => q + 1)}
                  aria-label={copy.increaseQtyAria(customizingItem.name)}
                  className="min-h-[48px] min-w-[44px] flex items-center justify-center text-[#122B4A]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={confirmCustomItemToCart}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#D95D14] hover:bg-[#C04E0E] text-white font-bold text-sm sm:text-base shadow-sm tabular-nums"
              >
                {copy.addToCartTotal(formatPaiseToINR(customizingUnitPrice * customQty))}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 8. PLACE ORDER POPUP (Bottom sheet on phones, Dialog on desktop) */}
      {checkoutOpen ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#122B4A]/55 p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={copy.popupTitle}
            data-testid="place-order-popup"
            className="w-full sm:max-w-md max-h-[92vh] rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl overflow-y-auto space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#122B4A]">{copy.popupTitle}</h2>
                <p className="text-xs text-[#4B5E73] mt-0.5">{copy.popupSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label={copy.closeBtn}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#122B4A] hover:bg-[#FAF6EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {popupPhase === "confirmed" || popupPhase === "mismatch" ? (
              <div className="space-y-4" role="status" aria-live="polite">
                <div
                  className={`rounded-2xl p-4 border flex items-start gap-3 ${
                    popupPhase === "confirmed"
                      ? "bg-[#ECFDF5] border-[#15803D]/30 text-[#14532D]"
                      : "bg-[#FFFBEB] border-[#D97706]/40 text-[#78350F]"
                  }`}
                >
                  {popupPhase === "confirmed" ? (
                    <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5 text-[#15803D]" />
                  ) : (
                    <AlertCircle className="w-6 h-6 shrink-0 mt-0.5 text-[#B45309]" />
                  )}
                  <div className="space-y-1 text-sm">
                    <p className="font-bold">{popupMessage}</p>
                    {lastPlacedOrderNum ? (
                      <p className="text-xs font-semibold">Order #{lastPlacedOrderNum}</p>
                    ) : null}
                  </div>
                </div>

                <div className="flex gap-2">
                  {popupPhase === "mismatch" ? (
                    <a
                      href={`tel:${config.receptionPhone.replace(/\s+/g, "")}`}
                      className="min-h-[48px] px-4 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-[#122B4A] font-bold text-sm inline-flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-4 h-4 text-[#0E5A68]" />
                      <span>{copy.callReception}</span>
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutOpen(false);
                      setCartDrawerOpen(false);
                      setActiveTab("orders");
                    }}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
                  >
                    {copy.myOrdersTab}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitGuestOrder} className="space-y-3.5" noValidate>
                {/* Honeypot */}
                <input
                  type="text"
                  name="companyFax"
                  value={companyFax}
                  onChange={e => setCompanyFax(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  className="hidden"
                  aria-hidden="true"
                />

                {sessionInfo?.verificationStatus === "verified" && !switchingRoom ? (
                  <div className="rounded-xl bg-[#ECFDF5] border border-[#15803D]/30 p-3 flex items-center justify-between gap-2 text-xs text-[#14532D]">
                    <span className="flex items-center gap-2 font-bold">
                      <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                      {copy.verifiedBadge(sessionInfo.roomNumberEntered)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSwitchingRoom(true)}
                      className="font-bold underline shrink-0"
                    >
                      {copy.switchRoomBtn}
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <label htmlFor="guest-room-input" className="block text-sm font-bold text-[#122B4A] mb-1">
                        {copy.roomLabel}
                      </label>
                      <input
                        id="guest-room-input"
                        type="text"
                        inputMode="numeric"
                        value={roomInput}
                        onChange={e => {
                          setRoomInput(e.target.value);
                          setFieldErrors(prev => ({ ...prev, room: undefined }));
                        }}
                        placeholder={copy.roomPlaceholder}
                        aria-invalid={Boolean(fieldErrors.room)}
                        className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-base text-[#122B4A] focus:outline-none focus:ring-2 focus:ring-[#0E5A68]"
                      />
                      {fieldErrors.room ? (
                        <p role="alert" className="text-xs font-semibold text-[#B91C1C] mt-1">
                          {fieldErrors.room}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <label htmlFor="guest-name-input" className="block text-sm font-bold text-[#122B4A] mb-1">
                        {copy.nameLabel}
                      </label>
                      <input
                        id="guest-name-input"
                        type="text"
                        value={nameInput}
                        onChange={e => {
                          setNameInput(e.target.value);
                          setFieldErrors(prev => ({ ...prev, name: undefined }));
                        }}
                        placeholder={copy.namePlaceholder}
                        aria-invalid={Boolean(fieldErrors.name)}
                        className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-base text-[#122B4A] focus:outline-none focus:ring-2 focus:ring-[#0E5A68]"
                      />
                      {fieldErrors.name ? (
                        <p role="alert" className="text-xs font-semibold text-[#B91C1C] mt-1">
                          {fieldErrors.name}
                        </p>
                      ) : null}
                    </div>

                    {config.requireMobileLast4 ? (
                      <div>
                        <label htmlFor="guest-mobile-last4" className="block text-sm font-bold text-[#122B4A] mb-1">
                          {copy.mobileLast4Label}
                        </label>
                        <input
                          id="guest-mobile-last4"
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={mobileLast4Input}
                          onChange={e => {
                            setMobileLast4Input(e.target.value.replace(/\D/g, "").slice(0, 4));
                            setFieldErrors(prev => ({ ...prev, mobileLast4: undefined }));
                          }}
                          placeholder={copy.mobileLast4Placeholder}
                          aria-invalid={Boolean(fieldErrors.mobileLast4)}
                          className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-base text-[#122B4A] tabular-nums"
                        />
                        {fieldErrors.mobileLast4 ? (
                          <p role="alert" className="text-xs font-semibold text-[#B91C1C] mt-1">
                            {fieldErrors.mobileLast4}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}

                {cartType === "food" ? (
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-bold text-[#122B4A]">{copy.paymentMethodLabel}</legend>
                    <label
                      className={`min-h-[48px] p-3 rounded-xl border flex items-center gap-3 cursor-pointer ${
                        paymentChoice === "room_bill" ? "border-[#0E5A68] bg-[#E6F4F6]/60" : "border-[#D4C7B2]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="paymentChoice"
                        checked={paymentChoice === "room_bill"}
                        onChange={() => setPaymentChoice("room_bill")}
                        className="w-5 h-5 accent-[#0E5A68]"
                      />
                      <div>
                        <p className="text-sm font-bold text-[#122B4A]">{copy.addToRoomBill}</p>
                        <p className="text-xs text-[#4B5E73]">{copy.addToRoomBillDesc}</p>
                      </div>
                    </label>

                    {config.onlinePaymentsEnabled ? (
                      <label
                        className={`min-h-[48px] p-3 rounded-xl border flex items-center gap-3 cursor-pointer ${
                          paymentChoice === "pay_now" ? "border-[#0E5A68] bg-[#E6F4F6]/60" : "border-[#D4C7B2]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentChoice"
                          checked={paymentChoice === "pay_now"}
                          onChange={() => setPaymentChoice("pay_now")}
                          className="w-5 h-5 accent-[#0E5A68]"
                        />
                        <div>
                          <p className="text-sm font-bold text-[#122B4A] flex items-center gap-1.5">
                            <CreditCard className="w-4 h-4 text-[#0E5A68]" aria-hidden="true" />
                            {copy.payNow}
                          </p>
                          <p className="text-xs text-[#4B5E73]">{copy.payNowDesc}</p>
                        </div>
                      </label>
                    ) : null}
                  </fieldset>
                ) : null}

                {popupPhase === "error" && popupMessage ? (
                  <div role="alert" className="rounded-xl bg-[#FEE2E2] border border-[#EF4444]/40 p-3 text-xs font-semibold text-[#7F1D1D]">
                    {popupMessage}
                  </div>
                ) : null}

                <p className="text-[11px] text-[#4B5E73]">{copy.privacyLine}</p>

                <button
                  type="submit"
                  disabled={popupPhase === "checking"}
                  data-testid="confirm-send-order-btn"
                  className="w-full min-h-[48px] rounded-xl bg-[#D95D14] hover:bg-[#C04E0E] disabled:bg-[#94A3B8] text-white font-bold text-base shadow-sm"
                >
                  {popupPhase === "checking"
                    ? copy.checkingState
                    : `${copy.confirmAndSend} · ${formatPaiseToINR(cartGrandTotalPaise)}`}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}

      {/* RATING MODAL */}
      {ratingModalOrder ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#122B4A]/55 p-4">
          <form
            onSubmit={handleRatingSubmit}
            role="dialog"
            aria-modal="true"
            aria-label={copy.rateTitle}
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4"
          >
            <h2 className="text-lg font-extrabold text-[#122B4A]">{copy.rateTitle}</h2>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map(star => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRatingValue(star)}
                  aria-label={`${star} stars`}
                  className={`min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center ${
                    star <= ratingValue ? "text-[#D97706] bg-[#FEF3C7]" : "text-[#CBD5E1] bg-[#FAF6EE]"
                  }`}
                >
                  <Star className="w-6 h-6 fill-current" />
                </button>
              ))}
            </div>
            <textarea
              value={ratingFeedback}
              onChange={e => setRatingFeedback(e.target.value)}
              rows={3}
              placeholder={copy.ratePlaceholder}
              className="w-full rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] p-3 text-sm text-[#122B4A]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRatingModalOrder(null)}
                className="min-h-[48px] px-4 rounded-xl border border-[#D4C7B2] font-bold text-sm"
              >
                {copy.closeBtn}
              </button>
              <button
                type="submit"
                disabled={ratingSubmitting}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#D95D14] text-white font-bold text-sm"
              >
                {copy.submitRating}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* PRIVACY MODAL */}
      {privacyOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#122B4A]/55 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={copy.privacyModalTitle}
            className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl space-y-3"
          >
            <h2 className="text-lg font-extrabold text-[#122B4A]">{copy.privacyModalTitle}</h2>
            <p className="text-sm text-[#334155] leading-relaxed">{copy.privacyModalBody}</p>
            <button
              type="button"
              onClick={() => setPrivacyOpen(false)}
              className="w-full min-h-[48px] rounded-xl bg-[#122B4A] text-white font-bold text-sm"
            >
              {copy.closeBtn}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
export default GuestPortalPage;
