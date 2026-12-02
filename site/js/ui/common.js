// Éléments propres aux recettes : visuel (photo ou illustration), carte, temps, liens extérieurs, photo.

import { html, Icon, useRev, useEffect, useState } from './core.js';
import { app } from '../app-state.js';
import * as M from '../model.js';
import { fileToPhoto, pickImage } from '../photo.js';
import { photoUrl, cachedPhotoUrl, uploadPhoto, removePhoto } from '../cloud.js';

/** Lien d'affichage d'une photo : aperçu local (url) ou fichier de la salle (path, lien signé). */
export function usePhotoSrc(photo) {
  const local = photo?.url || null;
  const path = photo?.path || null;
  const [src, setSrc] = useState(local || (path && cachedPhotoUrl(path)) || null);
  useEffect(() => {
    if (local) { setSrc(local); return undefined; }
    if (!path) { setSrc(null); return undefined; }
    let alive = true;
    const c = cachedPhotoUrl(path);
    if (c) setSrc(c);
    else photoUrl(path).then((u) => { if (alive) setSrc(u); });
    return () => { alive = false; };
  }, [local, path]);
  return src;
}

/** Photo du plat si elle existe, sinon une illustration aux couleurs de la catégorie. */
export function RecipeVisual({ recipe, size = 'card', photo }) {
  const ph = photo === undefined ? M.photoOf(app.store, recipe.id) : photo;
  const src = usePhotoSrc(ph);
  const cat = M.CAT[recipe.cat] || M.CAT.autre;
  if (ph && src) {
    return html`<div class=${`visual ${size} has-photo`}>
      <img src=${src} alt=${`Photo : ${recipe.name}`} loading="lazy" decoding="async" />
    </div>`;
  }
  const icon = recipe.icon || cat.icon;
  return html`<div class=${`visual ${size} illus hue-${cat.hue}`} aria-hidden="true">
    <span class="illus-bg"><${Icon} name=${cat.icon} size=${size === 'hero' ? 140 : 84} stroke=${1.2} /></span>
    <span class="illus-plate"><${Icon} name=${icon} size=${size === 'hero' ? 64 : size === 'thumb' ? 22 : 40} stroke=${1.6} /></span>
  </div>`;
}

export function CatTag({ cat }) {
  const c = M.CAT[cat] || M.CAT.autre;
  return html`<span class=${`tag cat hue-${c.hue}`}><${Icon} name=${c.icon} size=${13} />${c.short || c.name}</span>`;
}

export function TimeTag({ recipe }) {
  if (!M.totalTime(recipe)) return null;
  return html`<span class="tag"><${Icon} name="clock" size=${13} />${M.fmtMinutes(M.totalTime(recipe))}</span>`;
}

/** Carte de recette dans les listes (lien vers la fiche). */
export function RecipeCard({ recipe }) {
  const fav = M.isFav(app.store, recipe.id);
  return html`<a class="recipe-card" href=${`#/recette?id=${encodeURIComponent(recipe.id)}`}>
    <${RecipeVisual} recipe=${recipe} />
    <div class="recipe-card-body">
      <div class="recipe-card-title">${recipe.name}</div>
      <div class="tags">
        <${TimeTag} recipe=${recipe} />
        <${CatTag} cat=${recipe.cat} />
        ${recipe.veg ? html`<span class="tag good"><${Icon} name="sprout" size=${13} />Végé</span>` : null}
        ${recipe.protein ? html`<span class="tag accent">${recipe.protein} g prot.</span>` : null}
      </div>
    </div>
    ${fav ? html`<span class="fav-dot" title="Favori"><${Icon} name="heart" size=${15} /></span>` : null}
  </a>`;
}

/** Ligne compacte (planning, choix d'une recette). */
export function RecipeRow({ recipe, onClick, right }) {
  return html`<button type="button" class="list-item recipe-row" onClick=${onClick}>
    <${RecipeVisual} recipe=${recipe} size="thumb" />
    <span class="main-text"><span class="title-text">${recipe.name}</span>
      <span class="sub-text">${M.fmtMinutes(M.totalTime(recipe))} · ${(M.CAT[recipe.cat] || M.CAT.autre).short || (M.CAT[recipe.cat] || M.CAT.autre).name}</span></span>
    ${right}
  </button>`;
}

export function downloadFile(name, mime, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Partage (menu du téléphone) ou, à défaut, copie dans le presse-papiers. */
export async function shareOrCopy({ title, text, url }) {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancel'; }
  }
  try { await navigator.clipboard.writeText(url ? `${text ? `${text} ` : ''}${url}` : text); return 'copied'; } catch { return 'fail'; }
}

export function openExternal(url) {
  if (!url) return;
  window.open(url, '_blank', 'noopener');
}

// Une recette copiée peut partager la photo de l'originale : on ne supprime le fichier que s'il ne sert plus.
const usedElsewhere = (path, recipeId) => app.store.list('photo').some((p) => p.path === path && p.recipeId !== recipeId);

/** Envoie une photo dans le stockage de la salle et l'associe à la recette (remplace l'ancienne). */
export async function savePhoto(recipeId, photo) {
  const old = M.photoOf(app.store, recipeId);
  if (!photo) {
    M.setPhoto(app.store, recipeId, null);
    if (old?.path && !usedElsewhere(old.path, recipeId)) removePhoto(old.path);
    return;
  }
  const path = await uploadPhoto(app.room.id, recipeId, photo.blob);
  M.setPhoto(app.store, recipeId, { path, w: photo.w, h: photo.h });
  if (old?.path && old.path !== path && !usedElsewhere(old.path, recipeId)) removePhoto(old.path);
}

/** Choisit une photo (galerie ou appareil photo), la réduit et l'enregistre pour la recette. */
export async function choosePhoto(recipeId) {
  const file = await pickImage();
  if (!file) return false;
  let photo;
  try {
    photo = await fileToPhoto(file);
  } catch {
    app.ui.toast({ message: "Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG.", kind: 'warn', icon: 'circle-alert' });
    return false;
  }
  app.ui.toast({ message: 'Envoi de la photo…', icon: 'upload' });
  try {
    await savePhoto(recipeId, photo);
    app.ui.toast({ message: 'Photo enregistrée', icon: 'camera' });
    return true;
  } catch (e) {
    app.ui.toast({ message: `La photo n'a pas pu être envoyée : ${e.message}`, kind: 'warn', icon: 'circle-alert' });
    return false;
  }
}

/** Petit composant qui se redessine quand les données changent. */
export function Live({ children }) {
  useRev();
  return typeof children === 'function' ? children() : children;
}
