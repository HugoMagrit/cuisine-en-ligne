// Règles de l'appli : recettes (intégrées + personnelles), portions, planning des repas et liste de courses.
//
// Données synchronisées (enregistrements du magasin, voir store.js) :
//   recipe   : recette personnelle { name, cat, prep, cook, rest, servings, ingredients[{q,u,n}], steps[], tip, source, veg }
//   photo    : photo d'une recette, id « ph_<recetteId> » { recipeId, path (fichier dans le stockage Supabase), w, h }
//   fav      : recette favorite, id « fav_<recetteId> » { recipeId }
//   note     : note personnelle sur une recette, id « note_<recetteId> » { recipeId, text }
//   meal     : un créneau du planning, id « meal_<AAAA-MM-JJ>_<midi|soir> » { date, slot, items[{ r, s } | { t }] }
//   shopck   : cases cochées d'une liste de courses, id « shopck_<début>_<fin> » { checked: { clé: true } }
//   shopitem : article ajouté à la main { name, checked, at }

import { RECIPES, RECIPE_MAP, CAT, CATEGORIES } from './catalog.js';
import { addDays, isoDate, parseISO, normalizeLabel, weekStart, today } from './format.js';

export { CATEGORIES, CAT };

export const SLOTS = [
  { id: 'midi', label: 'Midi', icon: 'sun' },
  { id: 'soir', label: 'Soir', icon: 'moon' },
];

// ------------------------------------------------------------------ recettes

/** Toutes les recettes (intégrées puis personnelles), avec leurs infos d'affichage. */
export function allRecipes(store) {
  const mine = store.list('recipe').map(normalizeRecipe);
  return [...RECIPES, ...mine];
}

export function normalizeRecipe(r) {
  return {
    servings: 4, prep: 0, cook: 0, rest: 0, ingredients: [], steps: [], tip: '', cat: 'autre', icon: null,
    ...r, builtin: false, mine: true,
  };
}

export function getRecipe(store, id) {
  if (!id) return null;
  if (RECIPE_MAP[id]) return RECIPE_MAP[id];
  const r = store.get(id);
  return r ? normalizeRecipe(r) : null;
}

export const totalTime = (r) => (r.prep || 0) + (r.cook || 0) + (r.rest || 0);

export const photoOf = (store, recipeId) => {
  const p = store.get(`ph_${recipeId}`);
  return p?.path ? p : null;
};

export const isFav = (store, recipeId) => !!store.get(`fav_${recipeId}`);

export function toggleFav(store, recipeId) {
  const id = `fav_${recipeId}`;
  if (store.get(id)) store.remove(id);
  else store.put('fav', { id, recipeId });
}

export const noteOf = (store, recipeId) => store.get(`note_${recipeId}`)?.text || '';

export function setNote(store, recipeId, text) {
  const id = `note_${recipeId}`;
  const t = String(text || '').trim();
  if (!t) { if (store.get(id)) store.remove(id); return; }
  if (store.get(id)?.text === t) return;
  store.put('note', { id, recipeId, text: t.slice(0, 4000) });
}

export function setPhoto(store, recipeId, photo) {
  const id = `ph_${recipeId}`;
  if (!photo) { if (store.get(id)) store.remove(id); return; }
  store.put('photo', { id, recipeId, path: photo.path, w: photo.w, h: photo.h });
}

/** Lien « Voir des photos du plat » : recherche d'images sur le nom de la recette. */
export const imageSearchUrl = (r) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${r.name} recette`)}`;

