// Photos des plats : réduites dans le navigateur avant l'envoi (JPEG, 1280 px au plus, environ 150 à
// 300 Ko), pour rester loin des limites gratuites de Supabase (1 Go de photos, 5 Go de trafic par mois).

const MAX_SIDE = 1280;
const QUALITY = 0.8;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('format')); };
    img.src = url;
  });
}

/** Fichier image choisi par l'utilisateur -> { blob (JPEG), url (aperçu local), w, h }. */
export async function fileToPhoto(file) {
  if (!file) throw new Error('aucun fichier');
  let source;
  let w;
  let h;
  try {
    // createImageBitmap applique l'orientation EXIF des photos prises au téléphone
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = source.width;
    h = source.height;
  } catch {
    source = await loadImage(file);
    w = source.naturalWidth;
    h = source.naturalHeight;
  }
  if (!w || !h) throw new Error('format');
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  source.close?.();
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('format'))), 'image/jpeg', QUALITY));
  return { blob, url: URL.createObjectURL(blob), w: cw, h: ch };
}

/** Ouvre le sélecteur de fichiers (galerie / appareil photo sur le téléphone). */
export function pickImage() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    let done = false;
    const finish = (f) => { if (done) return; done = true; input.remove(); resolve(f || null); };
    input.addEventListener('change', () => finish(input.files?.[0]));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
