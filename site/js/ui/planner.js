// Planning des repas : une semaine, midi et soir. On y ajoute des recettes (avec le nombre de personnes)
// ou un simple texte (« restes », « resto »…). La liste de courses se calcule à partir de ce planning.

import { html, Icon, Sheet, Chips, Stepper, Empty, useState, useRev } from './core.js';
import { app } from '../app-state.js';
import * as M from '../model.js';
import { RecipeVisual, RecipeRow } from './common.js';

export function PlannerScreen({ params }) {
  useRev();
  const [ref, setRef] = useState(params.d || M.today());
  const days = M.weekDays(ref);
  const t = M.today();
  const thisWeek = days.includes(t);
  const planned = days.reduce((n, d) => n + M.SLOTS.reduce((k, s) => k + (M.getMeal(app.store, d, s.id).items?.length ? 1 : 0), 0), 0);

  return html`<div class="screen">
    <div class="screen-head">
      <h1 class="title" style="flex:1">Planning</h1>
      <a class="btn secondary sm" href=${`#/courses?w=${days[0]}`}><${Icon} name="shopping-cart" size=${17} />Courses</a>
    </div>

    <div class="week-switch">
      <button class="icon-btn" type="button" aria-label="Semaine précédente" onClick=${() => setRef(M.addDays(days[0], -7))}><${Icon} name="chevron-left" /></button>
      <div class="week-label">
        <b>${thisWeek ? 'Cette semaine' : days[0] === M.addDays(M.weekDays(t)[0], 7) ? 'Semaine prochaine' : `Semaine du ${M.fmtWeekLabel(ref)}`}</b>
        <span class="small muted">${M.fmtWeekLabel(ref)} · ${planned} repas sur 14 prévus</span>
      </div>
      <button class="icon-btn" type="button" aria-label="Semaine suivante" onClick=${() => setRef(M.addDays(days[0], 7))}><${Icon} name="chevron-right" /></button>
      ${!thisWeek ? html`<button class="btn ghost sm" type="button" onClick=${() => setRef(t)}>Aujourd'hui</button>` : null}
    </div>

    <div class="planner">
      <div class="planner-corner" aria-hidden="true"></div>
      ${M.SLOTS.map((s) => html`<div class="planner-slot-head" key=${s.id}><${Icon} name=${s.icon} size=${16} />${s.label}</div>`)}
      ${days.map((d) => html`<${DayRow} key=${d} date=${d} today=${d === t} past=${d < t} />`)}
    </div>
    <p class="small muted" style="margin:0">Astuce : depuis la fiche d'une recette, le bouton <b>Planifier</b> l'ajoute directement à un jour.</p>
  </div>`;
}

function DayRow({ date, today, past }) {
  return html`<div class=${`planner-day ${today ? 'today' : ''} ${past ? 'past' : ''}`}>
    <div class="planner-date"><span class="dow">${M.dayShort(date)}</span><span class="dnum num">${M.dayNum(date)}</span></div>
    ${M.SLOTS.map((s) => html`<${SlotCell} key=${s.id} date=${date} slot=${s} />`)}
  </div>`;
}

function SlotCell({ date, slot }) {
  const meal = M.getMeal(app.store, date, slot.id);
  const items = meal.items || [];
  const open = () => app.ui.openSheet({ type: 'slot', date, slot: slot.id });
  return html`<div class="slot-cell">
    <span class="slot-mobile-label"><${Icon} name=${slot.icon} size=${14} />${slot.label}</span>
    ${items.map((it, k) => {
      if (!it.r) return html`<button type="button" class="meal-chip text" key=${k} onClick=${() => app.ui.openSheet({ type: 'mealItem', date, slot: slot.id, index: k })}>
        <${Icon} name="notebook-pen" size=${15} /><span class="ellipsis">${it.t}</span></button>`;
      const r = M.getRecipe(app.store, it.r);
      return html`<button type="button" class="meal-chip" key=${k} onClick=${() => app.ui.openSheet({ type: 'mealItem', date, slot: slot.id, index: k })}>
        ${r ? html`<${RecipeVisual} recipe=${r} size="mini" />` : null}
        <span class="meal-chip-text"><span class="ellipsis">${r ? r.name : 'Recette supprimée'}</span>
          <span class="tiny muted">${it.s || r?.servings || 4} pers.</span></span></button>`;
    })}
    <button type="button" class="slot-add" onClick=${open} aria-label=${`Ajouter au ${slot.label.toLowerCase()} du ${M.dayLong(date)} ${M.dayNum(date)}`}>
      <${Icon} name="plus" size=${16} />${items.length ? '' : html`<span>Ajouter</span>`}</button>
  </div>`;
}

// ------------------------------------------------------------------ choisir une recette pour un créneau

export function SlotSheet({ date, slot }) {
  useRev();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [servings, setServings] = useState(4);
  const [text, setText] = useState('');
  const all = M.allRecipes(app.store);
  const list = M.filterRecipes(app.store, all, { q, cat });
  const slotLabel = slot === 'midi' ? 'midi' : 'soir';
  const add = (item) => {
    M.addToMeal(app.store, date, slot, item);
    app.ui.closeSheet();
  };
  return html`<${Sheet} title=${`${M.dayLong(date)} ${M.dayNum(date)}, ${slotLabel}`}>
    <div class="stack">
      <div class="row"><span style="flex:1">Nombre de personnes</span>
        <${Stepper} label="Personnes" value=${servings} min=${1} max=${40} onChange=${(v) => setServings(Math.max(1, v || 1))} /></div>
      <div class="search-box">
        <${Icon} name="search" size=${18} class="muted" />
        <input class="search-input" type="search" placeholder="Rechercher" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} aria-label="Rechercher une recette" />
      </div>
      <${Chips} label="Catégorie" value=${cat} onChange=${setCat} options=${[{ value: 'all', label: 'Toutes' }, { value: 'fav', label: 'Favoris', icon: 'heart' },
        { value: 'mine', label: 'Mes recettes', icon: 'chef-hat' }, ...M.CATEGORIES.filter((c) => c.id !== 'autre').map((c) => ({ value: c.id, label: c.short || c.name }))]} />
      <div class="panel-flat">${list.length ? html`<div class="list pick-list">${list.map((r) => html`<${RecipeRow} key=${r.id} recipe=${r}
          onClick=${() => add({ r: r.id, s: servings })} right=${html`<${Icon} name="plus" size=${18} class="muted" />`} />`)}</div>`
        : html`<${Empty} icon="search" text="Aucune recette." />`}</div>
      <form class="row" onSubmit=${(e) => { e.preventDefault(); if (text.trim()) add({ t: text.trim().slice(0, 120) }); }}>
        <input class="input" style="flex:1" placeholder="Ou un texte : restes, resto, chez mamie…" value=${text} onInput=${(e) => setText(e.currentTarget.value)} />
        <button class="btn secondary" type="submit" disabled=${!text.trim()}>Ajouter</button>
      </form>
    </div>
  </${Sheet}>`;
}

// ------------------------------------------------------------------ un plat du planning

export function MealItemSheet({ date, slot, index }) {
  useRev();
  const meal = M.getMeal(app.store, date, slot);
  const it = meal.items?.[index];
  if (!it) return null;
  const r = it.r ? M.getRecipe(app.store, it.r) : null;
  const update = (patch) => {
    const items = meal.items.map((x, k) => (k === index ? { ...x, ...patch } : x));
    M.setMealItems(app.store, date, slot, items);
  };
  const removeIt = () => {
    M.setMealItems(app.store, date, slot, meal.items.filter((_, k) => k !== index));
    app.ui.closeSheet();
  };
  const move = (toDate, toSlot) => {
    M.setMealItems(app.store, date, slot, meal.items.filter((_, k) => k !== index));
    M.addToMeal(app.store, toDate, toSlot, it);
    app.ui.closeSheet();
    app.ui.toast({ message: `Déplacé au ${M.dayLong(toDate).toLowerCase()} ${toSlot === 'midi' ? 'midi' : 'soir'}` });
  };
  const other = slot === 'midi' ? 'soir' : 'midi';
  return html`<${Sheet} title=${r ? r.name : it.t}
    footer=${html`<button class="btn danger" type="button" onClick=${removeIt}><${Icon} name="trash-2" size=${18} />Retirer du planning</button>`}>
    <div class="stack">
      <p class="small muted" style="margin:0">${M.dayLong(date)} ${M.dayNum(date)}, ${slot}</p>
      ${r ? html`<div class="row"><span style="flex:1">Nombre de personnes</span>
          <${Stepper} label="Personnes" value=${it.s || r.servings || 4} min=${1} max=${40} onChange=${(v) => update({ s: Math.max(1, v || 1) })} /></div>
        <button class="btn secondary" type="button" onClick=${() => { app.ui.closeSheet(); app.ui.navigate('recette', { id: r.id }); }}>
          <${Icon} name="book-open" size=${18} />Ouvrir la recette</button>` : null}
      <div class="stack" style="gap:6px">
        <span class="small strong">Déplacer</span>
        <div class="row wrap">
          <button class="chip" type="button" onClick=${() => move(date, other)}>Au ${other} du même jour</button>
          <button class="chip" type="button" onClick=${() => move(M.addDays(date, -1), slot)}>La veille</button>
          <button class="chip" type="button" onClick=${() => move(M.addDays(date, 1), slot)}>Le lendemain</button>
        </div>
      </div>
    </div>
  </${Sheet}>`;
}
