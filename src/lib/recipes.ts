import type { DayKey, DayMenu, DishCookingMethod } from './types.ts';

function cloneMethod(method: DishCookingMethod): DishCookingMethod {
  return {
    ...method,
    ingredients: method.ingredients.map((ing) => ({ ...ing })),
    steps: [...method.steps],
  };
}

export const DISH_METHODS: Record<
  'daal' | 'sabziPindi' | 'palakSabzi' | 'pulowChawal' | 'karahi' | 'biryani',
  DishCookingMethod
> = {
  daal: {
    prepTime: '15 mins',
    cookTime: '30 mins',
    difficulty: 'Easy' as const,
    servingsNote: 'Scaled for 5 flatmates (dinner with roti or boiled rice)',
    ingredients: [
      { id: 'daal-1', item: 'Chana & Masoor Daal (mixed lentils)', quantity: '2.5 cups (500g)', category: 'Pantry & Grains' },
      { id: 'daal-2', item: 'Onions (finely chopped)', quantity: '2 medium', category: 'Fresh Produce' },
      { id: 'daal-3', item: 'Tomatoes (chopped)', quantity: '3 medium', category: 'Fresh Produce' },
      { id: 'daal-4', item: 'Garlic cloves (sliced for tarka + paste)', quantity: '8 cloves', category: 'Fresh Produce' },
      { id: 'daal-5', item: 'Ginger (crushed or paste)', quantity: '1.5 tbsp', category: 'Fresh Produce' },
      { id: 'daal-6', item: 'Cooking oil or Desi Ghee', quantity: '1/3 cup', category: 'Spices & Oil' },
      { id: 'daal-7', item: 'Turmeric, Red Chili & Coriander powder', quantity: '1 tsp each', category: 'Spices & Oil' },
      { id: 'daal-8', item: 'Whole Cumin (Zeera) & dried red chilies', quantity: '1.5 tsp + 4 chilies', category: 'Spices & Oil' },
      { id: 'daal-9', item: 'Green chilies & fresh coriander', quantity: '4 chilies + 1/2 bunch', category: 'Fresh Produce' },
      { id: 'daal-10', item: 'Salt & Garam Masala', quantity: '1.5 tsp salt + 1/2 tsp garam masala', category: 'Spices & Oil' },
    ],
    steps: [
      'Rinse the mixed Chana and Masoor daal 3 times until water runs clear, then soak for 20 minutes.',
      'Transfer soaked daal to a pot or pressure cooker with 6 cups water, 1 tsp turmeric, 1 tsp salt, and 1 tbsp oil. Cook until lentils are soft and creamy (10–12 mins after pressure whistle, or 30 mins simmered covered).',
      'In a separate pan, heat half the oil/ghee, sauté chopped onions until golden brown, then add ginger-garlic paste and stir for 1 minute.',
      'Add chopped tomatoes, red chili powder, coriander powder, and cook on medium heat until tomatoes soften and oil separates into a thick masala.',
      'Pour the cooked daal into the masala, adjust consistency with warm water, add slit green chilies and garam masala, and simmer gently for 6–8 minutes.',
      'Prepare the tarka: heat remaining 3 tbsp ghee/oil in a small tadka pan, sizzle sliced garlic until light golden, add whole cumin seeds and dried red chilies for 10 seconds, then pour immediately over the daal. Garnish with fresh coriander and serve hot with rotis.',
    ],
    cookTips: 'Mash 2 ladles of cooked lentils against the pot wall for a rich restaurant-style texture before pouring the garlic tarka. Wash the pressure cooker lid and tarka pan immediately after plating.',
  },

  sabziPindi: {
    prepTime: '20 mins',
    cookTime: '25 mins',
    difficulty: 'Easy' as const,
    servingsNote: 'Scaled for 5 flatmates (Pindi-style Bhindi / seasonal dry sabzi)',
    ingredients: [
      { id: 'pindi-1', item: 'Fresh Bhindi / Ladyfinger (or seasonal Pindi Sabzi)', quantity: '1.25 kg', category: 'Fresh Produce' },
      { id: 'pindi-2', item: 'Red Onions (half diced, half thickly sliced)', quantity: '4 medium', category: 'Fresh Produce' },
      { id: 'pindi-3', item: 'Firm Tomatoes (deseeded & diced)', quantity: '3 medium', category: 'Fresh Produce' },
      { id: 'pindi-4', item: 'Green Chilies (slit & chopped)', quantity: '5 chilies', category: 'Fresh Produce' },
      { id: 'pindi-5', item: 'Ginger-Garlic paste', quantity: '1 tbsp', category: 'Fresh Produce' },
      { id: 'pindi-6', item: 'Cooking oil', quantity: '1/2 cup', category: 'Spices & Oil' },
      { id: 'pindi-7', item: 'Cumin seeds (Zeera) & Crushed Coriander', quantity: '1.5 tsp + 1 tbsp', category: 'Spices & Oil' },
      { id: 'pindi-8', item: 'Turmeric, Red Chili flakes & Salt', quantity: '1/2 tsp turmeric, 1 tsp chili, 1.5 tsp salt', category: 'Spices & Oil' },
      { id: 'pindi-9', item: 'Lemon juice or Amchoor (dry mango powder)', quantity: '1 tbsp', category: 'Spices & Oil' },
    ],
    steps: [
      'Wash the bhindi thoroughly, spread on a clean kitchen towel to dry completely (zero moisture prevents sliminess), then trim ends and slice into 1-inch pieces.',
      'Heat 4 tbsp oil in a wide karahi on medium-high heat and shallow-fry the bhindi for 6–7 minutes until lightly blistered at the edges and crisp-tender. Remove to a tray.',
      'In the remaining oil, crackle cumin seeds and sauté the chopped half of the onions for 4 minutes until translucent and lightly golden.',
      'Stir in ginger-garlic paste, diced tomatoes, turmeric, red chili flakes, crushed coriander, and salt. Cook 5 minutes until tomatoes break down cleanly.',
      'Fold the fried bhindi, remaining thick onion petals, and slit green chilies into the masala gently so the pieces stay intact.',
      'Sprinkle lemon juice or amchoor, cover on very low heat for 5 minutes (dum), then garnish with fresh coriander and serve with chapati/roti.',
    ],
    cookTips: 'Never cover bhindi while frying on high heat and always keep salt toward the tomato masala stage so the sabzi stays crisp rather than soggy.',
  },

  palakSabzi: {
    prepTime: '20 mins',
    cookTime: '30 mins',
    difficulty: 'Easy' as const,
    servingsNote: 'Scaled for 5 flatmates (Desi Palak Aloo Sabzi)',
    ingredients: [
      { id: 'palak-1', item: 'Fresh Spinach (Palak), stems trimmed & washed', quantity: '2 large bunches (1.2 kg)', category: 'Fresh Produce' },
      { id: 'palak-2', item: 'Potatoes (peeled & cubed)', quantity: '4 medium (500g)', category: 'Fresh Produce' },
      { id: 'palak-3', item: 'Onions (finely sliced)', quantity: '2 medium', category: 'Fresh Produce' },
      { id: 'palak-4', item: 'Tomatoes (chopped)', quantity: '3 medium', category: 'Fresh Produce' },
      { id: 'palak-5', item: 'Fresh Garlic & Ginger (minced)', quantity: '1.5 tbsp each', category: 'Fresh Produce' },
      { id: 'palak-6', item: 'Cooking oil or butter/ghee', quantity: '1/3 cup', category: 'Spices & Oil' },
      { id: 'palak-7', item: 'Cumin seeds, Red Chili powder & Turmeric', quantity: '1 tsp cumin, 1 tsp chili, 1/2 tsp turmeric', category: 'Spices & Oil' },
      { id: 'palak-8', item: 'Methi (dried fenugreek leaves) & Green Chilies', quantity: '1 tbsp kasuri methi + 4 chilies', category: 'Spices & Oil' },
      { id: 'palak-9', item: 'Salt & Garam Masala', quantity: '1.5 tsp salt + 1/2 tsp garam masala', category: 'Spices & Oil' },
    ],
    steps: [
      'Wash spinach leaves thoroughly in 3 bowls of water to remove every grain of grit, then roughly chop.',
      'Blanch chopped spinach with 2 green chilies in boiling water for 3 minutes, drain, and coarsely chop or pulse briefly (keep a rustic leafy texture rather than a thin puree).',
      'Heat oil/ghee in a pot, add cumin seeds and sliced onions, and sauté for 6 minutes until golden.',
      'Add minced garlic and ginger, stir 1 minute, then add tomatoes, turmeric, red chili powder, and salt. Cook until oil separates.',
      'Toss in cubed potatoes and sauté for 5 minutes until coated in masala; add 1/3 cup water and simmer covered for 8 minutes until potatoes are 80% tender.',
      'Fold in the spinach and crushed kasuri methi, cover and cook on medium-low for 8–10 minutes until potatoes are tender and oil rises along the edges. Finish with garam masala.',
    ],
    cookTips: 'Add a small knob of butter or 1 tbsp desi ghee at the very end for rich dhabha-style Palak aroma.',
  },

  pulowChawal: {
    prepTime: '30 mins (includes rice soaking)',
    cookTime: '30 mins',
    difficulty: 'Medium' as const,
    servingsNote: 'Scaled for 5 flatmates (Aromatic Flat Pulao with Yakhni Spices)',
    ingredients: [
      { id: 'pulow-1', item: 'Aged Basmati Rice (washed & soaked 30 mins)', quantity: '3.5 cups (700g)', category: 'Pantry & Grains' },
      { id: 'pulow-2', item: 'Chicken or Mixed Peas & Potatoes (optional protein/veg)', quantity: '750g chicken or 500g matar-aloo', category: 'Meat & Dairy' },
      { id: 'pulow-3', item: 'Onions (thinly sliced for golden base)', quantity: '3 large', category: 'Fresh Produce' },
      { id: 'pulow-4', item: 'Tomatoes & Yogurt (whisked)', quantity: '2 tomatoes + 1/2 cup yogurt', category: 'Meat & Dairy' },
      { id: 'pulow-5', item: 'Ginger-Garlic paste & Whole Green Chilies', quantity: '2 tbsp paste + 6 chilies', category: 'Fresh Produce' },
      { id: 'pulow-6', item: 'Whole Garam Masala (Zeera, cloves, bay leaf, black cardamom, cinnamon)', quantity: '1 tbsp mixed whole spices', category: 'Spices & Oil' },
      { id: 'pulow-7', item: 'Fennel seeds (Saunf) & Whole Coriander (crushed)', quantity: '1 tsp each', category: 'Spices & Oil' },
      { id: 'pulow-8', item: 'Cooking oil & Salt', quantity: '1/2 cup oil + 2.5 tsp salt', category: 'Spices & Oil' },
    ],
    steps: [
      'Wash aged Basmati rice gently 3 times until water is clear, then soak in cool water for 30 minutes before draining.',
      'Heat oil in a large heavy-bottomed degchi/pot, add whole garam masala, and fry thinly sliced onions on medium heat for 10–12 minutes until deep golden brown (this gives pulao its signature color).',
      'Splash 2 tbsp water to release onion color, stir in ginger-garlic paste, crushed saunf-coriander, chicken/peas-potatoes, tomatoes, yogurt, and salt. Cook on medium-high for 8 minutes.',
      'Pour in 5.5 cups hot water (roughly 1.5x rice volume), add whole green chilies, taste broth to ensure it is slightly briskly salted, and bring to a rolling boil.',
      'Gently slide in the drained Basmati rice and stir once lightly. Boil uncovered on medium-high until water drops just to rice surface and tiny steam holes appear.',
      'Wrap the pot lid in a clean kitchen cloth, seal tightly, and steam on lowest flame (dum) for 12–15 minutes. Rest 5 minutes off heat before fluffing from the sides with a flat spatula. Serve with raita.',
    ],
    cookTips: 'Never stir vigorously after adding soaked Basmati rice or the grains will snap—use a flat slotted spoon along the edges.',
  },

  karahi: {
    prepTime: '15 mins',
    cookTime: '35 mins',
    difficulty: 'Medium' as const,
    servingsNote: 'Weekend Special — Scaled for 5 flatmates (Lunch & Dinner batches)',
    ingredients: [
      { id: 'karahi-1', item: 'Chicken (curry cut, bone-in)', quantity: '1.5 kg', category: 'Meat & Dairy' },
      { id: 'karahi-2', item: 'Ripe Red Tomatoes (halved)', quantity: '750g (6–7 large)', category: 'Fresh Produce' },
      { id: 'karahi-3', item: 'Garlic & Ginger (paste + thin juliennes)', quantity: '2 tbsp paste + 2-inch ginger juliennes', category: 'Fresh Produce' },
      { id: 'karahi-4', item: 'Cooking oil (plus 1 tbsp butter finish)', quantity: '1/2 cup oil + 1 tbsp butter', category: 'Spices & Oil' },
      { id: 'karahi-5', item: 'Crushed Black Peppercorns & Crushed Red Chilies', quantity: '1.5 tsp black pepper + 1 tsp chili flakes', category: 'Spices & Oil' },
      { id: 'karahi-6', item: 'Roasted Cumin & Coriander (coarsely crushed)', quantity: '1 tbsp each', category: 'Spices & Oil' },
      { id: 'karahi-7', item: 'Whisked Yogurt (optional thick gravy)', quantity: '1/3 cup', category: 'Meat & Dairy' },
      { id: 'karahi-8', item: 'Fresh Green Chilies, Coriander & Salt', quantity: '6 chilies + 1/2 bunch + 1.5 tsp salt', category: 'Fresh Produce' },
    ],
    steps: [
      'Heat oil in a wide wok/karahi on high flame. Add chicken pieces and salt; stir-fry vigorously for 7–8 minutes until chicken turns opaque and lightly golden at the edges.',
      'Stir in garlic and ginger paste, fry 2 minutes until raw aroma disappears, then arrange halved tomatoes cut-side down over the chicken.',
      'Cover tightly with a lid and cook on medium heat for 8 minutes until tomato skins loosen cleanly.',
      'Use tongs to pull off and discard the tomato skins, then crush the softened tomatoes into the pan juices on high flame.',
      'Add crushed red chili flakes, roasted crushed coriander, and cumin. Stir-fry (bhunai) on high heat for 6–8 minutes—folding in whisked yogurt slowly if using—until thick glossy masala clings to the chicken and oil separates.',
      'Turn flame low, finish with freshly cracked black pepper, half the green chilies, ginger juliennes, and butter. Toss 1 minute, garnish with fresh coriander, and serve straight from the karahi with naan.',
    ],
    cookTips: 'High heat + wide wok evaporation is the secret to real Karahi flavor—never add extra water once tomatoes release their juice.',
  },

  biryani: {
    prepTime: '35 mins',
    cookTime: '45 mins',
    difficulty: 'Medium' as const,
    servingsNote: 'Sunday Weekend Feast — Scaled for 5 flatmates (Lunch & Dinner)',
    ingredients: [
      { id: 'biryani-1', item: 'Extra-Long Sella or Aged Basmati Rice', quantity: '4 cups (800g)', category: 'Pantry & Grains' },
      { id: 'biryani-2', item: 'Chicken (biryani cut) + Optional Potatoes', quantity: '1.5 kg chicken + 2 halved potatoes', category: 'Meat & Dairy' },
      { id: 'biryani-3', item: 'Onions (finely sliced for crispy birista)', quantity: '4 large', category: 'Fresh Produce' },
      { id: 'biryani-4', item: 'Tomatoes & Thick Yogurt', quantity: '4 tomatoes + 1 cup yogurt', category: 'Meat & Dairy' },
      { id: 'biryani-5', item: 'Ginger-Garlic paste & Fresh Mint + Coriander', quantity: '2.5 tbsp paste + 1 bunch mint/coriander', category: 'Fresh Produce' },
      { id: 'biryani-6', item: 'Biryani Masala + Whole Spices + Aloo Bukhara (dried plums)', quantity: '3 tbsp masala + 6 plums + bay leaves', category: 'Spices & Oil' },
      { id: 'biryani-7', item: 'Saffron or Zarda color dissolved in warm milk', quantity: '1/4 tsp in 1/3 cup warm milk', category: 'Spices & Oil' },
      { id: 'biryani-8', item: 'Cooking oil, Kewra water (optional) & Salt', quantity: '3/4 cup oil + 3 tbsp salt (for rice boil)', category: 'Spices & Oil' },
    ],
    steps: [
      'Soak washed rice for 30–40 minutes. Fry thinly sliced onions in 3/4 cup oil until crisp and golden brown; drain half on paper towels for layering.',
      'Into the pot with remaining onions and oil, add ginger-garlic paste and chicken; sear on medium-high for 5 minutes.',
      'Mix in tomatoes, yogurt, biryani masala, dried plums (aloo bukhara), and 1.5 tsp salt. Cover and simmer 15 minutes until chicken is tender and rich thick korma oil floats on top.',
      'Boil 3 liters of water with 3 tbsp salt, bay leaves, cloves, star anise, and 1 tbsp oil. Boil soaked rice for 5–6 minutes until 75% cooked (grain breaks cleanly with a slight firm core), then drain completely.',
      'In a heavy pot, layer half the rice, spread the hot chicken korma, scatter chopped mint, coriander, green chilies, and crispy fried onions, then top with remaining rice.',
      'Drizzle saffron/zarda milk and 2 tbsp korma oil over top rice, seal tightly with foil or cloth-wrapped lid, and place over a heated flat tawa on lowest flame for 15 minutes (dum).',
      'Let rest 5 minutes after turning off heat, then gently lift from the bottom to keep white, yellow, and spiced grains distinct. Serve with cucumber-mint raita.',
    ],
    cookTips: 'Boiling rice on a heavy rolling boil and draining promptly at 75% doneness guarantees fluffy separated grains after dum.',
  },
};

