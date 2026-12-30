/**
 * Curated hospitality photo and dish illustration resolvers for Guest Portal Food & Drinks and Room Items.
 * Custom uploaded photos always take precedence.
 */

export interface DishPhotoLookupInput {
  name?: string | null;
  categoryName?: string | null;
  diet?: string | null;
  photoUrl?: string | null;
}

export interface RoomItemPhotoLookupInput {
  id?: string | null;
  name?: string | null;
  photoUrl?: string | null;
}

export type DishIllustrationKind =
  | "gulab_jamun"
  | "noodles"
  | "chicken_sandwich"
  | "veg_sandwich"
  | "chai_coffee"
  | "paratha_puri"
  | "omelette_eggs"
  | "chowmin"
  | "biryani_rice"
  | "coastal_fish"
  | "tandoori_tikka"
  | "chicken_curry"
  | "paneer_dal"
  | "pakora_snacks"
  | "mocktail"
  | "salad_raita"
  | "thali";

export function resolveDishIllustrationKind(input: {
  name?: string | null;
  categoryName?: string | null;
  diet?: string | null;
}): DishIllustrationKind {
  const name = String(input.name || "").toLowerCase();
  const cat = String(input.categoryName || "").toLowerCase();
  const diet = String(input.diet || "").toUpperCase();

  if (/\b(thali|combo|platter)\b/.test(name)) return "thali";
  if (/(gulab|golab|jamun|sweet|rasgulla|dessert|ice\s*cream|halwa|payesh)/.test(name)) {
    return "gulab_jamun";
  }
  if (/(maggi|maggie|wai\s*wai|ramen)/.test(name)) return "noodles";
  if (/\b(tea|chai|coffee|espresso|latte|cappuccino)\b/.test(name)) return "chai_coffee";
  if (
    /(mocktail|lagoon|lime\s*soda|cold\s*drink|mengo|mango|pineapple|orange\s*pool|green\s*apple|mojito|juice|shake|lassi)/.test(
      name
    )
  ) {
    return "mocktail";
  }
  if (/(salad|raita|papad|chutney|curd|dahi)/.test(name)) return "salad_raita";
  if (/sandwich/.test(name)) {
    return /(chicken|egg|non|club)/.test(name) || diet === "N" || diet === "E"
      ? "chicken_sandwich"
      : "veg_sandwich";
  }
  if (/(toast|jam)/.test(name)) return "veg_sandwich";
  if (/(tandoori|tikka|kebab|kabab)/.test(name)) return "tandoori_tikka";
  if (/(chowmin|chowmein|hakka|noodle)/.test(name)) return "chowmin";
  if (/(biriyani|biryani|fried\s*rice|jeera\s*rice|pulao|\brice\b)/.test(name)) {
    return "biryani_rice";
  }
  if (
    /(pakora|french\s*fry|fries|crispy|finger|oil\s*fry|dry\s*chilly|baby\s*corn|mushroom|mashroom|salted\s*kaju|peanut)/.test(
      name
    )
  ) {
    return "pakora_snacks";
  }
  if (
    /(pomfret|parshe|hilsa|elish|prawn|chingri|crab|katla|ruhi|bhetki|vetki|amudi|vola|fish)/.test(
      name
    )
  ) {
    return "coastal_fish";
  }
  if (/(paratha|puri|luchi|roti|naan|kulcha|chapati)/.test(name)) return "paratha_puri";
  if (/(omlet|omelette|egg|poach|bhuja|bhurji)/.test(name)) return "omelette_eggs";
  if (/(chicken|mutton)/.test(name)) return "chicken_curry";
  if (/(dal|paneer|aloo|begun|mix\s*veg|vindi|bhindi|chana|gobi|posto|sabji|choka)/.test(name)) {
    return "paneer_dal";
  }

  if (/mocktail|drink|beverage/.test(cat)) return "mocktail";
  if (/salad|raita|papad/.test(cat)) return "salad_raita";
  if (/snack/.test(cat)) return "pakora_snacks";
  if (/non\s*veg/.test(cat)) return "chicken_curry";
  if (/rice|roti|chowmin/.test(cat)) return "biryani_rice";
  if (/vegetable|dal/.test(cat)) return "paneer_dal";
  if (/breakfast/.test(cat)) return "paratha_puri";

  return "thali";
}

/**
 * Returns a real static/uploaded photo URL when available in public/assets/menu or custom uploaded.
 * Dishes without an explicit photo fall back to dish-specific artwork in CoastalIllustrations.
 */
export function resolveMenuItemPhotoUrl(input: DishPhotoLookupInput): string | null {
  const custom = String(input.photoUrl || "").trim();
  if (custom) return custom;

  const kind = resolveDishIllustrationKind(input);
  if (kind === "gulab_jamun") return "/assets/menu/gulab-jamun.jpg";
  if (kind === "noodles") return "/assets/menu/maggi.jpg";
  if (kind === "chicken_sandwich") return "/assets/menu/chicken-sandwich.jpg";
  return null;
}

const ROOM_ITEM_ID_TO_PATH: Record<string, string> = {
  rit_towel: "/assets/items/towel.jpg",
  rit_soap: "/assets/items/soap.jpg",
  rit_water: "/assets/items/water.jpg",
  rit_pillow: "/assets/items/pillow.jpg",
  rit_blanket: "/assets/items/blanket.jpg",
  rit_dental: "/assets/items/dental.jpg",
  rit_slippers: "/assets/items/slippers.jpg",
  rit_iron: "/assets/items/iron.jpg",
  rit_hairdryer: "/assets/items/hairdryer.jpg",
  rit_shaving: "/assets/items/shaving.jpg"
};

export function resolveRoomItemPhotoUrl(input: RoomItemPhotoLookupInput): string | null {
  const custom = String(input.photoUrl || "").trim();
  if (custom) return custom;

  if (input.id && ROOM_ITEM_ID_TO_PATH[input.id]) {
    return ROOM_ITEM_ID_TO_PATH[input.id];
  }

  const name = String(input.name || "").toLowerCase();
  if (/towel/.test(name)) return "/assets/items/towel.jpg";
  if (/soap|shampoo/.test(name)) return "/assets/items/soap.jpg";
  if (/water|bottle/.test(name)) return "/assets/items/water.jpg";
  if (/pillow/.test(name)) return "/assets/items/pillow.jpg";
  if (/blanket|quilt/.test(name)) return "/assets/items/blanket.jpg";
  if (/tooth|dental|brush/.test(name)) return "/assets/items/dental.jpg";
  if (/slipper/.test(name)) return "/assets/items/slippers.jpg";
  if (/iron/.test(name)) return "/assets/items/iron.jpg";
  if (/hair\s*dryer|dryer/.test(name)) return "/assets/items/hairdryer.jpg";
  if (/shav|razor/.test(name)) return "/assets/items/shaving.jpg";

  return null;
}
