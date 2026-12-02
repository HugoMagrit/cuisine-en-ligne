// Tout ce qui parle à Supabase : connexion, salles, synchronisation et photos.

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { SyncError } from './sync.js';

export const configured = !SUPABASE_URL.includes('VOTRE-PROJET') && !!window.supabase;

export const sb = configured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    // « pkce » : les liens reçus par e-mail reviennent avec ?code=… (et non dans le #), ce qui ne gêne
    // pas la navigation de l'appli.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  })
  : null;

/** Adresse de base du site (pour les liens d'e-mail et d'invitation). */
export const siteUrl = () => `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;

// ------------------------------------------------------------------ messages d'erreur en français

const AUTH_MESSAGES = [
  [/invalid login credentials/i, 'E-mail ou mot de passe incorrect.'],
  [/email not confirmed/i, "Ton adresse e-mail n'est pas encore confirmée : clique sur le lien reçu par e-mail."],
  [/user already registered|already been registered/i, 'Un compte existe déjà avec cet e-mail. Connecte-toi.'],
  [/password should be at least|password is too short|weak password/i, 'Mot de passe trop court : 8 caractères au minimum.'],
  [/rate limit|too many requests|security purposes/i, "Trop d'essais rapprochés. Patiente quelques minutes avant de réessayer."],
  [/unable to validate email|invalid email|email address .* is invalid/i, 'Adresse e-mail invalide.'],
  [/same password|should be different/i, "Le nouveau mot de passe doit être différent de l'ancien."],
  [/failed to fetch|network|load failed/i, 'Pas de connexion Internet.'],
  [/code d'invitation inconnu/i, "Code d'invitation inconnu. Vérifie-le auprès de la personne qui t'invite."],
];

export function frenchError(e) {
  const msg = String(e?.message || e || '');
  for (const [re, fr] of AUTH_MESSAGES) if (re.test(msg)) return fr;
  return msg || 'Une erreur est survenue.';
}

function check({ data, error }) {
  if (error) throw new Error(frenchError(error));
  return data;
}

// ------------------------------------------------------------------ compte

export async function getSession() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session || null;
}

export const onAuthChange = (fn) => sb?.auth.onAuthStateChange((event, session) => fn(event, session));

export async function signIn(email, password) {
  return check(await sb.auth.signInWithPassword({ email: email.trim(), password }));
}

export async function signUp(email, password, name) {
  const data = check(await sb.auth.signUp({
    email: email.trim(), password,
    options: { data: { name: String(name || '').trim().slice(0, 60) }, emailRedirectTo: siteUrl() },
  }));
  // Avec la confirmation d'e-mail activée, pas de session tant que le lien n'a pas été cliqué.
  return { needsConfirmation: !data.session, user: data.user };
}

export async function resendConfirmation(email) {
  return check(await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: siteUrl() } }));
}

export async function sendReset(email) {
  return check(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${siteUrl()}?reset=1` }));
}

export async function updatePassword(password) {
  return check(await sb.auth.updateUser({ password }));
}

export async function updateName(name) {
  check(await sb.auth.updateUser({ data: { name: String(name || '').trim().slice(0, 60) } }));
  check(await sb.rpc('set_display_name', { p_name: name }));
}

export async function signOut() {
  await sb.auth.signOut({ scope: 'local' });
}

export const displayName = (user) => (user?.user_metadata?.name || user?.email?.split('@')[0] || '').slice(0, 60);

// ------------------------------------------------------------------ salles

