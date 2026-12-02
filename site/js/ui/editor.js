// Éditeur de recette : créer une recette, modifier les siennes, ou copier une recette intégrée pour l'adapter.

import { html, Icon, Field, Select, Stepper, Switch, SectionHead, useState, useRef } from './core.js';
import { app } from '../app-state.js';
import * as M from '../model.js';
import { RecipeVisual, savePhoto } from './common.js';
import { fileToPhoto, pickImage } from '../photo.js';

const blankIng = () => ({ q: '', u: '', n: '' });

function fromRecipe(r) {
  return {
    name: r.name || '', cat: r.cat || 'autre', prep: r.prep || 0, cook: r.cook || 0, rest: r.rest || 0, servings: r.servings || 4,
    veg: !!r.veg, desc: r.desc || '', tip: r.tip || '', url: r.source?.url || '', icon: r.icon || null,
    ingredients: (r.ingredients?.length ? r.ingredients : [blankIng()]).map((i) => ({ q: i.q == null || i.q === '' ? '' : String(Math.round(i.q * 1000) / 1000).replace('.', ','), u: i.u || '', n: i.n || '' })),
    steps: r.steps?.length ? [...r.steps] : [''],
  };
}

export function EditorScreen({ params }) {
  const editing = params.id ? M.getRecipe(app.store, params.id) : null;
  const source = !editing && params.from ? M.getRecipe(app.store, params.from) : null;
  const base = editing || source;
  const [f, setF] = useState(() => (base ? { ...fromRecipe(base), name: source ? `${base.name} (ma version)` : base.name }
    : { ...fromRecipe({ servings: 4 }), cat: 'autre' }));
  const [photo, setPhoto] = useState(() => (base ? M.photoOf(app.store, base.id) : null));
  const [errors, setErrors] = useState({});
  const [bulk, setBulk] = useState(null);
  const nameRef = useRef();

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setIng = (k, patch) => set({ ingredients: f.ingredients.map((x, i) => (i === k ? { ...x, ...patch } : x)) });
  const setStep = (k, v) => set({ steps: f.steps.map((x, i) => (i === k ? v : x)) });
  const moveStep = (k, d) => {
    const s = [...f.steps];
    const j = k + d;
    if (j < 0 || j >= s.length) return;
    [s[k], s[j]] = [s[j], s[k]];
    set({ steps: s });
  };

  const addPhoto = async () => {
    const file = await pickImage();
    if (!file) return;
    try { setPhoto(await fileToPhoto(file)); } catch {
      app.ui.toast({ message: "Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG.", kind: 'warn', icon: 'circle-alert' });
    }
  };

  const importBulk = () => {
    const lines = String(bulk || '').split(/\r?\n/).map((l) => M.parseIngredientLine(l)).filter(Boolean)
      .map((i) => ({ q: i.q == null ? '' : String(i.q).replace('.', ','), u: i.u, n: i.n }));
    if (lines.length) set({ ingredients: [...f.ingredients.filter((i) => i.n.trim()), ...lines] });
    setBulk(null);
  };

  const [saving, setSaving] = useState(false);
  const save = async (e) => {
    e?.preventDefault();
    if (saving) return;
    const err = {};
    const name = f.name.trim();
    if (!name) err.name = 'Donne un nom à ta recette.';
    const ingredients = f.ingredients.filter((i) => i.n.trim()).map((i) => {
      const q = String(i.q).trim() ? M.parseQty(i.q) : null;
      return { q, u: q == null ? '' : i.u, n: i.n.trim().slice(0, 160) };
    });
    const badQty = f.ingredients.some((i) => i.n.trim() && String(i.q).trim() && M.parseQty(i.q) == null);
    if (badQty) err.ing = 'Une quantité n\'est pas un nombre (ex. 200, 1,5 ou 1/2).';
    const steps = f.steps.map((s) => s.trim()).filter(Boolean).map((s) => s.slice(0, 2000));
    let url = f.url.trim();
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    setErrors(err);
    if (Object.keys(err).length) {
      if (err.name) nameRef.current?.focus();
      return;
    }
    const data = {
      name: name.slice(0, 120), cat: f.cat, prep: Math.max(0, Math.round(f.prep || 0)), cook: Math.max(0, Math.round(f.cook || 0)),
      rest: Math.max(0, Math.round(f.rest || 0)), servings: Math.max(1, Math.round(f.servings || 4)), veg: !!f.veg,
      desc: f.desc.trim().slice(0, 400), tip: f.tip.trim().slice(0, 1000), ingredients, steps, icon: f.icon || null,
      source: url ? { url: url.slice(0, 500), label: '' } : null, createdAt: editing?.createdAt || Date.now(),
    };
    const id = app.store.put('recipe', editing ? { ...data, id: editing.id } : data, 'rc');
    const had = M.photoOf(app.store, id);
    try {
      setSaving(true);
      if (photo?.blob) await savePhoto(id, photo); // nouvelle photo choisie
      else if (photo?.path && (!had || had.path !== photo.path)) M.setPhoto(app.store, id, { path: photo.path, w: photo.w, h: photo.h }); // copie
      else if (!photo && had) await savePhoto(id, null);
    } catch (err) {
      app.ui.toast({ message: `Recette enregistrée, mais la photo n'a pas pu être envoyée : ${err.message}`, kind: 'warn', icon: 'circle-alert' });
    } finally {
      setSaving(false);
    }
    app.ui.toast({ message: editing ? 'Recette enregistrée' : 'Recette ajoutée', icon: 'circle-check' });
    app.ui.navigate('recette', { id });
  };

  const preview = { id: 'preview', name: f.name || 'Ma recette', cat: f.cat, icon: f.icon };
  const total = (f.prep || 0) + (f.cook || 0) + (f.rest || 0);

  return html`<form class="screen editor" onSubmit=${save} novalidate>
    <div class="screen-head">
      <button class="icon-btn back" type="button" aria-label="Annuler" onClick=${() => (history.length > 1 ? history.back() : app.ui.navigate('accueil'))}><${Icon} name="chevron-left" /></button>
      <h1 class="title" style="flex:1">${editing ? 'Modifier la recette' : source ? 'Copier la recette' : 'Nouvelle recette'}</h1>
      <button class="btn primary only-desktop" type="submit"><${Icon} name="check" size=${18} />Enregistrer</button>
    </div>
    ${source ? html`<div class="banner"><${Icon} name="info" /><div>Tu modifies une copie de « ${source.name} ». La recette d'origine reste dans le catalogue.</div></div>` : null}

    <div class="editor-grid">
      <div class="stack" style="gap:18px">
        <section class="panel panel-pad stack">
          <${Field} label="Nom de la recette" error=${errors.name}>${(fid) => html`<input id=${fid} ref=${nameRef} class="input" maxlength="120"
            aria-invalid=${errors.name ? 'true' : undefined} value=${f.name} onInput=${(e) => set({ name: e.currentTarget.value })} placeholder="Ex. : Gratin de pâtes de maman" />`}</${Field}>
          <div class="grid-2">
            <${Field} label="Catégorie">${(fid) => html`<${Select} id=${fid} value=${f.cat} onChange=${(v) => set({ cat: v })}
              options=${M.CATEGORIES.map((c) => ({ value: c.id, label: c.name }))} />`}</${Field}>
            <${Field} label="Recette pour">${() => html`<div class="row"><${Stepper} label="Personnes" value=${f.servings} min=${1} max=${40}
              onChange=${(v) => set({ servings: Math.max(1, v || 1) })} /><span class="small">pers.</span></div>`}</${Field}>
          </div>
          <div class="grid-3">
            <${Field} label="Prépa (min)">${(fid) => html`<input id=${fid} class="input num" inputmode="numeric" value=${f.prep || ''}
              onInput=${(e) => set({ prep: parseInt(e.currentTarget.value, 10) || 0 })} placeholder="0" />`}</${Field}>
            <${Field} label="Cuisson (min)">${(fid) => html`<input id=${fid} class="input num" inputmode="numeric" value=${f.cook || ''}
              onInput=${(e) => set({ cook: parseInt(e.currentTarget.value, 10) || 0 })} placeholder="0" />`}</${Field}>
            <${Field} label="Repos (min)">${(fid) => html`<input id=${fid} class="input num" inputmode="numeric" value=${f.rest || ''}
              onInput=${(e) => set({ rest: parseInt(e.currentTarget.value, 10) || 0 })} placeholder="0" />`}</${Field}>
          </div>
          <p class="small muted" style="margin:-4px 0 0">Temps total : <b>${M.fmtMinutes(total)}</b></p>
          <${Switch} checked=${f.veg} onChange=${(v) => set({ veg: v })} label="Végétarien" />
          <${Field} label="Description courte (facultatif)">${(fid) => html`<input id=${fid} class="input" maxlength="400" value=${f.desc}
            onInput=${(e) => set({ desc: e.currentTarget.value })} placeholder="Ex. : Le plat réconfortant du dimanche soir" />`}</${Field}>
        </section>

        <section class="section">
          <${SectionHead} title="Ingrédients">
            <button class="link-btn" type="button" onClick=${() => setBulk(bulk == null ? '' : null)}>${bulk == null ? 'Coller une liste' : 'Fermer'}</button>
          </${SectionHead}>
          ${bulk != null ? html`<div class="panel panel-pad stack">
            <p class="small muted" style="margin:0">Une ligne par ingrédient, par exemple « 200 g de farine », « 3 œufs », « 1 c. à s. d'huile ».</p>
            <textarea class="textarea" rows="6" value=${bulk} onInput=${(e) => setBulk(e.currentTarget.value)} placeholder=${'200 g de farine\n3 œufs\n25 cl de lait'}></textarea>
            <button class="btn secondary sm" type="button" style="align-self:flex-start" onClick=${importBulk}>Ajouter ces ingrédients</button>
          </div>` : null}
          <div class="panel panel-pad stack" style="gap:8px">
            <div class="ing-edit-head small muted"><span>Quantité</span><span>Unité</span><span>Ingrédient</span><span></span></div>
            ${f.ingredients.map((i, k) => html`<div class="ing-edit" key=${k}>
              <input class="input num" inputmode="decimal" aria-label="Quantité" placeholder="—" value=${i.q} onInput=${(e) => setIng(k, { q: e.currentTarget.value })} />
              <${Select} ariaLabel="Unité" value=${i.u} onChange=${(v) => setIng(k, { u: v })} options=${M.UNITS.map((u) => ({ value: u, label: u || 'pièce(s)' }))} />
              <input class="input" aria-label="Ingrédient" placeholder="Ingrédient" value=${i.n} onInput=${(e) => setIng(k, { n: e.currentTarget.value })}
                onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (k === f.ingredients.length - 1) set({ ingredients: [...f.ingredients, blankIng()] }); } }} />
              <button class="icon-btn sm" type="button" aria-label="Retirer" onClick=${() => set({ ingredients: f.ingredients.length > 1 ? f.ingredients.filter((_, j) => j !== k) : [blankIng()] })}>
                <${Icon} name="x" size=${17} /></button>
            </div>`)}
            ${errors.ing ? html`<div class="error small" role="alert" style="color:var(--neg)">${errors.ing}</div>` : null}
            <button class="btn ghost sm" type="button" style="align-self:flex-start" onClick=${() => set({ ingredients: [...f.ingredients, blankIng()] })}>
              <${Icon} name="plus" size=${17} />Ajouter un ingrédient</button>
            <p class="tiny muted" style="margin:0">Laisse la quantité vide pour « sel, poivre » ou « persil ». Les quantités s'adaptent au nombre de personnes et alimentent la liste de courses.</p>
          </div>
        </section>

        <section class="section">
          <${SectionHead} title="Étapes" />
          <div class="panel panel-pad stack" style="gap:10px">
            ${f.steps.map((s, k) => html`<div class="step-edit" key=${k}>
              <span class="step-num">${k + 1}</span>
              <textarea class="textarea" rows="2" aria-label=${`Étape ${k + 1}`} value=${s} onInput=${(e) => setStep(k, e.currentTarget.value)}
                placeholder=${k === 0 ? 'Ex. : Préchauffe le four à 180 °C.' : 'Étape suivante'}></textarea>
              <div class="step-tools">
                <button class="icon-btn sm" type="button" aria-label="Monter" disabled=${k === 0} onClick=${() => moveStep(k, -1)}><${Icon} name="arrow-up" size=${16} /></button>
                <button class="icon-btn sm" type="button" aria-label="Descendre" disabled=${k === f.steps.length - 1} onClick=${() => moveStep(k, 1)}><${Icon} name="arrow-down" size=${16} /></button>
                <button class="icon-btn sm" type="button" aria-label="Retirer" onClick=${() => set({ steps: f.steps.length > 1 ? f.steps.filter((_, j) => j !== k) : [''] })}><${Icon} name="x" size=${16} /></button>
              </div>
            </div>`)}
            <button class="btn ghost sm" type="button" style="align-self:flex-start" onClick=${() => set({ steps: [...f.steps, ''] })}>
              <${Icon} name="plus" size=${17} />Ajouter une étape</button>
          </div>
        </section>
      </div>

      <div class="stack" style="gap:18px">
        <section class="section">
          <${SectionHead} title="Photo du plat" />
          <div class="panel panel-pad stack">
            <${RecipeVisual} recipe=${preview} size="hero" photo=${photo} />
            <div class="row wrap">
              <button class="btn secondary sm" type="button" onClick=${addPhoto}><${Icon} name=${photo ? 'camera' : 'image-plus'} size=${17} />${photo ? 'Changer la photo' : 'Ajouter une photo'}</button>
              ${photo ? html`<button class="btn ghost sm" type="button" onClick=${() => setPhoto(null)}>Retirer</button>` : null}
            </div>
            <p class="tiny muted" style="margin:0">Sur le téléphone, tu peux prendre la photo directement ou la choisir dans la galerie. Elle est réduite avant l'envoi et seuls les membres de la salle peuvent la voir.</p>
          </div>
        </section>
        <section class="section">
          <${SectionHead} title="En plus" />
          <div class="panel panel-pad stack">
            <${Field} label="Astuce (facultatif)">${(fid) => html`<textarea id=${fid} class="textarea" rows="3" value=${f.tip} onInput=${(e) => set({ tip: e.currentTarget.value })}
              placeholder="Une variante, un conseil de cuisson…"></textarea>`}</${Field}>
            <${Field} label="Lien vers la recette d'origine (facultatif)">${(fid) => html`<input id=${fid} class="input" inputmode="url" autocapitalize="off" spellcheck="false"
              value=${f.url} onInput=${(e) => set({ url: e.currentTarget.value })} placeholder="https://…" />`}</${Field}>
          </div>
        </section>
        <button class="btn primary block" type="submit" disabled=${saving}><${Icon} name="check" size=${18} />${saving ? 'Envoi…' : editing ? 'Enregistrer' : 'Ajouter la recette'}</button>
      </div>
    </div>
  </form>`;
}
