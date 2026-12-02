// Écrans des recettes : liste par catégorie (accueil), fiche d'une recette, planification depuis la fiche.

import { html, Icon, Sheet, Chips, Stepper, Empty, Field, useEffect, useMemo, useRef, useState, useRev, useSyncState } from './core.js';
import { app, setPrefs } from '../app-state.js';
import * as M from '../model.js';
import { RecipeVisual, RecipeCard, CatTag, openExternal, choosePhoto, savePhoto } from './common.js';
import { SyncBadge, RoomSwitch } from './rooms.js';
import { keepScreenOn } from '../wakelock.js';
import { fmtRelativeDay } from '../format.js';

// Filtres gardés pendant la navigation (retour à la liste au même endroit).
const view = { q: '', cat: 'all', maxTime: 0, veg: false };

// ------------------------------------------------------------------ accueil : toutes les recettes

function TodayStrip() {
  const meals = M.upcomingMeals(app.store, 2);
  if (!meals.length) return null;
  return html`<a class="today-strip" href="#/planning">
    <${Icon} name="calendar-days" size=${20} />
    <div class="today-list">
      ${meals.slice(0, 3).map((m) => html`<div class="today-item" key=${m.date + m.slot}>
        <span class="muted">${fmtRelativeDay(m.date)} ${m.slot === 'midi' ? 'midi' : 'soir'} :</span>
        <b>${m.items.map((it) => (it.r ? M.getRecipe(app.store, it.r)?.name || 'Recette supprimée' : it.t)).join(', ')}</b>
      </div>`)}
    </div>
    <${Icon} name="chevron-right" size=${18} class="muted" />
  </a>`;
}

export function RecipesScreen({ params = {} }) {
  useRev();
  const sync = useSyncState();
  const [q, setQ] = useState(view.q);
  const [cat, setCat] = useState(params.cat || view.cat);
  const [maxTime, setMaxTime] = useState(view.maxTime);
  const [veg, setVeg] = useState(view.veg);
  useEffect(() => { Object.assign(view, { q, cat, maxTime, veg }); }, [q, cat, maxTime, veg]);

  const all = M.allRecipes(app.store);
  const list = M.filterRecipes(app.store, all, { q, cat, maxTime, veg });
  const favCount = all.filter((r) => M.isFav(app.store, r.id)).length;
  const mineCount = all.filter((r) => !r.builtin).length;

  const catOptions = [
    { value: 'all', label: 'Toutes' },
    { value: 'fav', label: `Favoris${favCount ? ` (${favCount})` : ''}`, icon: 'heart' },
    { value: 'mine', label: `Mes recettes${mineCount ? ` (${mineCount})` : ''}`, icon: 'chef-hat' },
    ...M.CATEGORIES.filter((c) => c.id !== 'autre' || all.some((r) => r.cat === 'autre')).map((c) => ({ value: c.id, label: c.short || c.name, icon: c.icon })),
  ];
  const grouped = cat === 'all' && !q.trim();

  return html`<div class="screen">
    <div class="screen-head">
      <h1 class="title" style="flex:1">Recettes</h1>
      <${SyncBadge} state=${sync} />
      <a class="btn primary sm only-desktop" href="#/editeur"><${Icon} name="plus" size=${18} />Nouvelle recette</a>
    </div>

    <${TodayStrip} />

    <div class="search-box">
      <${Icon} name="search" size=${18} class="muted" />
      <input class="search-input" type="search" placeholder="Rechercher une recette ou un ingrédient" value=${q}
        onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Rechercher" />
      ${q ? html`<button class="icon-btn sm" type="button" aria-label="Effacer" onClick=${() => setQ('')}><${Icon} name="x" size=${18} /></button>` : null}
    </div>

    <div class="stack" style="gap:10px">
      <${Chips} label="Catégorie" options=${catOptions} value=${cat} onChange=${setCat} />
      <div class="chips" role="group" aria-label="Filtres">
        ${[[0, 'Toutes durées'], [20, '20 min max'], [30, '30 min max'], [45, '45 min max']].map(([v, l]) => html`<button type="button" class="chip" key=${v}
          aria-pressed=${String(maxTime === v)} onClick=${() => setMaxTime(v)}>${v ? html`<${Icon} name="timer" size=${15} />` : null}${l}</button>`)}
        <button type="button" class="chip" aria-pressed=${String(veg)} onClick=${() => setVeg(!veg)}><${Icon} name="sprout" size=${15} />Végétarien</button>
      </div>
    </div>

    ${!list.length ? html`<div class="panel"><${Empty} icon=${cat === 'fav' ? 'heart' : cat === 'mine' ? 'chef-hat' : 'search'}
        text=${cat === 'fav' && !favCount ? 'Touche le cœur sur une recette pour la retrouver ici.' : cat === 'mine' && !mineCount ? "Tu n'as pas encore ajouté de recette." : 'Aucune recette ne correspond.'}>
        ${cat === 'mine' ? html`<a class="btn primary" href="#/editeur"><${Icon} name="plus" size=${18} />Ajouter une recette</a>` : null}
      </${Empty}></div>`
      : grouped ? M.CATEGORIES.map((c) => {
        const items = list.filter((r) => r.cat === c.id);
        if (!items.length) return null;
        return html`<section class="section" key=${c.id}>
          <div class="section-head"><h2 class="h2">${c.name}</h2>
            <button class="link-btn" type="button" onClick=${() => { setCat(c.id); window.scrollTo(0, 0); }}>${items.length} recette${items.length > 1 ? 's' : ''}</button></div>
          <div class="recipe-grid">${items.map((r) => html`<${RecipeCard} key=${r.id} recipe=${r} />`)}</div>
        </section>`;
      })
      : html`<div class="stack" style="gap:10px">
          <p class="small muted" style="margin:0">${list.length} recette${list.length > 1 ? 's' : ''}</p>
          <div class="recipe-grid">${list.map((r) => html`<${RecipeCard} key=${r.id} recipe=${r} />`)}</div>
        </div>`}
  </div>`;
}

