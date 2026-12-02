// État global : session (compte), salles, salle ouverte (magasin + synchro), préférences de l'appareil.

import { Store, randomId } from './store.js';
import { SyncEngine } from './sync.js';
import * as cloud from './cloud.js';

const LS_PREFS = 'cuisine.prefs';
const LS_DEVICE = 'cuisine.device';
const roomKey = (id) => `cuisine.room.${id}`;

function lsGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export const app = {
  deviceId: null,
  session: null,
  user: null,
  rooms: [],
  room: null, // salle ouverte { id, name, role, invite_code, members }
  store: new Store('init'),
  sync: new SyncEngine(new Store('init'), null),
  prefs: { theme: 'auto', keepAwake: true, roomId: null },
  ui: { openSheet() {}, closeSheet() {}, toast() {}, navigate() {} },
};

// ------------------------------------------------------------------ changements (compte, salles)

const listeners = new Set();
export const onAppChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => { for (const fn of [...listeners]) fn(); };

export function setPrefs(patch) {
  app.prefs = { ...app.prefs, ...patch };
  lsSet(LS_PREFS, app.prefs);
  if ('theme' in patch) applyTheme();
}

// ------------------------------------------------------------------ thème

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
export function resolvedTheme() {
  const t = app.prefs.theme || 'auto';
  if (t === 'light' || t === 'dark') return t;
  return darkQuery?.matches ? 'dark' : 'light';
}
export function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || (t === 'dark' ? '#141110' : '#f2f1ef'));
}
darkQuery?.addEventListener?.('change', () => applyTheme());

// ------------------------------------------------------------------ salle ouverte

let saveTimer = null;
let unsubSave = null;

function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (app.room && app.store) {
    if (!lsSet(roomKey(app.room.id), app.store.snapshot())) {
      // Stockage du navigateur plein : on garde seulement les métadonnées, tout sera relu depuis le serveur.
      lsSet(roomKey(app.room.id), { records: [], dirty: [], meta: {} });
    }
  }
}

export function closeRoom() {
  if (saveTimer) flush();
  unsubSave?.();
  unsubSave = null;
  app.sync?.stop();
  app.room = null;
}

export function openRoom(room) {
  closeRoom();
  const store = new Store(app.deviceId);
  const saved = lsGet(roomKey(room.id), null);
  if (saved) store.load(saved);
  app.store = store;
  app.room = room;
  app.sync = new SyncEngine(store, cloud.makeTransport(room.id));
  unsubSave = store.subscribe(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 300);
    if (store.dirty.size > 0) app.sync.schedule(700);
  });
  app.sync.subscribe((st) => {
    if (st.status === 'forbidden') {
      app.ui.toast({ message: `Tu ne fais plus partie de « ${room.name} ».`, kind: 'warn', icon: 'circle-alert' });
      forgetRoom(room.id);
      refreshRooms();
    }
  });
  setPrefs({ roomId: room.id });
  app.sync.sync();
  emit();
}

export function forgetRoom(id) {
  try { localStorage.removeItem(roomKey(id)); } catch { /* rien */ }
  if (app.room?.id === id) closeRoom();
}

/** Relit la liste des salles et rouvre la salle courante (ou la première). */
export async function refreshRooms({ select } = {}) {
  if (!app.session) return [];
  app.rooms = await cloud.myRooms();
  const wanted = select || app.room?.id || app.prefs.roomId;
  const room = app.rooms.find((r) => r.id === wanted) || app.rooms[0] || null;
  if (!room) closeRoom();
  else if (app.room?.id !== room.id) openRoom(room);
  else app.room = room; // nom, code ou nombre de membres mis à jour
  emit();
  return app.rooms;
}

// ------------------------------------------------------------------ démarrage

export async function boot() {
  app.prefs = { ...app.prefs, ...lsGet(LS_PREFS, {}) };
  applyTheme();
  let deviceId = lsGet(LS_DEVICE, null);
  if (!deviceId) { deviceId = `web-${randomId(10)}`; lsSet(LS_DEVICE, deviceId); }
  app.deviceId = deviceId;
  if (!cloud.configured) return app;

  app.session = await cloud.getSession();
  app.user = app.session?.user || null;
  cloud.onAuthChange(async (event, session) => {
    const before = app.user?.id;
    app.session = session;
    app.user = session?.user || null;
    if (!session) {
      closeRoom();
      app.rooms = [];
      emit();
    } else if (session.user.id !== before) {
      try { await refreshRooms(); } catch { emit(); }
    } else {
      emit();
    }
  });
  if (app.session) {
    try { await refreshRooms(); } catch (e) { console.warn(e); }
  }

  // Synchro régulière quand la page est visible, et au retour sur l'onglet.
  setInterval(() => { if (!document.hidden && app.room) app.sync.sync(); }, 20000);
  const wake = () => { if (!document.hidden && app.room) app.sync.sync(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (saveTimer) flush(); } else wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('pagehide', () => saveTimer && flush());
  return app;
}

export async function logout() {
  closeRoom();
  // Sur un ordinateur partagé, rien ne doit rester : on efface les copies locales des salles.
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('cuisine.room.') || k === 'cuisine.photoUrls') localStorage.removeItem(k);
  } catch { /* rien */ }
  setPrefs({ roomId: null });
  await cloud.signOut();
  app.session = null;
  app.user = null;
  app.rooms = [];
  emit();
}
