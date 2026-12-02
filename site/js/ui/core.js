// Briques d'interface partagées : icônes, pastilles, feuilles, contrôles de formulaire.

import { h, Fragment } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import htm from 'htm';
import { ICONS } from '../icons.js';
import { app } from '../app-state.js';

export const html = htm.bind(h);
export { h, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState };

/** Re-dessine le composant à chaque modification des données. Renvoie le numéro de révision. */
export function useRev() {
  const [rev, setRev] = useState(app.store.rev);
  useEffect(() => app.store.subscribe((s) => setRev(s.rev)), []);
  return rev;
}

export function useSyncState() {
  const [st, setSt] = useState(app.sync.state);
  useEffect(() => app.sync.subscribe(setSt), []);
  return st;
}

export function useMediaQuery(q) {
  const mq = useMemo(() => window.matchMedia(q), [q]);
  const [m, setM] = useState(mq.matches);
  useEffect(() => {
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [mq]);
  return m;
}

export function Icon({ name, size = 20, stroke = 1.8, class: cls, label }) {
  return html`<svg class=${cls} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width=${stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden=${label ? undefined : 'true'}
    role=${label ? 'img' : undefined} aria-label=${label} dangerouslySetInnerHTML=${{ __html: ICONS[name] || ICONS.shapes }} />`;
}

/**
 * Une ligne qui ne déborde jamais : si son contenu est plus large que la place disponible
 * (gros montant, petit écran, grande taille de police d'Android), il est réduit pour tenir.
 * La réduction passe par `zoom`, qui s'applique après le grossissement du texte par Android.
 */
export function FitLine({ children, class: cls = '' }) {
  const box = useRef();
  const line = useRef();
  useLayoutEffect(() => {
    const b = box.current;
    const l = line.current;
    if (!b || !l) return undefined;
    const fit = () => {
      l.style.zoom = '';
      const avail = b.clientWidth;
      const need = l.getBoundingClientRect().width;
      if (avail > 0 && need > avail) l.style.zoom = String(Math.max(0.4, Math.floor((avail / need) * 1000) / 1000));
    };
    fit();
    // la police de l'interface peut finir de charger après le premier affichage
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => b.isConnected && fit());
    let lastW = b.clientWidth;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (b.clientWidth === lastW) return;
      lastW = b.clientWidth;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit); // hors du rappel : pas d'avertissement « ResizeObserver loop »
    });
    ro.observe(b);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  });
  return html`<div class=${`fit-line ${cls}`} ref=${box}><span class="fit-inner" ref=${line}>${children}</span></div>`;
}

/** Pastille colorée avec une icône (teinte décorative : l'icône et le texte portent le sens). */
export function Tile({ icon = 'shapes', hue = 'slate', size = '' }) {
  return html`<span class=${`tile ${size} hue-${hue}`} aria-hidden="true"><${Icon} name=${icon} size=${size === 'sm' ? 16 : size === 'lg' ? 24 : 19} /></span>`;
}

export function Empty({ icon = 'inbox', text, children }) {
  return html`<div class="empty">
    <span class="tile hue-green"><${Icon} name=${icon} size=${24} /></span>
    <p>${text}</p>
    ${children}
  </div>`;
}

// ------------------------------------------------------------------ feuilles