// ------------------------------------------------------------------ fiche d'une recette

export function RecipeScreen({ params }) {
  useRev();
  const r = M.getRecipe(app.store, params.id);
  const [servings, setServings] = useState(r?.servings || 4);
  const [done, setDone] = useState(() => new Set());
  const [got, setGot] = useState(() => new Set());
  const [menu, setMenu] = useState(false);

  // Sur le téléphone, l'écran reste allumé pendant qu'on cuisine.
  useEffect(() => {
    if (app.prefs.keepAwake !== false) keepScreenOn(true);
    return () => keepScreenOn(false);
  }, []);

  if (!r) {
    return html`<div class="screen"><div class="screen-head">
      <button class="icon-btn back" type="button" aria-label="Retour" onClick=${() => app.ui.navigate('accueil')}><${Icon} name="chevron-left" /></button>
      <h1 class="title">Recette introuvable</h1></div>
      <div class="panel"><${Empty} icon="search" text="Cette recette a été supprimée." /></div></div>`;
  }

  const photo = M.photoOf(app.store, r.id);
  const fav = M.isFav(app.store, r.id);
  const ingredients = M.scaleIngredients(r, servings);
  const toggle = (set, setter, i) => { const n = new Set(set); if (n.has(i)) n.delete(i); else n.add(i); setter(n); };

  const addPhoto = () => { setMenu(false); choosePhoto(r.id); };
  const removePhoto = () => {
    setMenu(false);
    app.ui.openSheet({ type: 'confirm', title: 'Retirer la photo ?', confirm: 'Retirer', danger: true,
      message: "La photo sera supprimée sur le PC et sur le téléphone. L'illustration de la catégorie reprendra sa place.",
      onConfirm: () => savePhoto(r.id, null) });
  };
  const remove = () => {
    setMenu(false);
    app.ui.openSheet({ type: 'confirm', title: `Supprimer « ${r.name} » ?`, confirm: 'Supprimer', danger: true,
      message: 'La recette disparaîtra aussi du planning et de l\'autre appareil.',
      onConfirm: () => {
        const before = app.store.raw(r.id);
        app.store.remove(r.id);
        savePhoto(r.id, null);
        app.ui.navigate('accueil');
        app.ui.toast({ message: 'Recette supprimée', action: { label: 'Annuler', run: () => app.store.restore(before) } });
      } });
  };
  const edit = () => { setMenu(false); app.ui.navigate('editeur', r.builtin ? { from: r.id } : { id: r.id }); };

  const times = [['Préparation', r.prep], ['Cuisson', r.cook], ['Repos', r.rest]].filter(([, v]) => v);

  return html`<div class="screen recipe-screen">
    <div class="screen-head">
      <button class="icon-btn back" type="button" aria-label="Retour" onClick=${() => (history.length > 1 ? history.back() : app.ui.navigate('accueil'))}><${Icon} name="chevron-left" /></button>
      <span style="flex:1"></span>
      <button class="icon-btn fav-btn" type="button" aria-pressed=${String(fav)} aria-label=${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        onClick=${() => M.toggleFav(app.store, r.id)}><${Icon} name="heart" /></button>
      <div class="menu-wrap">
        <button class="icon-btn" type="button" aria-label="Plus d'actions" aria-expanded=${String(menu)} onClick=${() => setMenu(!menu)}><${Icon} name="ellipsis" /></button>
        ${menu ? html`<div class="menu" role="menu" onMouseLeave=${() => setMenu(false)}>
          <button type="button" role="menuitem" onClick=${addPhoto}><${Icon} name="camera" size=${18} />${photo ? 'Changer la photo' : 'Ajouter ma photo'}</button>
          ${photo ? html`<button type="button" role="menuitem" onClick=${removePhoto}><${Icon} name="image" size=${18} />Retirer la photo</button>` : null}
          <button type="button" role="menuitem" onClick=${edit}><${Icon} name=${r.builtin ? 'copy' : 'pencil'} size=${18} />${r.builtin ? 'Copier et modifier' : 'Modifier'}</button>
          ${!r.builtin ? html`<button type="button" role="menuitem" class="neg" onClick=${remove}><${Icon} name="trash-2" size=${18} />Supprimer</button>` : null}
        </div>` : null}
      </div>
    </div>

    <div class="recipe-top">
      <div class="hero-wrap">
        <${RecipeVisual} recipe=${r} size="hero" photo=${photo} />
        <button class="photo-btn" type="button" onClick=${addPhoto}><${Icon} name=${photo ? 'camera' : 'image-plus'} size=${18} />${photo ? 'Changer la photo' : 'Ajouter ma photo'}</button>
      </div>
      <div class="recipe-head">
        <div class="tags"><${CatTag} cat=${r.cat} />${r.veg ? html`<span class="tag good"><${Icon} name="sprout" size=${13} />Végétarien</span>` : null}
          ${r.protein ? html`<span class="tag accent"><${Icon} name="dumbbell" size=${13} />≈ ${r.protein} g de protéines / portion</span>` : null}
          ${r.mine ? html`<span class="tag"><${Icon} name="chef-hat" size=${13} />Ma recette</span>` : null}</div>
        <h1 class="title recipe-title">${r.name}</h1>
        ${r.desc ? html`<p class="lead">${r.desc}</p>` : null}
        <div class="time-row">
          <div class="time-total"><${Icon} name="clock" size=${20} />${M.totalTime(r) ? html`<b>${M.fmtMinutes(M.totalTime(r))}</b><span class="muted small">au total</span>` : html`<span class="muted small">Temps non indiqué</span>`}</div>
          ${times.map(([l, v]) => html`<div class="time-part"><span class="muted small">${l}</span><b>${M.fmtMinutes(v)}</b></div>`)}
        </div>
        <div class="row wrap">
          <button class="btn primary" type="button" onClick=${() => app.ui.openSheet({ type: 'plan', recipeId: r.id, servings })}>
            <${Icon} name="calendar-plus" size=${18} />Planifier</button>
          <button class="btn secondary" type="button" onClick=${() => openExternal(M.imageSearchUrl(r))}><${Icon} name="image" size=${18} />Voir des photos du plat</button>
          ${r.source?.url ? html`<button class="btn ghost" type="button" onClick=${() => openExternal(r.source.url)}>
            <${Icon} name="external-link" size=${18} />${r.source.label ? `Recette d'origine (${r.source.label})` : "Recette d'origine"}</button>` : null}
        </div>
      </div>
    </div>

    <div class="recipe-grid-2">
      <section class="panel panel-pad stack ingredients-panel">
        <div class="row"><h2 class="h2" style="flex:1">Ingrédients</h2></div>
        <div class="row servings-row">
          <span class="small" style="flex:1"><${Icon} name="users" size=${16} class="inline-ico" /> Pour</span>
          <${Stepper} label="Nombre de personnes" value=${servings} min=${1} max=${40} onChange=${(v) => setServings(Math.max(1, v || 1))}
            format=${(v) => `${v}`} />
          <span class="small">pers.</span>
        </div>
        <ul class="ing-list">
          ${ingredients.map((i, k) => {
            const p = M.ingredientParts(i);
            return html`<li key=${k}><label class=${`ing ${got.has(k) ? 'got' : ''}`}>
              <input type="checkbox" checked=${got.has(k)} onChange=${() => toggle(got, setGot, k)} />
              <span class="ing-qty num">${p.qty}</span><span class="ing-name">${p.name}</span></label></li>`;
          })}
        </ul>
        ${servings !== r.servings ? html`<p class="tiny muted" style="margin:0">Quantités recalculées pour ${servings} (recette de base : ${r.servings} personnes).</p>` : null}
      </section>

      <section class="stack" style="gap:14px">
        <h2 class="h2">Préparation</h2>
        <ol class="step-list">
          ${r.steps.map((s, k) => html`<li key=${k}><button type="button" class=${`step ${done.has(k) ? 'done' : ''}`} onClick=${() => toggle(done, setDone, k)}
            aria-pressed=${String(done.has(k))}>
            <span class="step-num">${done.has(k) ? html`<${Icon} name="check" size=${16} stroke=${2.6} />` : k + 1}</span><span class="step-text">${s}</span></button></li>`)}
        </ol>
        ${r.tip ? html`<div class="banner tip"><${Icon} name="sparkles" /><div><b>Astuce</b><p>${r.tip}</p></div></div>` : null}
        <${NoteBox} recipeId=${r.id} />
        ${r.builtin ? html`<p class="tiny muted" style="margin:0">Recette rédigée pour CuisineEnLigne${r.source ? ', inspirée d\'une recette publiée sur 750g.com' : ''}. Les temps sont indicatifs.</p>` : null}
      </section>
    </div>
  </div>`;
}