export const DEFAULT_DAY_RECIPE: Record<DayKey, DishCookingMethod> = {
  mon: DISH_METHODS.daal,
  tue: DISH_METHODS.sabziPindi,
  wed: DISH_METHODS.palakSabzi,
  thu: DISH_METHODS.daal,
  fri: DISH_METHODS.pulowChawal,
  sat: DISH_METHODS.karahi,
  sun: DISH_METHODS.biryani,
};

export function getDefaultMethodForDish(
  dishName: string,
  dayKey: DayKey,
): DishCookingMethod {
  const text = dishName.toLowerCase();
  if (text.includes('biryani')) return cloneMethod(DISH_METHODS.biryani);
  if (text.includes('karahi')) return cloneMethod(DISH_METHODS.karahi);
  if (text.includes('pulow') || text.includes('pulao') || text.includes('chawal')) {
    return cloneMethod(DISH_METHODS.pulowChawal);
  }
  if (text.includes('palak')) return cloneMethod(DISH_METHODS.palakSabzi);
  if (text.includes('pindi') || text.includes('bhindi') || text.includes('sabzi')) {
    return cloneMethod(DISH_METHODS.sabziPindi);
  }
  if (text.includes('daal') || text.includes('dal') || text.includes('lentil')) {
    return cloneMethod(DISH_METHODS.daal);
  }

  // If user entered a completely custom dish name not matching any curated dish,
  // check if dayKey default dish matches or provide a clean structured recipe template.
  const trimmed = dishName.trim();
  const knownDefaultNames = ['daal', 'sabzi pindi', 'palak sabzi', 'pulow chawal', 'karahi', 'biryani'];
  if (!trimmed || knownDefaultNames.some((n) => text.includes(n))) {
    return cloneMethod(DEFAULT_DAY_RECIPE[dayKey] ?? DISH_METHODS.daal);
  }

  return {
    prepTime: '15 mins',
    cookTime: '30 mins',
    difficulty: 'Easy',
    servingsNote: 'Scaled for 5 flatmates',
    ingredients: [
      { id: 'custom-1', item: `${trimmed} main ingredient`, quantity: '1 kg', category: 'Fresh Produce' },
      { id: 'custom-2', item: 'Onions & Tomatoes', quantity: '2 onions + 3 tomatoes', category: 'Fresh Produce' },
      { id: 'custom-3', item: 'Ginger-Garlic paste', quantity: '1.5 tbsp', category: 'Fresh Produce' },
      { id: 'custom-4', item: 'Cooking oil, Salt & Flat Spice Mix', quantity: '1/3 cup oil + spices', category: 'Spices & Oil' },
    ],
    steps: [
      `Wash, prep, and portion ${trimmed} ingredients cleanly for the flat.`,
      'Heat oil in a medium pot, sauté sliced onions until golden, and add ginger-garlic paste.',
      'Add chopped tomatoes and house spices; cook until masala thickens and oil separates.',
      `Add ${trimmed} main ingredients, simmer covered until tender, garnish with fresh coriander, and clean prep surfaces.`,
    ],
    cookTips: `Click "Edit Method" to save your flat's exact ${trimmed} products and steps.`,
  };
}

