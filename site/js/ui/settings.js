// Réglages (compte, salle, apparence, données) et menu « Plus » du téléphone.

import { html, Icon, Tile, Field, Segmented, Switch, SectionHead, useRef, useState, useRev, useSyncState } from './core.js';
import { app, setPrefs, logout } from '../app-state.js';
import * as cloud from '../cloud.js';
import { syncStatusText } from '../sync.js';
import { today } from '../format.js';
import { downloadFile } from './common.js';
import { useApp } from './rooms.js';

export const VERSION = '1.0.0';

export function BrandMark({ size = 34 }) {
  return html`<span class="brand-mark" style=${{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
    <${Icon} name="chef-hat" size=${Math.round(size * 0.6)} stroke=${2.1} /></span>`;
}

// ------------------------------------------------------------------ réglages

export function SettingsScreen() {
  useRev();
  useApp();
  const sync = useSyncState();
  const store = app.store;
  const [prefs, setP] = useState(app.prefs);
  const [name, setName] = useState(cloud.displayName(app.user));
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  const change = (patch) => { setPrefs(patch); setP({ ...app.prefs }); };
  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) app.ui.toast({ message: ok, icon: 'circle-check' }); } catch (e) {
      app.ui.toast({ message: e.message, kind: 'warn', icon: 'circle-alert' });
    } finally { setBusy(false); }
  };

  const exportJson = () => {
    const data = { app: 'CuisineEnLigne', format: 1, room: app.room?.name, exportedAt: new Date().toISOString(),
      records: store.snapshot().records.filter((r) => !r.deleted) };
    downloadFile(`Cuisine_${(app.room?.name || 'salle').replace(/[^\w-]+/g, '_')}_${today()}.json`, 'application/json', JSON.stringify(data));
  };
  const importJson = async (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!['CuisineLocal', 'CuisineEnLigne'].includes(data?.app) || !Array.isArray(data.records)) throw new Error('format');
      // Les photos de l'appli locale (images dans le fichier) ne sont pas reprises : seulement les données.
      const recs = data.records.filter((r) => r && r.kind !== 'photo' && ['recipe', 'fav', 'note', 'meal', 'shopitem', 'shopck'].includes(r.kind));
      const n = store.importRecords(recs);
      app.sync.schedule(100);
      app.ui.toast({ message: n ? `${n} élément${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''} dans « ${app.room?.name} »` : 'Rien de nouveau dans cette sauvegarde' });
    } catch {
      app.ui.toast({ message: "Ce fichier n'est pas une sauvegarde CuisineLocal ou CuisineEnLigne.", kind: 'warn' });
    }
  };

  return html`<div class="screen narrow">
    <div class="screen-head">
      <button class="icon-btn back only-mobile" type="button" aria-label="Retour" onClick=${() => app.ui.navigate('plus')}><${Icon} name="chevron-left" /></button>
      <h1 class="title" style="flex:1">Réglages</h1>
    </div>

    <section class="section"><${SectionHead} title="Mon compte" />
      <div class="panel panel-pad stack">
        <div class="small muted">Connecté avec <b>${app.user?.email}</b></div>
        <form class="row" onSubmit=${(e) => { e.preventDefault(); run(() => cloud.updateName(name), 'Prénom enregistré'); }}>
          <${Field} label="Prénom affiché dans les salles">${(fid) => html`<input id=${fid} class="input" maxlength="60" value=${name} onInput=${(e) => setName(e.currentTarget.value)} />`}</${Field}>
          <button class="btn secondary" type="submit" style="align-self:flex-end" disabled=${busy || !name.trim()}>OK</button>
        </form>
        <form class="row" onSubmit=${(e) => { e.preventDefault(); if (pw.length < 8) { app.ui.toast({ message: '8 caractères au minimum', kind: 'warn' }); return; } run(async () => { await cloud.updatePassword(pw); setPw(''); }, 'Mot de passe changé'); }}>
          <${Field} label="Nouveau mot de passe">${(fid) => html`<input id=${fid} class="input" type="password" autocomplete="new-password" minlength="8" value=${pw} onInput=${(e) => setPw(e.currentTarget.value)} />`}</${Field}>
          <button class="btn secondary" type="submit" style="align-self:flex-end" disabled=${busy || !pw}>Changer</button>
        </form>
        <button class="btn ghost" type="button" style="align-self:flex-start" onClick=${() => logout()}><${Icon} name="log-out" size=${18} />Se déconnecter</button>
      </div>
    </section>

    ${app.room ? html`<section class="section"><${SectionHead} title="Salle ouverte" />
      <div class="panel"><div class="list">
        <a class="list-item" href=${`#/salle?id=${app.room.id}`}><${Tile} hue="green" icon="door-open" />
          <span class="main-text"><span class="title-text">${app.room.name}</span><span class="sub-text">Inviter, membres, quitter · ${syncStatusText(sync)}</span></span>
          <${Icon} name="chevron-right" size=${18} class="muted" /></a>
        <a class="list-item" href="#/salles"><${Tile} hue="blue" icon="users" />
          <span class="main-text"><span class="title-text">Toutes mes salles</span><span class="sub-text">Créer, rejoindre, changer</span></span>
          <${Icon} name="chevron-right" size=${18} class="muted" /></a>
      </div></div>
    </section>` : null}

    <section class="section"><${SectionHead} title="Apparence" />
      <${Segmented} label="Thème" value=${prefs.theme || 'auto'} onChange=${(v) => change({ theme: v })}
        options=${[{ value: 'auto', label: 'Automatique' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }]} />
      <div class="panel" style="padding:2px 16px">
        <${Switch} checked=${prefs.keepAwake !== false} onChange=${(v) => change({ keepAwake: v })} label="Garder l'écran allumé"
          hint="Pendant que tu lis une recette, l'écran ne se met pas en veille (si le navigateur le permet)" />
      </div>
    </section>

    ${app.room ? html`<section class="section"><${SectionHead} title="Données de la salle" />
      <div class="panel"><div class="list">
        <button type="button" class="list-item" onClick=${exportJson}><${Tile} hue="blue" icon="download" />
          <span class="main-text"><span class="title-text">Exporter une sauvegarde</span><span class="sub-text">Recettes perso, planning, courses (fichier JSON)</span></span></button>
        <button type="button" class="list-item" onClick=${() => fileRef.current.click()}><${Tile} hue="violet" icon="upload" />
          <span class="main-text"><span class="title-text">Importer une sauvegarde</span><span class="sub-text">Y compris celle de l'appli CuisineLocal (sans les photos)</span></span></button>
      </div></div>
      <input ref=${fileRef} type="file" accept=".json,application/json" hidden onChange=${importJson} />
    </section>` : null}

    <section class="section"><${SectionHead} title="À propos" />
      <div class="panel panel-pad row" style="gap:14px">
        <${BrandMark} size=${44} />
        <div><b>CuisineEnLigne ${VERSION}</b><div class="small muted">Hébergé gratuitement (GitHub Pages + Supabase). Connexion chiffrée ; chaque salle n'est lisible que par ses membres, photos comprises.</div></div>
      </div>
    </section>
  </div>`;
}