function NoteBox({ recipeId }) {
  const saved = M.noteOf(app.store, recipeId);
  const [text, setText] = useState(saved);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(saved); }, [saved]);
  const save = () => { M.setNote(app.store, recipeId, text); setEditing(false); };
  if (!editing) {
    return saved ? html`<button type="button" class="note-box" onClick=${() => setEditing(true)}>
        <${Icon} name="notebook-pen" size=${18} /><div><b>Mes notes</b><p>${saved}</p></div></button>`
      : html`<button type="button" class="link-btn" style="align-self:flex-start" onClick=${() => setEditing(true)}>
        <${Icon} name="notebook-pen" size=${16} class="inline-ico" /> Ajouter une note (astuce, variante, avis…)</button>`;
  }
  return html`<div class="stack" style="gap:8px">
    <${Field} label="Mes notes">${(fid) => html`<textarea id=${fid} class="textarea" rows="3" autofocus value=${text} onInput=${(e) => setText(e.currentTarget.value)}
      placeholder="Ex. : un peu moins de piment, ajouter des champignons…"></textarea>`}</${Field}>
    <div class="row"><button class="btn primary sm" type="button" onClick=${save}>Enregistrer</button>
      <button class="btn ghost sm" type="button" onClick=${() => { setText(saved); setEditing(false); }}>Annuler</button></div>
  </div>`;
}

