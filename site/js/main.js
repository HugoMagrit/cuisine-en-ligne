// Point d'entrée : démarrage, connexion, choix de la salle, navigation, feuilles et notifications.

import { render } from 'preact';
import { html, Icon, ConfirmSheet, useEffect, useRef, useState, useSyncState } from './ui/core.js';
import { app, boot } from './app-state.js';
import { configured } from './cloud.js';
import { RecipesScreen, RecipeScreen, PlanSheet } from './ui/recipes.js';
import { PlannerScreen, SlotSheet, MealItemSheet } from './ui/planner.js';
import { ShoppingScreen } from './ui/shopping.js';
import { EditorScreen } from './ui/editor.js';
import { SettingsScreen, MoreScreen, BrandMark } from './ui/settings.js';
import { RoomsScreen, RoomScreen, JoinScreen, RoomsSheet, RoomSwitch, useApp } from './ui/rooms.js';
import { AuthScreen, ConfigMissing } from './ui/auth.js';
import { syncStatusText } from './sync.js';

const ROUTES = {
  accueil: { screen: RecipesScreen, title: 'Recettes', icon: 'book-open', parent: null, tab: true },
  recette: { screen: RecipeScreen, title: 'Recette', icon: 'book-open', parent: 'accueil' },
  planning: { screen: PlannerScreen, title: 'Planning', icon: 'calendar-days', parent: 'accueil', tab: true },
  courses: { screen: ShoppingScreen, title: 'Courses', icon: 'shopping-cart', parent: 'accueil', tab: true },
  editeur: { screen: EditorScreen, title: 'Nouvelle recette', icon: 'circle-plus', parent: 'accueil' },
  salles: { screen: RoomsScreen, title: 'Salles', icon: 'users', parent: 'plus' },
  salle: { screen: RoomScreen, title: 'Salle', icon: 'door-open', parent: 'plus' },
  rejoindre: { screen: JoinScreen, title: 'Invitation', icon: 'user-plus', parent: 'accueil' },
  reglages: { screen: SettingsScreen, title: 'Réglages', icon: 'settings', parent: 'plus' },
  plus: { screen: MoreScreen, title: 'Plus', icon: 'ellipsis', parent: 'accueil', tab: true },
};
const SHEETS = { confirm: ConfirmSheet, plan: PlanSheet, slot: SlotSheet, mealItem: MealItemSheet, rooms: RoomsSheet };
const PENDING_INVITE = 'cuisine.pendingInvite';

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, query = ''] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query));
  return { name: ROUTES[name] ? name : 'accueil', params };
}

function Toasts({ items, dismiss }) {
  return html`<div class="toasts" aria-live="polite">
    ${items.map((t) => html`<div class=${`toast ${t.kind || ''}`} key=${t.id} role=${t.kind ? 'alert' : 'status'}>
      ${t.icon ? html`<${Icon} name=${t.icon} class="ico" />` : null}
      <span class="msg">${t.message}</span>
      ${t.action ? html`<button class="act" type="button" onClick=${() => { t.action.run(); dismiss(t.id); }}>${t.action.label}</button>` : null}
    </div>`)}
  </div>`;
}

const isCurrent = (route, r) => route === r || (r === 'accueil' && route === 'recette') || (r === 'salles' && route === 'salle');