export function resolveDishMethod(
  menu: Pick<DayMenu, 'day' | 'lunch' | 'dinner' | 'method'>,
): DishCookingMethod {
  if (
    menu.method &&
    Array.isArray(menu.method.ingredients) &&
    Array.isArray(menu.method.steps) &&
    (menu.method.ingredients.length > 0 || menu.method.steps.length > 0)
  ) {
    return menu.method;
  }
  const primaryDish =
    menu.dinner && menu.dinner !== 'Not set' ? menu.dinner : menu.lunch;
  return getDefaultMethodForDish(primaryDish, menu.day);
}

export function formatMethodForWhatsApp(params: {
  dishTitle: string;
  weekdayName?: string;
  method: DishCookingMethod;
}): string {
  const { dishTitle, weekdayName, method } = params;
  const header = weekdayName
    ? `*${dishTitle} — ${weekdayName} Cooking Method*`
    : `*${dishTitle} — Cooking Method*`;

  const meta = `Prep: ${method.prepTime} | Cook: ${method.cookTime} | ${method.servingsNote}`;
  const products = method.ingredients
    .map((ing) => `• ${ing.item}: ${ing.quantity}`)
    .join('\n');
  const steps = method.steps
    .map((step, i) => `${i + 1}. ${step}`)
    .join('\n');
  const tip = method.cookTips ? `\n\n_Tip: ${method.cookTips}_` : '';

  return `${header}\n${meta}\n\n*Required Products:*\n${products}\n\n*Cooking Method:*\n${steps}${tip}`;
}