export async function myRooms() {
  return check(await sb.rpc('my_rooms')) || [];
}
export async function createRoom(name, user) {
  return check(await sb.rpc('create_room', { p_name: name, p_display_name: displayName(user) }));
}
export async function joinRoom(code, user) {
  return check(await sb.rpc('join_room', { p_code: code, p_display_name: displayName(user) }));
}
export async function renameRoom(id, name) {
  return check(await sb.rpc('rename_room', { p_room: id, p_name: name }));
}
export async function regenerateInvite(id) {
  return check(await sb.rpc('regenerate_invite', { p_room: id }));
}
export async function removeMember(id, userId) {
  return check(await sb.rpc('remove_member', { p_room: id, p_user: userId }));
}
export async function leaveRoom(id) {
  return check(await sb.rpc('leave_room', { p_room: id }));
}
export async function deleteRoom(id) {
  // Les photos d'abord (la base ne peut pas effacer les fichiers elle-même).
  try {
    const { data } = await sb.storage.from('photos').list(id, { limit: 1000 });
    if (data?.length) await sb.storage.from('photos').remove(data.map((f) => `${id}/${f.name}`));
  } catch { /* les fichiers orphelins ne sont lisibles par personne */ }
  return check(await sb.rpc('delete_room', { p_room: id }));
}
export async function members(id) {
  return check(await sb.from('room_members').select('user_id, role, display_name, joined_at').eq('room_id', id).order('joined_at')) || [];
}

export const inviteLink = (code) => `${siteUrl()}#/rejoindre?code=${encodeURIComponent(code)}`;

/** « ABCDEFGHJK » -> « ABCDE-FGHJK » */
export const fmtCode = (code) => (code ? `${code.slice(0, 5)}-${code.slice(5)}` : '');

// ------------------------------------------------------------------ synchro d'une salle

export function makeTransport(roomId) {
  return async ({ since, changes }) => {
    let res;
    try {
      res = await sb.rpc('sync_room', { p_room: roomId, p_since: since, p_changes: changes });
    } catch (e) {
      throw new SyncError('offline', frenchError(e));
    }
    const { data, error } = res;
    if (error) {
      const m = `${error.message || ''} ${error.code || ''}`;
      if (/failed to fetch|network|load failed/i.test(m) || error.status === 0) throw new SyncError('offline', 'Pas de connexion Internet.');
      if (/jwt|PGRST30|connexion requise/i.test(m)) throw new SyncError('unauthorized', 'Session expirée : reconnecte-toi.');
      if (/pas partie/i.test(m)) throw new SyncError('forbidden', "Tu ne fais plus partie de cette salle.");
      throw new SyncError('server', error.message || 'Erreur du serveur');
    }
    return data;
  };
}

// ------------------------------------------------------------------ photos (stockage privé, par salle)

const URL_CACHE_KEY = 'cuisine.photoUrls';
const URL_TTL = 7 * 24 * 3600; // lien signé valable 7 jours : le navigateur peut garder la photo en cache
let urlCache = (() => { try { return JSON.parse(localStorage.getItem(URL_CACHE_KEY) || '{}') || {}; } catch { return {}; } })();
const pending = new Map();

function saveUrlCache() {
  const now = Date.now();
  for (const [k, v] of Object.entries(urlCache)) if (v.exp < now) delete urlCache[k];
  try { localStorage.setItem(URL_CACHE_KEY, JSON.stringify(urlCache)); } catch { /* plein */ }
}

/** Lien (signé) pour afficher une photo. */
export async function photoUrl(path) {
  if (!path) return null;
  const hit = urlCache[path];
  if (hit && hit.exp > Date.now() + 3600_000) return hit.url;
  if (pending.has(path)) return pending.get(path);
  const p = (async () => {
    const { data, error } = await sb.storage.from('photos').createSignedUrl(path, URL_TTL);
    if (error || !data?.signedUrl) return null;
    urlCache[path] = { url: data.signedUrl, exp: Date.now() + URL_TTL * 1000 };
    saveUrlCache();
    return data.signedUrl;
  })().finally(() => pending.delete(path));
  pending.set(path, p);
  return p;
}

export const cachedPhotoUrl = (path) => {
  const hit = urlCache[path];
  return hit && hit.exp > Date.now() + 3600_000 ? hit.url : null;
};

export async function uploadPhoto(roomId, recipeId, blob) {
  const safe = String(recipeId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const path = `${roomId}/${safe}-${Date.now().toString(36)}.jpg`;
  check(await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '604800', upsert: false }));
  return path;
}

export async function removePhoto(path) {
  if (!path) return;
  try { await sb.storage.from('photos').remove([path]); } catch { /* sans gravité */ }
  delete urlCache[path];
  saveUrlCache();
}
