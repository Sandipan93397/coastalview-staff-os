export type GuestLang = "en" | "hi";

export interface GuestCopy {
  brandDefault: string;
  taglineDefault: string;
  kitchenOpenUntil: (time: string) => string;
  kitchenClosedOpensAt: (time: string) => string;
  portalDisabledNotice: string;
  offlineBanner: string;
  retryBtn: string;
  foodTab: string;
  roomItemsTab: string;
  myOrdersTab: string;
  searchPlaceholder: string;
  clearSearchAria: string;
  allCategories: string;
  dietAll: string;
  dietVeg: string;
  dietEgg: string;
  dietNonVeg: string;
  under100: string;
  quickPrep: string;
  fromPrice: (price: string) => string;
  prepMin: (min: number) => string;
  popularTag: string;
  chefsPickTag: string;
  backSoon: string;
  addBtn: string;
  customizeBtn: string;
  decreaseQtyAria: (name: string) => string;
  increaseQtyAria: (name: string) => string;
  removeItemAria: (name: string) => string;
  chooseVariant: string;
  chooseOption: string;
  addonsLabel: string;
  itemNotesLabel: string;
  itemNotesPlaceholder: string;
  addToCartTotal: (total: string) => string;
  viewCart: string;
  itemsCount: (count: number) => string;
  cartTitle: string;
  emptyCartTitle: string;
  emptyCartDesc: string;
  kitchenNotesPlaceholder: string;
  subtotal: string;
  gstInclusive: string;
  gstExclusive: string;
  totalPayable: string;
  estTime: (min: number) => string;
  placeOrder: string;
  clearCart: string;
  popupTitle: string;
  popupSubtitle: string;
  verifiedBadge: (room: string) => string;
  switchRoomBtn: string;
  roomLabel: string;
  roomPlaceholder: string;
  roomError: string;
  nameLabel: string;
  namePlaceholder: string;
  nameError: string;
  mobileLast4Label: string;
  mobileLast4Placeholder: string;
  mobileLast4Error: string;
  paymentMethodLabel: string;
  addToRoomBill: string;
  addToRoomBillDesc: string;
  payNow: string;
  payNowDesc: string;
  privacyLine: string;
  checkingState: string;
  confirmedState: string;
  confirmAndSend: string;
  neutralMismatch: (phone: string) => string;
  pausedNotice: string;
  noResultsTitle: string;
  noResultsDesc: string;
  resetFilters: string;
  freeBadge: string;
  maxLimit: (n: number) => string;
  noOrdersTitle: string;
  noOrdersDesc: string;
  browseMenuBtn: string;
  callReception: string;
  reorderBtn: string;
  rateOrderBtn: string;
  ratedLabel: (stars: number) => string;
  rateTitle: string;
  ratePlaceholder: string;
  submitRating: string;
  etaLabel: (min: number) => string;
  waiterLabel: (name: string) => string;
  holdPrefix: string;
  cancelPrefix: string;
  noticesHeading: string;
  privacyLinkLabel: string;
  privacyModalTitle: string;
  privacyModalBody: string;
  closeBtn: string;
  steps: {
    received: string;
    onHold: string;
    confirmed: string;
    waiterAssigned: string;
    preparing: string;
    ready: string;
    onTheWay: string;
    delivered: string;
    cancelled: string;
  };
}

