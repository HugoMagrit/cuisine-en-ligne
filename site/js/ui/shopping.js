// Liste de courses : calculée à partir du planning (recettes × nombre de personnes), rangée par rayon,
// à cocher au magasin sur le téléphone. On peut y ajouter des articles à la main.

import { html, Icon, Segmented, Empty, useState, useRev } from './core.js';
import { app } from '../app-state.js';
import * as M from '../model.js';
import { fmtDayShort } from '../format.js';
import { downloadFile } from './common.js';

let lastRange = 'week';

export function ShoppingScreen({ params }) {
  useRev();
  const [kind, setKind] = useState(params.w ? 'custom' : lastRange);
  const [newItem, setNewItem] = useState('');
  const [showPantry, setShowPantry] = useState(false);
  const t = M.today();

  let range;
  if (kind === 'custom' && params.w) {
    const end = M.addDays(params.w, 6);
    range = { from: params.w < t ? t : params.w, to: end };
  } else {
    range = M.shoppingRange(kind === 'custom' ? 'week' : kind, t);
  }
  const setRange = (k) => { lastRange = k; setKind(k); };

  const { items, dishes } = M.buildShoppingList(app.store, range.from, range.to);
  const checked = M.getChecked(app.store, range.from, range.to);
  const manual = app.store.list('shopitem').sort((a, b) => (a.at || 0) - (b.at || 0));
  const main = items.filter((i) => i.aisle !== 'placard');
  const pantry = items.filter((i) => i.aisle === 'placard');
  const left = main.filter((i) => !checked[i.key]).length + manual.filter((m) => !m.checked).length;

  const toggle = (key) => M.setChecked(app.store, range.from, range.to, key, !checked[key]);
  const addManual = (e) => {
    e.preventDefault();
    const name = newItem.trim();
    if (!name) return;
    app.store.put('shopitem', { name: name.slice(0, 120), checked: false, at: Date.now() }, 'si');
    setNewItem('');
  };
  const clearDone = () => {
    for (const m of manual) if (m.checked) app.store.remove(m.id);
    M.resetChecked(app.store, range.from, range.to);
    app.ui.toast({ message: 'Cases décochées, articles ajoutés à la main et cochés retirés' });
  };
  const copy = async () => {
    const lines = [`Courses du ${fmtDayShort(range.from)} au ${fmtDayShort(range.to)}`];
    for (const a of M.AISLES) {
      const group = a.id === 'autre' ? manual.filter((m) => !m.checked).map((m) => m.name)
        : main.filter((i) => i.aisle === a.id && !checked[i.key]).map((i) => { const p = M.ingredientParts({ ...i, n: i.name }); return p.qty ? `${p.qty} ${p.name}` : p.name; });
      if (!group.length) continue;
      lines.push('', a.label.toUpperCase(), ...group.map((g) => `- ${g}`));
    }
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      app.ui.toast({ message: 'Liste copiée : colle-la dans un message ou une note' });
    } catch {
      downloadFile(`Courses_${range.from}.txt`, 'text/plain;charset=utf-8', text);
    }
  };

  const Line = ({ item }) => {
    const p = M.ingredientParts({ ...item, n: item.name });
    const on = !!checked[item.key];
    const recipes = [...new Set(item.uses.map((u) => u.recipe))];
    return html`<li><label class=${`shop-line ${on ? 'done' : ''}`}>
      <input type="checkbox" checked=${on} onChange=${() => toggle(item.key)} />
      <span class="shop-text"><span><b class="num">${p.qty}</b>${p.qty ? ' ' : ''}${p.name}</span>
        <span class="tiny muted ellipsis">${recipes.join(' · ')}</span></span></label></li>`;
  };

  return html`<div class="screen">
    <div class="screen-head">
      <h1 class="title" style="flex:1">Courses</h1>
      <button class="icon-btn" type="button" aria-label="Copier la liste" title="Copier la liste" onClick=${copy}><${Icon} name="copy" /></button>
    </div>

    <div class="stack" style="gap:8px">
      <${Segmented} label="Période" value=${kind === 'custom' ? 'custom' : kind} onChange=${setRange}
        options=${[{ value: 'week', label: 'Cette semaine' }, { value: 'next', label: 'La suivante' }, { value: '7d', label: '7 jours' },
          ...(params.w ? [{ value: 'custom', label: `Sem. du ${fmtDayShort(params.w)}` }] : [])]} />
      <p class="small muted" style="margin:0">Du ${fmtDayShort(range.from)} au ${fmtDayShort(range.to)} · ${dishes} plat${dishes > 1 ? 's' : ''} planifié${dishes > 1 ? 's' : ''}
        · <b>${left}</b> article${left > 1 ? 's' : ''} à acheter</p>
    </div>

    <form class="row" onSubmit=${addManual}>
      <input class="input" style="flex:1" placeholder="Ajouter un article (papier toilette, café…)" value=${newItem} onInput=${(e) => setNewItem(e.currentTarget.value)} />
      <button class="btn primary" type="submit" disabled=${!newItem.trim()} aria-label="Ajouter"><${Icon} name="plus" size=${18} /></button>
    </form>

    ${!dishes && !manual.length ? html`<div class="panel"><${Empty} icon="shopping-cart" text="Rien à acheter pour cette période : planifie des repas et la liste se remplit toute seule.">
        <a class="btn primary" href="#/planning"><${Icon} name="calendar-days" size=${18} />Ouvrir le planning</a></${Empty}></div>` : null}

    <div class="shop-groups">
      ${manual.length ? html`<section class="panel shop-group">
        <h2 class="shop-head"><${Icon} name="pencil" size=${17} />Ajouté à la main</h2>
        <ul class="shop-list">${manual.map((m) => html`<li key=${m.id}><div class=${`shop-line ${m.checked ? 'done' : ''}`}>
          <input type="checkbox" checked=${!!m.checked} aria-label=${m.name}
            onChange=${() => app.store.put('shopitem', { id: m.id, name: m.name, at: m.at, checked: !m.checked })} />
          <span class="shop-text" style="flex:1">${m.name}</span>
          <button class="icon-btn sm" type="button" aria-label=${`Supprimer ${m.name}`} onClick=${() => app.store.remove(m.id)}><${Icon} name="x" size=${16} /></button>
        </div></li>`)}</ul>
      </section>` : null}

      ${M.AISLES.filter((a) => !['placard', 'autre'].includes(a.id)).map((a) => {
        const group = main.filter((i) => i.aisle === a.id).sort((x, y) => (checked[x.key] ? 1 : 0) - (checked[y.key] ? 1 : 0));
        if (!group.length) return null;
        return html`<section class="panel shop-group" key=${a.id}>
          <h2 class="shop-head"><${Icon} name=${a.icon} size=${17} />${a.label}<span class="muted small">${group.filter((i) => !checked[i.key]).length}</span></h2>
          <ul class="shop-list">${group.map((i) => html`<${Line} key=${i.key} item=${i} />`)}</ul>
        </section>`;
      })}

      ${pantry.length ? html`<section class="panel shop-group pantry">
        <button type="button" class="shop-head as-btn" aria-expanded=${String(showPantry)} onClick=${() => setShowPantry(!showPantry)}>
          <${Icon} name="archive" size=${17} />Placard : vérifie que tu en as<span class="muted small">${pantry.length}</span>
          <${Icon} name=${showPantry ? 'chevron-up' : 'chevron-down'} size=${18} /></button>
        ${showPantry ? html`<ul class="shop-list">${pantry.map((i) => html`<${Line} key=${i.key} item=${i} />`)}</ul>` : null}
      </section>` : null}
    </div>

    ${dishes || manual.length ? html`<div class="row wrap">
      <button class="btn secondary sm" type="button" onClick=${clearDone}><${Icon} name="rotate-ccw" size=${16} />Remettre à zéro</button>
    </div>` : null}
    <p class="tiny muted" style="margin:0">Les quantités sont additionnées quand le même ingrédient sert à plusieurs recettes. Les cases cochées se synchronisent : coche au magasin sur le téléphone.</p>
  </div>`;
}