/** Recherche et filtres de la liste des recettes. */
export function filterRecipes(store, list, { q = '', cat = 'all', maxTime = 0, veg = false } = {}) {
  const words = normalizeLabel(q).split(' ').filter(Boolean);
  return list.filter((r) => {
    if (cat === 'fav' && !isFav(store, r.id)) return false;
    if (cat === 'mine' && r.builtin) return false;
    if (!['all', 'fav', 'mine'].includes(cat) && r.cat !== cat) return false;
    if (maxTime && totalTime(r) > maxTime) return false;
    if (veg && !r.veg) return false;
    if (words.length) {
      const hay = normalizeLabel(`${r.name} ${CAT[r.cat]?.name || ''} ${r.ingredients.map((i) => i.n).join(' ')}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

// ------------------------------------------------------------------ quantités et portions

const FRACTIONS = [[0.25, '¼'], [0.333, '⅓'], [0.5, '½'], [0.667, '⅔'], [0.75, '¾']];
const PIECE_UNITS = new Set(['', 'gousse', 'tranche', 'boîte', 'sachet', 'brin', 'bouquet', 'pot', 'feuille']);

/** Quantité arrondie de façon lisible selon l'unité. */
export function roundQty(q, u = '') {
  if (q == null || !Number.isFinite(q)) return null;
  if (u === 'g' || u === 'ml') {
    if (q >= 20) return Math.round(q / 5) * 5;
    return Math.max(1, Math.round(q));
  }
  if (u === 'kg' || u === 'l') return Math.round(q * 100) / 100;
  if (u === 'cl') return q >= 10 ? Math.round(q) : Math.round(q * 2) / 2;
  if (PIECE_UNITS.has(u) || u === 'c. à s.' || u === 'c. à c.' || u === 'pincée') {
    if (q >= 10) return Math.round(q);
    return Math.max(0.25, Math.round(q * 4) / 4);
  }
  return Math.round(q * 100) / 100;
}

/** 1.5 -> « 1 ½ », 0.25 -> « ¼ », 120 -> « 120 », 1.25 (kg) -> « 1,25 ». */
export function fmtQty(q, u = '') {
  if (q == null) return '';
  const r = roundQty(q, u);
  const whole = Math.floor(r + 1e-9);
  const frac = r - whole;
  if (frac > 0.01 && !(u === 'kg' || u === 'l')) {
    const f = FRACTIONS.find(([v]) => Math.abs(v - frac) < 0.05);
    if (f) return whole ? `${whole} ${f[1]}` : f[1];
  }
  return String(Math.round(r * 100) / 100).replace('.', ',');
}

/** Ajuste une recette au nombre de portions voulu. */
export function scaleIngredients(r, servings) {
  const k = servings / (r.servings || 4);
  return r.ingredients.map((i) => ({ ...i, q: i.q == null ? null : i.q * k }));
}

/** Texte d'un ingrédient : « 400 g » + « spaghetti ». */
export function ingredientParts(i) {
  if (i.q == null) return { qty: '', name: i.n };
  let { q, u } = i;
  if (u === 'g' && q >= 1000) { q /= 1000; u = 'kg'; }
  if (u === 'ml' && q >= 1000) { q /= 1000; u = 'l'; }
  const qty = fmtQty(q, u);
  const unit = u ? ` ${u}${needsPlural(u, q) ? 's' : ''}` : '';
  return { qty: `${qty}${unit}`, name: i.n };
}

const needsPlural = (u, q) => q >= 2 && ['gousse', 'tranche', 'boîte', 'pincée', 'sachet', 'brin', 'bouquet', 'pot', 'feuille'].includes(u);

/** Lit une quantité tapée : « 1,5 », « 1/2 », « ½ », « 2 1/2 ». */
export function parseQty(input) {
  const s = String(input ?? '').trim().replace(',', '.');
  if (!s) return null;
  const uni = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
  let m = s.match(/^(\d+(?:\.\d+)?)?\s*([¼½¾⅓⅔])$/);
  if (m) return (m[1] ? parseFloat(m[1]) : 0) + uni[m[2]];
  m = s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if (m && Number(m[3])) return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / Number(m[3]);
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 && v < 100000 ? v : null;
}

export const UNITS = ['', 'g', 'kg', 'ml', 'cl', 'l', 'c. à s.', 'c. à c.', 'pincée', 'gousse', 'tranche', 'boîte', 'sachet', 'brin', 'bouquet', 'pot'];

/** Sépare « 200 g de farine » en quantité, unité, nom (saisie rapide dans l'éditeur). */
export function parseIngredientLine(line) {
  let s = String(line || '').trim().replace(/^[-•*]\s*/, '');
  if (!s) return null;
  const m = s.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?\s*[¼½¾⅓⅔]?|[¼½¾⅓⅔])\s*(.*)$/);
  let q = null;
  let rest = s;
  if (m) {
    q = parseQty(m[1].trim());
    rest = m[2];
  }
  let u = '';
  if (q != null) {
    const units = [['c. à s.', /^(c\.?\s*à\s*s\.?|cuill[eè]res?\s*à\s*soupe|cas|càs)(?=\s|$)\s*/i], ['c. à c.', /^(c\.?\s*à\s*c\.?|cuill[eè]res?\s*à\s*caf[ée]|cac|càc)(?=\s|$)\s*/i],
      ['kg', /^kg\b\s*/i], ['g', /^(g|gr|grammes?)\b\s*/i], ['ml', /^ml\b\s*/i], ['cl', /^cl\b\s*/i], ['l', /^(l|litres?)\b\s*/i],
      ['pincée', /^pinc[ée]es?\b\s*/i], ['gousse', /^gousses?\b\s*/i], ['tranche', /^tranches?\b\s*/i], ['boîte', /^bo[iî]tes?\b\s*/i],
      ['sachet', /^sachets?\b\s*/i], ['brin', /^brins?\b\s*/i], ['bouquet', /^bouquets?\b\s*/i], ['pot', /^pots?\b\s*/i]];
    for (const [unit, re] of units) {
      if (re.test(rest)) { u = unit; rest = rest.replace(re, ''); break; }
    }
    rest = rest.replace(/^(de |d'|d’)/i, '');
  }
  return { q, u, n: rest.trim() || s };
}

// ------------------------------------------------------------------ planning

export const mealId = (date, slot) => `meal_${date}_${slot}`;

export function getMeal(store, date, slot) {
  return store.get(mealId(date, slot)) || { date, slot, items: [] };
}

export function setMealItems(store, date, slot, items) {
  const id = mealId(date, slot);
  const clean = (items || []).filter((x) => x && (x.r || (x.t && x.t.trim())));
  if (!clean.length) { if (store.get(id)) store.remove(id); return; }
  store.put('meal', { id, date, slot, items: clean });
}

export function addToMeal(store, date, slot, item) {
  const m = getMeal(store, date, slot);
  setMealItems(store, date, slot, [...(m.items || []), item]);
}

/** Les 7 jours (lundi → dimanche) de la semaine qui contient « iso ». */
export function weekDays(iso) {
  const start = weekStart(iso);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Repas planifiés entre deux dates incluses, triés. */
export function mealsBetween(store, from, to) {
  return store.list('meal').filter((m) => m.date >= from && m.date <= to)
    .sort((a, b) => (a.date === b.date ? (a.slot === 'midi' ? -1 : 1) : a.date < b.date ? -1 : 1));
}

/** Prochains repas (pour l'accueil) : aujourd'hui et les jours suivants. */
export function upcomingMeals(store, days = 3) {
  const t = today();
  return mealsBetween(store, t, addDays(t, days - 1));
}

// ------------------------------------------------------------------ liste de courses

export const AISLES = [
  { id: 'legumes', label: 'Fruits et légumes', icon: 'carrot' },
  { id: 'viande', label: 'Viandes et poissons', icon: 'beef' },
  { id: 'cremerie', label: 'Crèmerie et œufs', icon: 'milk' },
  { id: 'pain', label: 'Boulangerie et pâtes à tarte', icon: 'croissant' },
  { id: 'epicerie', label: 'Épicerie', icon: 'shopping-basket' },
  { id: 'surgeles', label: 'Surgelés', icon: 'snowflake' },
  { id: 'placard', label: 'Placard (à vérifier)', icon: 'archive' },
  { id: 'autre', label: 'Ajouté à la main', icon: 'pencil' },
];

const has = (s, words) => words.some((w) => s.includes(w));

/** Rayon d'un ingrédient, deviné à partir de son nom. */
export function aisleOf(name) {
  const s = normalizeLabel(name);
  if (has(s, ['surgel'])) return 'surgeles';
  if (/^(sel|poivre|sel, poivre)\b/.test(s) || has(s, ['huile', 'cumin', 'curry', 'curcuma', 'paprika', 'garam', 'cannelle', 'muscade', 'origan',
    'piment en poudre', 'piment en flocons', 'piment de cayenne', 'herbes de provence', 'coriandre moulue', 'graines de moutarde', 'levure',
    'vanille', 'sept-epices', 'sumac', 'harissa', 'gros sel', 'bouillon', 'farine', 'sucre', 'cassonade', 'fecule', 'vinaigre', 'sauce soja',
    'sauce poisson', "sauce d'huitre", 'mirin', 'moutarde', 'miel', 'tahini', 'concentre de tomate', 'tamarin', 'graines de sesame', 'cacao', 'rhum', "fleur d'oranger"])) return 'placard';
  if (has(s, ['boite', 'concasse', 'coulis', 'conserve', 'pois chiches', 'haricots rouges', 'haricots noirs', 'mais', 'thon', 'anchois', 'olives',
    'lentilles', 'riz', 'quinoa', 'boulgour', 'pates', 'spaghetti', 'penne', 'linguine', 'trofie', 'nouilles', 'vermicelles', 'chapelure', 'pignons',
    'cacahuetes', 'chocolat', 'pepites', 'lait de coco', "flocons d'avoine", 'pickles', 'cornichons'])) return 'epicerie';
  if (has(s, ['oeuf', 'œuf', 'beurre', 'creme', 'lait', 'yaourt', 'skyr', 'fromage', 'gruyere', 'emmental', 'parmesan', 'pecorino', 'feta', 'cheddar',
    'mozzarella', 'paneer', 'halloumi', 'cottage'])) return 'cremerie';
  if (has(s, ['poulet', 'boeuf', 'bœuf', 'dinde', 'veau', 'agneau', 'porc', 'saumon', 'crevette', 'jambon', 'lardon', 'bacon', 'guanciale',
    'pancetta', 'steak', 'escalope', 'cabillaud', 'poisson'])) return 'viande';
  if (has(s, ['pain', 'tortilla', 'pita', 'pate feuilletee', 'pate brisee', 'naan'])) return 'pain';
  if (has(s, ['oignon', 'echalote', 'ail', 'gingembre', 'champignon', 'tomate', 'poivron', 'courgette', 'carotte', 'citron', 'potimarron',
    'pomme de terre', 'patate', 'laitue', 'salade', 'romaine', 'persil', 'coriandre', 'menthe', 'basilic', 'sauge', 'aneth', 'ciboulette',
    'epinard', 'avocat', 'concombre', 'radis', 'brocoli', 'haricots verts', 'banane', 'pomme', 'piment', 'mangue', 'fruits rouges', 'pousses',
    'herbes', 'laurier', 'cebette', 'courge', 'fenouil', 'citronnelle', 'edamame'])) return 'legumes';
  return 'epicerie';
}

const BASE_UNIT = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], cl: ['ml', 10], ml: ['ml', 1] };

/** Nom simplifié pour regrouper les ingrédients identiques de plusieurs recettes. */
export function ingredientKey(name) {
  return normalizeLabel(String(name).replace(/\(.*?\)/g, ''))
    .replace(/^(des|du|de la|de l'|les|le|la|l')\s+/, '')
    .replace(/\b(frais|fraiche|fraiches)\b/g, '')
    .replace(/s\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Bornes d'une période de courses : « week » (de aujourd'hui à dimanche), « next » (semaine prochaine), « 7d ». */
export function shoppingRange(kind, ref = today()) {
  if (kind === 'next') {
    const start = addDays(weekStart(ref), 7);
    return { from: start, to: addDays(start, 6) };
  }
  if (kind === '7d') return { from: ref, to: addDays(ref, 6) };
  return { from: ref, to: addDays(weekStart(ref), 6) };
}

/**
 * Liste de courses d'une période : ingrédients des recettes planifiées, ajustés aux portions, additionnés
 * quand c'est possible (même nom, unités compatibles) et rangés par rayon.
 */
export function buildShoppingList(store, from, to) {
  const lines = new Map();
  const meals = mealsBetween(store, from, to);
  let dishes = 0;
  for (const m of meals) {
    for (const item of m.items || []) {
      if (!item.r) continue;
      const r = getRecipe(store, item.r);
      if (!r) continue;
      dishes++;
      for (const ing of scaleIngredients(r, item.s || r.servings || 4)) {
        const name = String(ing.n || '').trim();
        if (!name) continue;
        const k0 = ingredientKey(name);
        if (/^eau( glacee| tiede)?$/.test(k0)) continue;
        let q = ing.q;
        let u = ing.u || '';
        if (BASE_UNIT[u] && q != null) { q *= BASE_UNIT[u][1]; u = BASE_UNIT[u][0]; }
        const key = `${k0}|${q == null ? '-' : u}`;
        const cur = lines.get(key);
        const use = { recipe: r.name, date: m.date, slot: m.slot };
        if (cur) {
          if (q != null) cur.q = (cur.q || 0) + q;
          cur.uses.push(use);
        } else {
          lines.set(key, { key, name, q, u, aisle: aisleOf(name), uses: [use] });
        }
      }
    }
  }
  const items = [...lines.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { items, meals: meals.length, dishes };
}

export const shopCheckId = (from, to) => `shopck_${from}_${to}`;

export function getChecked(store, from, to) {
  return store.get(shopCheckId(from, to))?.checked || {};
}

export function setChecked(store, from, to, key, value) {
  const id = shopCheckId(from, to);
  const checked = { ...getChecked(store, from, to) };
  if (value) checked[key] = true;
  else delete checked[key];
  store.put('shopck', { id, from, to, checked });
}

export function resetChecked(store, from, to) {
  const id = shopCheckId(from, to);
  if (store.get(id)) store.remove(id);
}

// ------------------------------------------------------------------ dates

export function fmtWeekLabel(iso) {
  const days = weekDays(iso);
  const a = parseISO(days[0]);
  const b = parseISO(days[6]);
  const m = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${m.format(b)}`
    : `${a.getDate()} ${m.format(a)} – ${b.getDate()} ${m.format(b)}`;
}

const dfDow = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const dfDowLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' });
export const dayShort = (iso) => dfDow.format(parseISO(iso)).replace('.', '');
export const dayLong = (iso) => {
  const s = dfDowLong.format(parseISO(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const dayNum = (iso) => parseISO(iso).getDate();
export { isoDate, today, addDays };

/** Durée lisible : 45 -> « 45 min », 75 -> « 1 h 15 ». */
export function fmtMinutes(min) {
  const m = Math.max(0, Math.round(min || 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}