export const GUEST_COPY: Record<GuestLang, GuestCopy> = {
  en: {
    brandDefault: "Hotel Coastal View",
    taglineDefault: "In-room dining and guest services",
    kitchenOpenUntil: time => `Kitchen open until ${time}`,
    kitchenClosedOpensAt: time => `Kitchen closed, opens at ${time}`,
    portalDisabledNotice: "Guest ordering is currently paused. Please call reception.",
    offlineBanner: "You appear to be offline. Your cart is saved on this device.",
    retryBtn: "Retry",
    foodTab: "Food & Drinks",
    roomItemsTab: "Room Items",
    myOrdersTab: "My Orders",
    searchPlaceholder: "Search dishes, drinks, or room items...",
    clearSearchAria: "Clear search",
    allCategories: "All",
    dietAll: "All",
    dietVeg: "Veg",
    dietEgg: "Egg",
    dietNonVeg: "Non-veg",
    under100: "Under ₹100",
    quickPrep: "Quick (≤15 min)",
    fromPrice: price => `from ${price}`,
    prepMin: min => `${min} min`,
    popularTag: "Popular",
    chefsPickTag: "Chef's pick",
    backSoon: "Back soon",
    addBtn: "+ ADD",
    customizeBtn: "Choose",
    decreaseQtyAria: name => `Decrease quantity of ${name}`,
    increaseQtyAria: name => `Increase quantity of ${name}`,
    removeItemAria: name => `Remove ${name} from cart`,
    chooseVariant: "Select Option",
    chooseOption: "Preparation Style",
    addonsLabel: "Add-ons",
    itemNotesLabel: "Special instructions",
    itemNotesPlaceholder: "e.g. less spicy, no onion...",
    addToCartTotal: total => `Add to cart · ${total}`,
    viewCart: "View cart",
    itemsCount: count => `${count} ${count === 1 ? "item" : "items"}`,
    cartTitle: "Your Cart",
    emptyCartTitle: "Your cart is empty",
    emptyCartDesc: "Browse our coastal kitchen menu or room essentials and tap + ADD.",
    kitchenNotesPlaceholder: "Kitchen note (e.g. cutlery for 2, ring bell softly)...",
    subtotal: "Item subtotal",
    gstInclusive: "Taxes (included)",
    gstExclusive: "Taxes & GST",
    totalPayable: "Total Payable",
    estTime: min => `Estimated time: ~${min} min`,
    placeOrder: "Place order",
    clearCart: "Clear",
    popupTitle: "Confirm Room & Name",
    popupSubtitle: "No login needed upfront — just tell us your room and name to send your order.",
    verifiedBadge: room => `Room ${room} confirmed for this stay`,
    switchRoomBtn: "Change room",
    roomLabel: "Room Number",
    roomPlaceholder: "e.g. 101",
    roomError: "Please enter your room number.",
    nameLabel: "Guest Name",
    namePlaceholder: "Name on booking (e.g. Rahul Sen)",
    nameError: "Please enter your name.",
    mobileLast4Label: "Last 4 digits of mobile",
    mobileLast4Placeholder: "4 digits (e.g. 3210)",
    mobileLast4Error: "Please enter the last 4 digits of your registered mobile number.",
    paymentMethodLabel: "Payment option",
    addToRoomBill: "Add to room bill",
    addToRoomBillDesc: "Settle at check-out",
    payNow: "Pay now (UPI / Card)",
    payNowDesc: "Instant online payment",
    privacyLine: "Your details are only used to confirm your stay and deliver your order.",
    checkingState: "Checking…",
    confirmedState: "Details confirmed",
    confirmAndSend: "Confirm & Send Order",
    neutralMismatch: phone =>
      `We couldn’t confirm these details. You can still send your order and our team will call your room to confirm, or call reception ${phone}.`,
    pausedNotice:
      "Ordering without confirmed details is temporarily paused for this room. Please call reception for assistance.",
    noResultsTitle: "No matching items",
    noResultsDesc: "Try clearing your search or switching diet filters.",
    resetFilters: "Reset filters",
    freeBadge: "Complimentary",
    maxLimit: n => `Max ${n} per request`,
    noOrdersTitle: "No orders yet",
    noOrdersDesc: "Once you place a food or room item order, track its live progress here.",
    browseMenuBtn: "Browse Menu",
    callReception: "Call reception",
    reorderBtn: "Re-order",
    rateOrderBtn: "Rate order",
    ratedLabel: stars => `Rated ${stars}/5`,
    rateTitle: "Rate your order",
    ratePlaceholder: "Share feedback with our kitchen team (optional)...",
    submitRating: "Submit rating",
    etaLabel: min => `ETA ~${min} min`,
    waiterLabel: name => `Waiter: ${name}`,
    holdPrefix: "On hold:",
    cancelPrefix: "Update:",
    noticesHeading: "Dining & Hotel Notices",
    privacyLinkLabel: "Privacy Notice",
    privacyModalTitle: "Guest Privacy Notice",
    privacyModalBody:
      "Hotel Coastal View only uses your room number and name to verify your in-house stay, route your order to kitchen/housekeeping staff, and post approved charges to your room folio. We never use IP addresses to identify guests, and cart items are stored locally on your device.",
    closeBtn: "Close",
    steps: {
      received: "Received",
      onHold: "On hold",
      confirmed: "Confirmed",
      waiterAssigned: "Waiter assigned",
      preparing: "Preparing",
      ready: "Ready",
      onTheWay: "On the way",
      delivered: "Delivered",
      cancelled: "Cancelled"
    }
  },
  hi: {
    brandDefault: "होटल कोस्टल व्यू",
    taglineDefault: "इन-रूम डाइनिंग और गेस्ट सेवाएं",
    kitchenOpenUntil: time => `रसोई ${time} बजे तक खुली है`,
    kitchenClosedOpensAt: time => `रसोई बंद है, ${time} बजे खुलेगी`,
    portalDisabledNotice: "अतिथि ऑर्डरिंग अभी रुकी हुई है। कृपया रिसेप्शन पर कॉल करें।",
    offlineBanner: "आप ऑफ़लाइन प्रतीत होते हैं। आपका कार्ट इस डिवाइस पर सुरक्षित है।",
    retryBtn: "पुनः प्रयास करें",
    foodTab: "भोजन और पेय",
    roomItemsTab: "रूम आइटम",
    myOrdersTab: "मेरे ऑर्डर",
    searchPlaceholder: "व्यंजन, पेय या रूम आइटम खोजें...",
    clearSearchAria: "खोज साफ़ करें",
    allCategories: "सभी",
    dietAll: "सभी",
    dietVeg: "शाकाहारी",
    dietEgg: "अंडा",
    dietNonVeg: "मांसाहारी",
    under100: "₹100 से कम",
    quickPrep: "जल्दी (≤15 मि.)",
    fromPrice: price => `${price} से शुरू`,
    prepMin: min => `${min} मि.`,
    popularTag: "लोकप्रिय",
    chefsPickTag: "शेफ़ की पसंद",
    backSoon: "जल्द उपलब्ध",
    addBtn: "+ जोड़ें",
    customizeBtn: "चुनें",
    decreaseQtyAria: name => `${name} की मात्रा कम करें`,
    increaseQtyAria: name => `${name} की मात्रा बढ़ाएं`,
    removeItemAria: name => `${name} को कार्ट से हटाएं`,
    chooseVariant: "विकल्प चुनें",
    chooseOption: "तैयारी का तरीका",
    addonsLabel: "ऐड-ऑन",
    itemNotesLabel: "विशेष निर्देश",
    itemNotesPlaceholder: "जैसे: कम तीखा, बिना प्याज़...",
    addToCartTotal: total => `कार्ट में जोड़ें · ${total}`,
    viewCart: "कार्ट देखें",
    itemsCount: count => `${count} आइटम`,
    cartTitle: "आपका कार्ट",
    emptyCartTitle: "आपका कार्ट खाली है",
    emptyCartDesc: "मेनू या रूम आइटम देखें और + जोड़ें दबाएं।",
    kitchenNotesPlaceholder: "रसोई के लिए नोट (वैकल्पिक)...",
    subtotal: "आइटम कुल",
    gstInclusive: "टैक्स (शामिल)",
    gstExclusive: "टैक्स व GST",
    totalPayable: "कुल देय राशि",
    estTime: min => `अनुमानित समय: ~${min} मिनट`,
    placeOrder: "ऑर्डर करें",
    clearCart: "खाली करें",
    popupTitle: "कमरा और नाम की पुष्टि करें",
    popupSubtitle: "ऑर्डर भेजने के लिए अपना कमरा नंबर और नाम दर्ज करें।",
    verifiedBadge: room => `कमरा ${room} इस प्रवास के लिए सत्यापित है`,
    switchRoomBtn: "कमरा बदलें",
    roomLabel: "कमरा नंबर",
    roomPlaceholder: "जैसे 101",
    roomError: "कृपया अपना कमरा नंबर दर्ज करें।",
    nameLabel: "अतिथि का नाम",
    namePlaceholder: "बुकिंग वाला नाम (जैसे राहुल सेन)",
    nameError: "कृपया अपना नाम दर्ज करें।",
    mobileLast4Label: "मोबाइल के अंतिम 4 अंक",
    mobileLast4Placeholder: "4 अंक (जैसे 3210)",
    mobileLast4Error: "कृपया पंजीकृत मोबाइल के अंतिम 4 अंक दर्ज करें।",
    paymentMethodLabel: "भुगतान विकल्प",
    addToRoomBill: "रूम बिल में जोड़ें",
    addToRoomBillDesc: "चेक-आउट पर भुगतान करें",
    payNow: "अभी भुगतान करें (UPI / कार्ड)",
    payNowDesc: "तुरंत ऑनलाइन भुगतान",
    privacyLine: "आपका विवरण केवल प्रवास पुष्टि और ऑर्डर डिलीवरी के लिए उपयोग होता है।",
    checkingState: "जाँच हो रही है…",
    confirmedState: "विवरण सत्यापित",
    confirmAndSend: "पुष्टि करें और ऑर्डर भेजें",
    neutralMismatch: phone =>
      `हम इन विवरणों की पुष्टि नहीं कर सके। आप फिर भी ऑर्डर भेज सकते हैं और हमारी टीम पुष्टि के लिए आपके कमरे में कॉल करेगी, या रिसेप्शन ${phone} पर कॉल करें।`,
    pausedNotice: "इस कमरे के लिए बिना पुष्टि के ऑर्डर अस्थायी रूप से रोके गए हैं। कृपया रिसेप्शन पर कॉल करें।",
    noResultsTitle: "कोई आइटम नहीं मिला",
    noResultsDesc: "खोज या फ़िल्टर बदलकर देखें।",
    resetFilters: "फ़िल्टर रीसेट करें",
    freeBadge: "निःशुल्क",
    maxLimit: n => `अधिकतम ${n} प्रति ऑर्डर`,
    noOrdersTitle: "अभी कोई ऑर्डर नहीं",
    noOrdersDesc: "ऑर्डर देने के बाद आप उसकी लाइव स्थिति यहाँ देख सकेंगे।",
    browseMenuBtn: "मेनू देखें",
    callReception: "रिसेप्शन को कॉल करें",
    reorderBtn: "दोबारा ऑर्डर करें",
    rateOrderBtn: "रेटिंग दें",
    ratedLabel: stars => `रेटिंग ${stars}/5`,
    rateTitle: "अपने ऑर्डर को रेट करें",
    ratePlaceholder: "हमारी टीम के लिए सुझाव लिखें (वैकल्पिक)...",
    submitRating: "रेटिंग भेजें",
    etaLabel: min => `अनुमानित ~${min} मि.`,
    waiterLabel: name => `वेटर: ${name}`,
    holdPrefix: "होल्ड पर:",
    cancelPrefix: "अपडेट:",
    noticesHeading: "होटल और डाइनिंग सूचनाएं",
    privacyLinkLabel: "गोपनीयता सूचना",
    privacyModalTitle: "अतिथि गोपनीयता सूचना",
    privacyModalBody:
      "होटल कोस्टल व्यू आपके कमरे और नाम का उपयोग केवल आपके प्रवास की पुष्टि और ऑर्डर डिलीवरी के लिए करता है। हम अतिथि की पहचान के लिए कभी IP पते का उपयोग नहीं करते।",
    closeBtn: "बंद करें",
    steps: {
      received: "प्राप्त",
      onHold: "होल्ड पर",
      confirmed: "पुष्ट",
      waiterAssigned: "वेटर नियुक्त",
      preparing: "बन रहा है",
      ready: "तैयार",
      onTheWay: "रास्ते में",
      delivered: "डिलीवर",
      cancelled: "रद्द"
    }
  }
};