// ------------------------------------------------------------------ menu « Plus » (téléphone)

export function MoreScreen() {
  useApp();
  const sync = useSyncState();
  const items = [
    ['editeur', 'circle-plus', 'Nouvelle recette', 'Ingrédients, temps, étapes et photo'],
    ['accueil?cat=mine', 'chef-hat', 'Mes recettes', 'Celles de la salle'],
    [`salle?id=${app.room?.id || ''}`, 'door-open', app.room ? `Salle « ${app.room.name} »` : 'Salle', `Inviter, membres · ${syncStatusText(sync)}`],
    ['salles', 'users', 'Mes salles', 'Créer, rejoindre, changer de salle'],
    ['reglages', 'settings', 'Réglages', 'Compte, thème, sauvegarde'],
  ];
  return html`<div class="screen">
    <div class="screen-head"><h1 class="title">Plus</h1></div>
    <div class="panel"><div class="list">${items.map(([r, icon, title, sub]) => html`<a class="list-item" href=${`#/${r}`} key=${r}>
      <${Tile} hue="green" icon=${icon} />
      <span class="main-text"><span class="title-text">${title}</span><span class="sub-text">${sub}</span></span>
      <${Icon} name="chevron-right" size=${18} class="muted" /></a>`)}</div></div>
  </div>`;
}