export function Sheet({ title, onClose = () => app.ui.closeSheet(), children, footer, labelledBy }) {
  const ref = useRef();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    const prev = document.activeElement;
    // place le focus dans la feuille (sauf si un champ a déjà autofocus)
    requestAnimationFrame(() => {
      if (!ref.current) return;
      if (!ref.current.contains(document.activeElement)) {
        const target = ref.current.querySelector('[autofocus]') || ref.current.querySelector('.sheet-body button, .sheet-body input, .sheet-body select');
        target?.focus({ preventScroll: true });
      }
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, []);
  return html`<${Fragment}>
    <div class="scrim" onClick=${onClose}></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label=${title} ref=${ref}>
      <div class="sheet-grip"></div>
      <header class="sheet-head">
        <h2 class="h2" id=${labelledBy}>${title}</h2>
        <button class="icon-btn" type="button" onClick=${onClose} aria-label="Fermer"><${Icon} name="x" /></button>
      </header>
      <div class="sheet-body">${children}</div>
      ${footer ? html`<footer class="sheet-foot">${footer}</footer>` : null}
    </section>
  </${Fragment}>`;
}

export function ConfirmSheet({ title, message, confirm = 'Confirmer', danger = false, onConfirm }) {
  return html`<${Sheet} title=${title}
    footer=${html`<button class="btn secondary" type="button" onClick=${() => app.ui.closeSheet()}>Annuler</button>
      <button class=${`btn ${danger ? 'danger' : 'primary'}`} style="flex:1" type="button"
        onClick=${() => { app.ui.closeSheet(); onConfirm(); }}>${confirm}</button>`}>
    <p style="margin:0;color:var(--ink-2)">${message}</p>
  </${Sheet}>`;
}

// ------------------------------------------------------------------ contrôles

export function Segmented({ options, value, onChange, label }) {
  return html`<div class="seg" role="group" aria-label=${label}>
    ${options.map((o) => html`<button type="button" aria-pressed=${String(o.value === value)} onClick=${() => onChange(o.value)}>${o.label}</button>`)}
  </div>`;
}

let fieldSeq = 0;
export function Field({ label, hint, error, children, id }) {
  const fid = useMemo(() => id || `f${++fieldSeq}`, [id]);
  const child = typeof children === 'function' ? children(fid) : children;
  return html`<div class="field">
    ${label ? html`<label for=${fid}>${label}</label>` : null}
    ${child}
    ${error ? html`<div class="error" role="alert">${error}</div>` : hint ? html`<div class="hint">${hint}</div>` : null}
  </div>`;
}

export function Switch({ checked, onChange, label, hint }) {
  return html`<label class="switch">
    <span class="text">${label}${hint ? html`<small>${hint}</small>` : null}</span>
    <input type="checkbox" role="switch" checked=${checked} onChange=${(e) => onChange(e.currentTarget.checked)} />
  </label>`;
}

export function Select({ value, onChange, options, id, ariaLabel }) {
  return html`<select class="select" id=${id} aria-label=${ariaLabel} value=${value ?? ''} onChange=${(e) => onChange(e.currentTarget.value)}>
    ${options.map((o) => html`<option value=${o.value} disabled=${o.disabled}>${o.label}</option>`)}
  </select>`;
}

export function SectionHead({ title, children }) {
  return html`<div class="section-head"><h2 class="h2">${title}</h2>${children}</div>`;
}

/** Nombre avec boutons − / + (séries, répétitions, charge, secondes). */
export function Stepper({ value, onChange, step = 1, min = 0, max = 9999, format = (v) => v, label, inputMode = 'numeric', parse, wide = false }) {
  const [text, setText] = useState(null);
  const clamp = (v) => Math.max(min, Math.min(max, Math.round(v * 1000) / 1000));
  const shown = text ?? (value == null ? '' : String(format(value)));
  const commit = (raw) => {
    setText(null);
    if (raw === '') return onChange(null);
    const v = parse ? parse(raw) : parseFloat(String(raw).replace(',', '.'));
    if (v != null && Number.isFinite(v)) onChange(clamp(v));
  };
  return html`<div class=${`stepper ${wide ? 'wide' : ''}`} role="group" aria-label=${label}>
    <button type="button" class="step-btn" aria-label=${`${label} : moins`} onClick=${() => onChange(clamp((value || 0) - step))}><${Icon} name="minus" size=${18} /></button>
    <input class="step-input num" inputmode=${inputMode} aria-label=${label} value=${shown}
      onInput=${(e) => setText(e.currentTarget.value)} onBlur=${(e) => commit(e.currentTarget.value.trim())}
      onKeyDown=${(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onFocus=${(e) => e.currentTarget.select()} />
    <button type="button" class="step-btn" aria-label=${`${label} : plus`} onClick=${() => onChange(clamp((value || 0) + step))}><${Icon} name="plus" size=${18} /></button>
  </div>`;
}

/** Re-dessine le composant toutes les « ms » millisecondes (chronos). Renvoie l'heure courante. */
export function useNow(ms = 250, enabled = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
  return now;
}

/** Puces de filtre (une seule valeur). */
export function Chips({ options, value, onChange, label }) {
  return html`<div class="chips" role="group" aria-label=${label}>
    ${options.map((o) => html`<button type="button" class="chip" aria-pressed=${String(o.value === value)} onClick=${() => onChange(o.value)}>
      ${o.icon ? html`<${Icon} name=${o.icon} size=${16} />` : null}${o.label}</button>`)}
  </div>`;
}
