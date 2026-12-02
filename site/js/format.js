// Formatage (français) : charges, durées, chronomètres et dates.
// Les dates sont des chaînes « AAAA-MM-JJ » (date locale, sans fuseau horaire) et les mois « AAAA-MM ».

const NBSP = ' ';
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

// L'espace fine insécable (U+202F) d'Intl n'existe pas dans la police : on la remplace.
const fix = (s) => s.replace(/[  ]/g, NBSP);
const pad = (n) => String(n).padStart(2, '0');

/** Charge en kg : 42.5 -> « 42,5 kg » ; null -> « – ». */
export function fmtKg(kg, unit = true) {
  if (kg == null || !Number.isFinite(kg)) return '–';
  const s = fix(nf1.format(Math.round(kg * 100) / 100));
  return unit ? `${s}${NBSP}kg` : s;
}

/** Grand nombre (tonnage) : 12480 -> « 12,5 t » ; 840 -> « 840 kg ». */
export function fmtTonnage(kg) {
  if (!kg) return `0${NBSP}kg`;
  if (kg >= 1000) return `${fix(nf1.format(kg / 1000))}${NBSP}t`;
  return `${fix(nf0.format(kg))}${NBSP}kg`;
}

export const fmtInt = (n) => fix(nf0.format(n || 0));

/** Lit une charge tapée : « 42,5 », « 42.5 », « 40 kg ». Renvoie un nombre ou null. */
export function parseKg(input) {
  if (input == null) return null;
  const s = String(input).trim().replace(/kg/i, '').replace(/[\s  ]/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d{0,4}(\.\d{0,3})?$/.test(s)) return null;
  const v = parseFloat(s);
  return Number.isFinite(v) && v >= 0 && v <= 2000 ? Math.round(v * 1000) / 1000 : null;
}

/** Chronomètre : 75 -> « 1:15 » ; 3725 -> « 1:02:05 ». */
export function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

/** Durée lisible : 45 -> « 45 s » ; 90 -> « 1 min 30 » ; 3900 -> « 1 h 05 ». */
export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s}${NBSP}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h}${NBSP}h${NBSP}${pad(m)}`;
  return r ? `${m}${NBSP}min${NBSP}${pad(r)}` : `${m}${NBSP}min`;
}

/** Repos court : 90 -> « 1:30 », 45 -> « 45 s », 120 -> « 2 min ». */
export function fmtRest(sec) {
  const s = Math.round(sec || 0);
  if (s < 60) return `${s}${NBSP}s`;
  return s % 60 ? fmtClock(s) : `${s / 60}${NBSP}min`;
}

/** Pluriel simple : plural(3, 'série') -> « 3 séries ». */
export const plural = (n, word, pl = `${word}s`) => `${fmtInt(n)}${NBSP}${n > 1 ? pl : word}`;

// ------------------------------------------------------------------- dates

export function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const today = () => isoDate(new Date());
export const monthOf = (iso) => iso.slice(0, 7);
export const thisMonth = () => monthOf(today());

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export function addMonths(key, n) {
  let [y, m] = key.split('-').map(Number);
  m += n;
  y += Math.floor((m - 1) / 12);
  m = (((m - 1) % 12) + 12) % 12 + 1;
  return `${y}-${pad(m)}`;
}

export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Jour « day » du mois « key », ramené au dernier jour si le mois est plus court (31 -> 30 / 28). */
export const dayInMonth = (key, day) => `${key}-${pad(Math.max(1, Math.min(day, daysInMonth(key))))}`;

/** Liste des mois de a à b inclus (« AAAA-MM »). */
export function monthRange(a, b) {
  const out = [];
  for (let m = a; m <= b && out.length < 1200; m = addMonths(m, 1)) out.push(m);
  return out;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dfMonthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const dfMonth = new Intl.DateTimeFormat('fr-FR', { month: 'long' });
const dfMonthShort = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const dfDayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dfDayLongYear = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dfDayShort = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dfDayShortYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const dfFull = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** « 2026-11 » -> « Novembre 2026 » (ou « Novembre » si year=false). */
export function fmtMonth(key, { year = true } = {}) {
  const d = parseISO(`${key}-01`);
  return capitalize((year ? dfMonthYear : dfMonth).format(d));
}

/** « 2026-11 » -> « nov. » ; avec initial=true -> « N ». */
export function fmtMonthShort(key, { initial = false, withYear = false } = {}) {
  const d = parseISO(`${key}-01`);
  if (initial) return dfMonth.format(d).charAt(0).toUpperCase();
  const s = dfMonthShort.format(d);
  return withYear ? `${s} ${key.slice(2, 4)}` : s;
}

/** « Samedi 15 novembre » (l'année est ajoutée si ce n'est pas l'année en cours). */
export function fmtDayLong(iso) {
  const d = parseISO(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return capitalize((sameYear ? dfDayLong : dfDayLongYear).format(d));
}

/** « 15 nov. » (+ année si différente de l'année en cours). */
export function fmtDayShort(iso) {
  const d = parseISO(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return fix((sameYear ? dfDayShort : dfDayShortYear).format(d));
}

/** « 15 novembre 2026 » */
export const fmtDateFull = (iso) => fix(dfFull.format(parseISO(iso)));

/** « Aujourd'hui », « Hier », « Demain » ou « 15 nov. ». */
export function fmtRelativeDay(iso) {
  const t = today();
  if (iso === t) return "Aujourd'hui";
  if (iso === addDays(t, -1)) return 'Hier';
  if (iso === addDays(t, 1)) return 'Demain';
  return fmtDayShort(iso);
}

/** Heure courte d'un horodatage (ms) : « 14:32 », ou « 15 nov., 14:32 » si ce n'est pas aujourd'hui. */
export function fmtTimestamp(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return isoDate(d) === today() ? hm : `${fmtDayShort(isoDate(d))}, ${hm}`;
}

/** Normalise un libellé pour les comparaisons (minuscules, sans accents ni espaces superflus). */
export function normalizeLabel(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

/** Lundi de la semaine d'une date ISO. */
export function weekStart(iso) {
  const d = parseISO(iso);
  const dow = (d.getDay() + 6) % 7; // lundi = 0
  d.setDate(d.getDate() - dow);
  return isoDate(d);
}
