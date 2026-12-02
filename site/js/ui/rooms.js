// Salles : une salle = des recettes perso, un planning et une liste de courses partagés entre ses membres.
// On en crée une, on invite avec un code (ou un lien), le propriétaire gère le code et les membres.

import { html, Icon, Sheet, Field, Empty, Tile, useEffect, useState } from './core.js';
import { app, refreshRooms, forgetRoom, onAppChange } from '../app-state.js';
import * as cloud from '../cloud.js';
import { syncStatusText } from '../sync.js';
import { fmtTimestamp } from '../format.js';
import { shareOrCopy } from './common.js';

export function useApp() {
  const [, setN] = useState(0);
  useEffect(() => onAppChange(() => setN((n) => n + 1)), []);
  return app;
}

// ------------------------------------------------------------------ pastille de synchro

const dotClass = (s) => (s.status === 'ok' ? 'ok' : s.status === 'syncing' || s.status === 'idle' ? 'busy' : s.status === 'offline' ? 'warn' : 'err');

export function SyncBadge({ state }) {
  const label = state.status === 'syncing' ? 'Synchro…' : state.status === 'offline' ? 'Hors ligne'
    : state.lastSync ? fmtTimestamp(state.lastSync) : 'Synchro';
  return html`<button class="chip" type="button" title=${syncStatusText(state)} onClick=${() => app.sync.sync()}
    aria-label=${`Synchronisation : ${syncStatusText(state)}. Toucher pour synchroniser`}>
    <i class=${`status-dot ${dotClass(state)}`}></i>${label}</button>`;
}

// ------------------------------------------------------------------ changer de salle

export function RoomSwitch({ compact = false }) {
  useApp();
  if (!app.room) return null;
  return html`<button class=${`room-switch ${compact ? 'compact' : ''}`} type="button" onClick=${() => app.ui.openSheet({ type: 'rooms' })}
    aria-label=${`Salle : ${app.room.name}. Changer de salle`}>
    <${Icon} name="door-open" size=${18} /><span class="ellipsis">${app.room.name}</span><${Icon} name="chevron-down" size=${16} />
  </button>`;
}

export function RoomsSheet() {
  useApp();
  const pick = (r) => {
    app.ui.closeSheet();
    if (r.id !== app.room?.id) refreshRooms({ select: r.id }).then(() => app.ui.navigate('accueil'));
  };
  return html`<${Sheet} title="Mes salles"
    footer=${html`<a class="btn secondary" href="#/salles" onClick=${() => app.ui.closeSheet()}><${Icon} name="plus" size=${18} />Créer ou rejoindre</a>`}>
    <div class="list">
      ${app.rooms.map((r) => html`<button type="button" class="list-item" key=${r.id} onClick=${() => pick(r)} aria-current=${r.id === app.room?.id ? 'true' : undefined}>
        <${Tile} hue=${r.id === app.room?.id ? 'green' : 'slate'} icon="door-open" />
        <span class="main-text"><span class="title-text">${r.name}</span>
          <span class="sub-text">${Number(r.members)} membre${Number(r.members) > 1 ? 's' : ''}${r.role === 'owner' ? ' · tu es propriétaire' : ''}</span></span>
        ${r.id === app.room?.id ? html`<${Icon} name="check" size=${18} class="accent-ink" />` : null}
      </button>`)}
    </div>
  </${Sheet}>`;
}

// ------------------------------------------------------------------ créer / rejoindre

