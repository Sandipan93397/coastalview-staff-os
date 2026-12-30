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
const MENU_PHOTO_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/minareal|mineral|\bwater\b/, "/assets/items/water.jpg"],
  [/hookah|hookha/, "/assets/menu/hookah.jpg"],
  [/veg[\s.]*(?:thali|tahli)/, "/assets/menu/thali-veg.jpg"],
  [/\b(?:thali|tahli)\b/, "/assets/menu/thali.jpg"],
  [/golab\s*jamun|gulab\s*jamun|\bsweet\b/, "/assets/menu/gulab-jamun.jpg"],
  [/chutney|chatni/, "/assets/menu/chutney.jpg"],
  [/papad/, "/assets/menu/papad.jpg"],
  [/raita/, "/assets/menu/raita.jpg"],
  [/maggi/, "/assets/menu/maggi.jpg"],
  [/chowmin|chowmein|cowmin|noodles/, "/assets/menu/chowmin.jpg"],
  [/biriyani|biryani/, "/assets/menu/biryani.jpg"],
  [/fried\s*rice/, "/assets/menu/fried-rice.jpg"],
  [/\brice\b/, "/assets/menu/steamed-rice.jpg"],
  [/paratha/, "/assets/menu/paratha.jpg"],
  [/puri/, "/assets/menu/puri-sabji.jpg"],
  [/roti/, "/assets/menu/roti.jpg"],
  [/bread\s*om/, "/assets/menu/omelette.jpg"],
  [/veg[\s.]*sandwich|\btoast\b/, "/assets/menu/veg-sandwich.jpg"],
  [/sandwich/, "/assets/menu/chicken-sandwich.jpg"],
  [/green\s*tea/, "/assets/menu/green-tea.jpg"],
  [/black\s*tea/, "/assets/menu/black-tea.jpg"],
  [/\btea\b|chai/, "/assets/menu/chai.jpg"],
  [/coffee/, "/assets/menu/coffee.jpg"],
  [/mojito|green\s*apple/, "/assets/menu/mojito.jpg"],
  [/blue\s*lagoon/, "/assets/menu/blue-lagoon.jpg"],
  [/mengo|mango|pineapple/, "/assets/menu/mango-drink.jpg"],
  [/orange/, "/assets/menu/orange-drink.jpg"],
  [/limbu|lime\s*soda|\bsoda\b|masala\s*cold/, "/assets/menu/lime-soda.jpg"],
  [/cold\s*drink|colddrink/, "/assets/menu/orange-drink.jpg"],
  [/ghugni/, "/assets/menu/ghugni.jpg"],
  [/jhal\s*muri|jhalmuri/, "/assets/menu/jhalmuri.jpg"],
  [/salted\s*kaju|kaju|cashew/, "/assets/menu/cashew.jpg"],
  [/peanut\s*salad|salad/, "/assets/menu/green-salad.jpg"],
  [/jhuri|french\s*fr/, "/assets/menu/french-fries.jpg"],
  [/tandoori/, "/assets/menu/tandoori-chicken.jpg"],
  [/tikka/, "/assets/menu/chicken-tikka.jpg"],
  [/manchurian/, "/assets/menu/chicken-manchurian.jpg"],
  [/paneer.*chill|chill.*paneer/, "/assets/menu/paneer-tikka.jpg"],
  [/chilli\s*chicken|chilly\s*chicken|baby\s*corn\s*chill|mashroom\s*chill|mushroom\s*chill/, "/assets/menu/chilli-chicken.jpg"],
  [/chicken\s*pakora|crispy\s*chicken|chicken\s*oil\s*fry/, "/assets/menu/crispy-chicken.jpg"],
  [/pakora|pakoda/, "/assets/menu/pakora.jpg"],
  [/fish\s*finger|amudi\s*fish\s*fry|vola\s*fish\s*fry|pomfret.*fry|pomfreat.*fry|katla.*fry|ruhi.*fry|fish\s*fry/, "/assets/menu/fish-finger.jpg"],
  [/egg\s*boiled|boiled\s*egg/, "/assets/menu/boiled-egg.jpg"],
  [/poach/, "/assets/menu/poached-egg.jpg"],
  [/bhuja|bhurji|scrambled/, "/assets/menu/scrambled-egg.jpg"],
  [/omlet|omelette/, "/assets/menu/omelette.jpg"],
  [/egg\s*tadka/, "/assets/menu/dal-tadka.jpg"],
  [/\begg\b/, "/assets/menu/egg-curry.jpg"],
  [/crab/, "/assets/menu/crab-masala.jpg"],
  [/prawn|chingri/, "/assets/menu/prawn-curry.jpg"],
  [/mutton/, "/assets/menu/mutton-kasa.jpg"],
  [/hilsa|elish|ilish|sorshe|vapa/, "/assets/menu/ilish-sorshe.jpg"],
  [/pomfret|pomfreat|parshe|bhetki|katla|ruhi|\bfish\b/, "/assets/menu/fish-curry.jpg"],
  [/chicken|murgi/, "/assets/menu/chicken-curry.jpg"],
  [/paneer/, "/assets/menu/matar-paneer.jpg"],
  [/vindi|bhindi/, "/assets/menu/bhindi.jpg"],
  [/chana|mushroom|mashroom/, "/assets/menu/chana-masala.jpg"],
  [/aloo\s*gobi|mix\s*veg|boiled\s*veg/, "/assets/menu/aloo-gobi.jpg"],
  [/aloo|begun/, "/assets/menu/aloo-dom.jpg"],
  [/\bdal\b|tadka/, "/assets/menu/dal-tadka.jpg"]
];

export function resolveMenuItemPhotoUrl(input: DishPhotoLookupInput): string | null {
  const custom = String(input.photoUrl || "").trim();
  if (custom) return custom;

  const name = String(input.name || "").trim().toLowerCase();
  const category = String(input.categoryName || "").trim().toLowerCase();
  const diet = String(input.diet || "").trim().toUpperCase();

  for (const [pattern, url] of MENU_PHOTO_RULES) {
    if (pattern.test(name)) {
      return url;
    }
  }

  if (/mocktail|drink|beverage/.test(category)) return "/assets/menu/lime-soda.jpg";
  if (/thali|tahli/.test(category)) return diet === "V" ? "/assets/menu/thali-veg.jpg" : "/assets/menu/thali.jpg";
  if (/salad|raita|papad/.test(category)) return "/assets/menu/green-salad.jpg";
  if (/rice|roti|chowmin/.test(category)) return "/assets/menu/steamed-rice.jpg";
  if (/snack/.test(category)) return "/assets/menu/pakora.jpg";
  if (/breakfast/.test(category)) return "/assets/menu/puri-sabji.jpg";
  if (/non[\s-]*veg/.test(category)) return "/assets/menu/chicken-curry.jpg";
  if (/veg|dal/.test(category)) return "/assets/menu/aloo-gobi.jpg";

  if (diet === "E") return "/assets/menu/egg-curry.jpg";
  if (diet === "N") return "/assets/menu/chicken-curry.jpg";
  return "/assets/menu/thali-veg.jpg";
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