// ------------------------------------------------------------------ planifier une recette

export function PlanSheet({ recipeId, servings: initial }) {
  useRev();
  const r = M.getRecipe(app.store, recipeId);
  const [servings, setServings] = useState(initial || r?.servings || 4);
  const days = Array.from({ length: 14 }, (_, i) => M.addDays(M.today(), i));
  if (!r) return null;
  const add = (date, slot) => {
    M.addToMeal(app.store, date, slot, { r: r.id, s: servings });
    app.ui.closeSheet();
    app.ui.toast({ message: `Ajouté : ${fmtRelativeDay(date)} ${slot === 'midi' ? 'midi' : 'soir'}`, icon: 'calendar-check',
      action: { label: 'Voir', run: () => app.ui.navigate('planning', { d: date }) } });
  };
  return html`<${Sheet} title="Planifier">
    <div class="stack">
      <p style="margin:0"><b>${r.name}</b></p>
      <div class="row"><span style="flex:1">Nombre de personnes</span>
        <${Stepper} label="Personnes" value=${servings} min=${1} max=${40} onChange=${(v) => setServings(Math.max(1, v || 1))} /></div>
      <div class="plan-days">
        ${days.map((d) => html`<div class="plan-day" key=${d}>
          <div class="plan-day-label"><b>${d === M.today() ? "Aujourd'hui" : d === M.addDays(M.today(), 1) ? 'Demain' : M.dayLong(d)}</b>
            <span class="muted small">${M.dayNum(d)}</span></div>
          ${M.SLOTS.map((s) => {
            const m = M.getMeal(app.store, d, s.id);
            const n = m.items?.length || 0;
            return html`<button type="button" class=${`slot-btn ${n ? 'busy' : ''}`} key=${s.id} onClick=${() => add(d, s.id)}
              title=${n ? m.items.map((it) => (it.r ? M.getRecipe(app.store, it.r)?.name : it.t)).join(', ') : ''}>
              <${Icon} name=${s.icon} size=${15} />${s.label}${n ? html`<span class="count">${n}</span>` : null}</button>`;
          })}
        </div>`)}
      </div>
    </div>
  </${Sheet}>`;
}