export function RoomsScreen({ params = {} }) {
  useApp();
  const first = !app.rooms.length;
  return html`<div class="screen narrow">
    <div class="screen-head">
      ${!first ? html`<button class="icon-btn back" type="button" aria-label="Retour" onClick=${() => app.ui.navigate('accueil')}><${Icon} name="chevron-left" /></button>` : null}
      <h1 class="title" style="flex:1">${first ? 'Bienvenue !' : 'Salles'}</h1>
    </div>
    ${first ? html`<p class="lead">Une <b>salle</b> regroupe un planning de repas, une liste de courses et vos recettes perso, partagés avec les personnes que tu invites (ta famille, ta coloc…). Crée la tienne, ou rejoins celle de quelqu'un avec son code d'invitation.</p>` : null}
    <div class="grid-2 rooms-actions">
      <${CreateRoom} first=${first} />
      <${JoinRoom} initialCode=${params.code || ''} />
    </div>
    ${!first ? html`<section class="section"><h2 class="h2">Mes salles</h2>
      <div class="panel"><div class="list">${app.rooms.map((r) => html`<a class="list-item" key=${r.id} href=${`#/salle?id=${r.id}`}>
        <${Tile} hue=${r.id === app.room?.id ? 'green' : 'slate'} icon="door-open" />
        <span class="main-text"><span class="title-text">${r.name}</span>
          <span class="sub-text">${Number(r.members)} membre${Number(r.members) > 1 ? 's' : ''}${r.role === 'owner' ? ' · propriétaire' : ''}${r.id === app.room?.id ? ' · ouverte' : ''}</span></span>
        <${Icon} name="chevron-right" size=${18} class="muted" /></a>`)}</div></div>
    </section>` : null}
  </div>`;
}

function CreateRoom({ first }) {
  const [name, setName] = useState(first ? 'Maison' : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await cloud.createRoom(name, app.user);
      await refreshRooms({ select: r.id });
      app.ui.toast({ message: `Salle « ${r.name} » créée`, icon: 'circle-check' });
      app.ui.navigate('salle', { id: r.id });
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return html`<form class="panel panel-pad stack" onSubmit=${submit}>
    <div class="row"><${Tile} hue="green" icon="circle-plus" /><h2 class="h2" style="flex:1">Créer une salle</h2></div>
    <${Field} label="Nom de la salle" error=${err}>${(fid) => html`<input id=${fid} class="input" maxlength="60" required value=${name}
      placeholder="Ex. : Maison, Coloc, Week-end ski" onInput=${(e) => setName(e.currentTarget.value)} />`}</${Field}>
    <button class="btn primary" type="submit" disabled=${busy || !name.trim()}>${busy ? 'Création…' : 'Créer'}</button>
  </form>`;
}

function JoinRoom({ initialCode }) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await cloud.joinRoom(code, app.user);
      await refreshRooms({ select: r.id });
      app.ui.toast({ message: `Tu as rejoint « ${r.name} »`, icon: 'circle-check' });
      app.ui.navigate('accueil');
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return html`<form class="panel panel-pad stack" onSubmit=${submit}>
    <div class="row"><${Tile} hue="blue" icon="user-plus" /><h2 class="h2" style="flex:1">Rejoindre une salle</h2></div>
    <${Field} label="Code d'invitation" error=${err}>${(fid) => html`<input id=${fid} class="input code-input" maxlength="14" required autocomplete="off"
      autocapitalize="characters" spellcheck="false" value=${code} placeholder="ABCDE-FGHJK" onInput=${(e) => setCode(e.currentTarget.value.toUpperCase())} />`}</${Field}>
    <button class="btn secondary" type="submit" disabled=${busy || code.replace(/[^A-Za-z0-9]/g, '').length < 10}>${busy ? 'Vérification…' : 'Rejoindre'}</button>
  </form>`;
}

/** Lien d'invitation ouvert : #/rejoindre?code=… */
export function JoinScreen({ params = {} }) {
  useApp();
  return html`<div class="screen narrow">
    <div class="screen-head"><h1 class="title" style="flex:1">Invitation</h1></div>
    <p class="lead">On t'invite à rejoindre une salle : son planning, sa liste de courses et ses recettes seront partagés avec toi.</p>
    <${JoinRoom} initialCode=${params.code || ''} />
    ${app.rooms.length ? html`<button class="btn ghost" type="button" onClick=${() => app.ui.navigate('accueil')}>Plus tard</button>` : null}
  </div>`;
}

// ------------------------------------------------------------------ réglages d'une salle

export function RoomScreen({ params = {} }) {
  useApp();
  const room = app.rooms.find((r) => r.id === params.id) || app.room;
  const [list, setList] = useState(null);
  const [name, setName] = useState(room?.name || '');
  const [busy, setBusy] = useState(false);
  const load = () => room && cloud.members(room.id).then(setList).catch(() => setList([]));
  useEffect(() => { load(); setName(room?.name || ''); }, [room?.id]);

  if (!room) {
    return html`<div class="screen narrow"><div class="panel"><${Empty} icon="door-open" text="Salle introuvable.">
      <a class="btn primary" href="#/salles">Mes salles</a></${Empty}></div></div>`;
  }
  const owner = room.role === 'owner';
  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) app.ui.toast({ message: ok, icon: 'circle-check' }); } catch (e) {
      app.ui.toast({ message: e.message, kind: 'warn', icon: 'circle-alert' });
    } finally { setBusy(false); }
  };
  const link = room.invite_code ? cloud.inviteLink(room.invite_code) : '';
  const share = async () => {
    const r = await shareOrCopy({ title: `Rejoins « ${room.name} »`, text: `Rejoins ma salle « ${room.name} » sur CuisineEnLigne (code ${cloud.fmtCode(room.invite_code)}) :`, url: link });
    if (r === 'copied') app.ui.toast({ message: "Lien d'invitation copié", icon: 'copy' });
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(cloud.fmtCode(room.invite_code)); app.ui.toast({ message: 'Code copié', icon: 'copy' }); } catch { /* rien */ }
  };
  const regenerate = () => app.ui.openSheet({ type: 'confirm', title: 'Changer le code ?', confirm: 'Changer le code',
    message: "L'ancien code et l'ancien lien ne marcheront plus. Les membres actuels restent dans la salle.",
    onConfirm: () => run(async () => { await cloud.regenerateInvite(room.id); await refreshRooms(); }, 'Nouveau code créé') });
  const remove = (m) => app.ui.openSheet({ type: 'confirm', title: `Retirer ${m.display_name || 'ce membre'} ?`, confirm: 'Retirer', danger: true,
    message: "Il n'aura plus accès à la salle. Pense à changer le code d'invitation s'il le connaît encore.",
    onConfirm: () => run(async () => { await cloud.removeMember(room.id, m.user_id); await load(); await refreshRooms(); }, 'Membre retiré') });
  const leave = () => app.ui.openSheet({ type: 'confirm', title: `Quitter « ${room.name} » ?`, confirm: 'Quitter', danger: true,
    message: owner ? 'Le membre le plus ancien deviendra propriétaire. Si tu es seul, la salle et ses données seront supprimées.'
      : "Tu n'auras plus accès à son planning ni à ses recettes, sauf si on te réinvite.",
    onConfirm: () => run(async () => { await cloud.leaveRoom(room.id); forgetRoom(room.id); await refreshRooms(); app.ui.navigate(app.rooms.length ? 'accueil' : 'salles'); }) });
  const del = () => app.ui.openSheet({ type: 'confirm', title: `Supprimer « ${room.name} » ?`, confirm: 'Supprimer définitivement', danger: true,
    message: 'Les recettes perso, photos, planning et listes de courses de cette salle seront effacés pour tous les membres.',
    onConfirm: () => run(async () => { await cloud.deleteRoom(room.id); forgetRoom(room.id); await refreshRooms(); app.ui.navigate(app.rooms.length ? 'accueil' : 'salles'); }) });

  return html`<div class="screen narrow">
    <div class="screen-head">
      <button class="icon-btn back" type="button" aria-label="Retour" onClick=${() => (history.length > 1 ? history.back() : app.ui.navigate('salles'))}><${Icon} name="chevron-left" /></button>
      <h1 class="title" style="flex:1">${room.name}</h1>
      ${room.id !== app.room?.id ? html`<button class="btn primary sm" type="button" onClick=${() => refreshRooms({ select: room.id }).then(() => app.ui.navigate('accueil'))}>Ouvrir</button>` : null}
    </div>

    ${owner ? html`<section class="section"><h2 class="h2">Inviter</h2>
      <div class="panel panel-pad stack invite">
        <p class="small muted" style="margin:0">Partage ce code ou ce lien : la personne crée son compte (gratuit) puis rejoint la salle.</p>
        <div class="invite-code num" aria-label="Code d'invitation">${cloud.fmtCode(room.invite_code)}</div>
        <div class="row wrap">
          <button class="btn primary" type="button" onClick=${share}><${Icon} name="share-2" size=${18} />Partager le lien</button>
          <button class="btn secondary" type="button" onClick=${copyCode}><${Icon} name="copy" size=${18} />Copier le code</button>
          <button class="btn ghost" type="button" disabled=${busy} onClick=${regenerate}><${Icon} name="refresh-cw" size=${18} />Nouveau code</button>
        </div>
      </div></section>`
      : html`<div class="banner"><${Icon} name="info" /><div>Pour inviter quelqu'un, demande le code au propriétaire de la salle.</div></div>`}

    ${owner ? html`<section class="section"><h2 class="h2">Nom</h2>
      <form class="panel panel-pad row" onSubmit=${(e) => { e.preventDefault(); run(async () => { await cloud.renameRoom(room.id, name); await refreshRooms(); }, 'Salle renommée'); }}>
        <input class="input" style="flex:1" maxlength="60" aria-label="Nom de la salle" value=${name} onInput=${(e) => setName(e.currentTarget.value)} />
        <button class="btn secondary" type="submit" disabled=${busy || !name.trim() || name.trim() === room.name}>Renommer</button>
      </form></section>` : null}

    <section class="section"><h2 class="h2">Membres${list ? ` (${list.length})` : ''}</h2>
      <div class="panel"><div class="list">
        ${!list ? html`<div class="list-item"><span class="muted small">Chargement…</span></div>`
          : list.map((m) => html`<div class="list-item" key=${m.user_id}>
            <${Tile} hue=${m.role === 'owner' ? 'amber' : 'slate'} icon=${m.role === 'owner' ? 'crown' : 'user'} />
            <span class="main-text"><span class="title-text">${m.display_name || 'Sans nom'}${m.user_id === app.user?.id ? ' (toi)' : ''}</span>
              <span class="sub-text">${m.role === 'owner' ? 'Propriétaire' : 'Membre'}</span></span>
            ${owner && m.user_id !== app.user?.id ? html`<button class="btn ghost sm neg" type="button" disabled=${busy} onClick=${() => remove(m)}>Retirer</button>` : null}
          </div>`)}
      </div></div>
    </section>

    <section class="section"><h2 class="h2">Zone sensible</h2>
      <div class="row wrap">
        <button class="btn secondary" type="button" disabled=${busy} onClick=${leave}><${Icon} name="log-out" size=${18} />Quitter la salle</button>
        ${owner ? html`<button class="btn danger" type="button" disabled=${busy} onClick=${del}><${Icon} name="trash-2" size=${18} />Supprimer la salle</button>` : null}
      </div>
    </section>
  </div>`;
}