function Sidebar({ route }) {
  const sync = useSyncState();
  const item = (r, label) => html`<a class="nav-item" href=${`#/${r}`} aria-current=${isCurrent(route, r) ? 'page' : undefined}>
    <${Icon} name=${ROUTES[r].icon} />${label || ROUTES[r].title}</a>`;
  return html`<nav class="sidebar" aria-label="Navigation principale">
    <div class="brand"><${BrandMark} /><span class="brand-name">CuisineEnLigne</span></div>
    <div style="margin:0 4px 10px"><${RoomSwitch} /></div>
    <a class="btn primary" href="#/editeur" style="margin:0 4px 14px"><${Icon} name="plus" size=${18} />Nouvelle recette</a>
    ${['accueil', 'planning', 'courses'].map((r) => item(r))}
    <div class="nav-foot">
      ${item('salles', 'Salles')}
      ${item('reglages')}
      <p class="tiny muted" style="margin:6px 12px 0">${syncStatusText(sync)}</p>
    </div>
  </nav>`;
}

function BottomNav({ route }) {
  const tab = (r, label = ROUTES[r].title) => html`<a class="tab" href=${`#/${r}`}
    aria-current=${isCurrent(route, r) || (r === 'plus' && ROUTES[route]?.parent === 'plus') ? 'page' : undefined}>
    <${Icon} name=${ROUTES[r].icon} size=${22} /><span class="tab-label">${label}</span></a>`;
  return html`<nav class="bottomnav" aria-label="Navigation principale">
    ${tab('accueil', 'Recettes')}
    ${tab('planning')}
    <a class="tab tab-fab" href="#/editeur" aria-label="Nouvelle recette"><span class="fab"><${Icon} name="plus" size=${26} stroke=${2.2} /></span></a>
    ${tab('courses')}
    ${tab('plus')}
  </nav>`;
}

function Shell({ route }) {
  const Screen = ROUTES[route.name].screen;
  return html`<div class="app">
    <${Sidebar} route=${route.name} />
    <main class="main">
      ${ROUTES[route.name].tab ? html`<div class="room-bar only-mobile"><${RoomSwitch} compact /></div>` : null}
      <${Screen} key=${`${app.room?.id}|${route.name}?${JSON.stringify(route.params)}`} params=${route.params} />
    </main>
    <${BottomNav} route=${route.name} />
  </div>`;
}

function App() {
  useApp();
  const [route, setRoute] = useState(parseHash());
  const [sheets, setSheets] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [reset, setReset] = useState(() => new URLSearchParams(location.search).has('reset'));
  const state = useRef({ sheets, route });
  state.current = { sheets, route };

  const dismiss = (id) => setToasts((ts) => ts.filter((t) => t.id !== id));

  useEffect(() => {
    app.ui.openSheet = (spec) => setSheets((s) => [...s, { ...spec, key: `${Date.now()}${Math.random()}` }]);
    app.ui.closeSheet = () => setSheets((s) => s.slice(0, -1));
    app.ui.toast = (t) => {
      const id = `${Date.now()}${Math.random()}`;
      setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
      setTimeout(() => dismiss(id), t.duration || (t.action ? 5000 : 3200));
    };
    app.ui.navigate = (name, params) => {
      const q = params ? `?${new URLSearchParams(params)}` : '';
      const h = `#/${name}${q}`;
      if (location.hash === h) setRoute(parseHash());
      else location.hash = h;
    };
    const onHash = () => { setRoute(parseHash()); setSheets([]); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    const onKey = (e) => { if (e.key === 'Escape' && state.current.sheets.length) app.ui.closeSheet(); };
    window.addEventListener('keydown', onKey);
    // Nettoie l'adresse après un lien reçu par e-mail (?code=…), en gardant la page demandée.
    if (location.search && !new URLSearchParams(location.search).has('reset')) history.replaceState(null, '', location.pathname + location.hash);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey); };
  }, []);

  // Invitation ouverte sans être connecté : on la garde pour après la connexion.
  useEffect(() => {
    if (route.name === 'rejoindre' && route.params.code && !app.session) {
      try { localStorage.setItem(PENDING_INVITE, route.params.code); } catch { /* rien */ }
    }
    if (app.session) {
      let code = null;
      try { code = localStorage.getItem(PENDING_INVITE); localStorage.removeItem(PENDING_INVITE); } catch { /* rien */ }
      if (code && route.name !== 'rejoindre') app.ui.navigate('rejoindre', { code });
    }
  }, [app.session?.user?.id, route.name]);

  const sheetEls = sheets.map((s) => { const C = SHEETS[s.type]; return C ? html`<${C} key=${s.key} ...${s} />` : null; });
  const toastsEl = html`<${Toasts} items=${toasts} dismiss=${dismiss} />`;

  if (!configured) return html`<${ConfigMissing} />`;
  if (reset && app.session) {
    return html`<${AuthScreen} mode="reset" onDone=${() => {
      history.replaceState(null, '', location.pathname + location.hash);
      setReset(false);
      app.ui.toast({ message: 'Mot de passe enregistré', icon: 'circle-check' });
    }} />${toastsEl}`;
  }
  if (!app.session) return html`<${AuthScreen} key="auth" />${toastsEl}`;
  if (!app.room) {
    const Screen = route.name === 'rejoindre' ? JoinScreen : RoomsScreen;
    return html`<${Screen} params=${route.params} />${sheetEls}${toastsEl}`;
  }
  return html`<${Shell} key=${app.room.id} route=${route} />${sheetEls}${toastsEl}`;
}

boot()
  .then(() => {
    render(html`<${App} />`, document.getElementById('app'));
    document.documentElement.classList.add('on-web');
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  })
  .catch((e) => {
    console.error(e);
    document.getElementById('app').innerHTML = `<div style="padding:24px;font-family:system-ui"><h1>CuisineEnLigne n'a pas pu démarrer</h1><pre style="white-space:pre-wrap">${String(e && e.stack || e).replace(/</g, '&lt;')}</pre></div>`;
  });
