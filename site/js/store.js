// Magasin d'enregistrements partagé par le PC et le téléphone.
//
// Chaque donnée (recette personnelle, photo, favori, repas du planning, liste de courses) est un
// « enregistrement » : { id, kind, data, updatedAt, deviceId, deleted }.
// La synchronisation fonctionne enregistrement par enregistrement : la version la plus récente gagne
// (updatedAt, puis deviceId pour départager). Une suppression est un enregistrement « deleted » (pierre
// tombale) pour qu'elle se propage aux autres appareils. Le serveur du PC applique exactement la même
// règle (cuisinelocal/store.py).

export const PROTOCOL = 1;

/** true si l'enregistrement a doit remplacer b. */
export function isNewer(a, b) {
  if (!b) return true;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return String(a.deviceId || '') > String(b.deviceId || '');
}

export function sameVersion(a, b) {
  return !!a && !!b && a.updatedAt === b.updatedAt && String(a.deviceId) === String(b.deviceId)
    && !!a.deleted === !!b.deleted;
}

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
export function randomId(len = 12) {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % 36];
  return s;
}

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${randomId(8)}`;
}

export class Store {
  constructor(deviceId) {
    this.deviceId = deviceId;
    this.recs = new Map(); // id -> enregistrement
    this.dirty = new Map(); // id -> numéro de version locale non encore envoyée
    this.rev = 0; // change à chaque modification (pour les caches)
    this.meta = {}; // état de synchro (lastSeq, PC associé…)
    this._lists = new Map();
    this._listeners = new Set();
    this._pending = false;
    this._ver = 0;
  }

  // ------------------------------------------------------------ chargement / sauvegarde
  load({ records = [], dirty = [], meta = {} } = {}) {
    this.recs.clear();
    for (const r of records) if (r && r.id && r.kind) this.recs.set(r.id, r);
    this.dirty = new Map(dirty.filter((id) => this.recs.has(id)).map((id) => [id, ++this._ver]));
    this.meta = meta || {};
    this._touch();
  }

  snapshot() {
    return { records: [...this.recs.values()], dirty: [...this.dirty.keys()], meta: this.meta };
  }

  // ------------------------------------------------------------ lecture
  raw(id) {
    return this.recs.get(id);
  }

  get(id) {
    const r = this.recs.get(id);
    return r && !r.deleted ? { ...r.data, id } : null;
  }

  /** Données vivantes d'un type, mises en cache tant que rien ne change. */
  list(kind) {
    const cached = this._lists.get(kind);
    if (cached && cached.rev === this.rev) return cached.items;
    const items = [];
    for (const r of this.recs.values()) if (r.kind === kind && !r.deleted) items.push({ ...r.data, id: r.id });
    this._lists.set(kind, { rev: this.rev, items });
    return items;
  }

  /** Tous les enregistrements d'un type, y compris supprimés (utile au calcul des récurrences). */
  rawList(kind) {
    const out = [];
    for (const r of this.recs.values()) if (r.kind === kind) out.push(r);
    return out;
  }

  map(kind) {
    const m = {};
    for (const x of this.list(kind)) m[x.id] = x;
    return m;
  }

  // ------------------------------------------------------------ écriture locale
  _stamp(prev) {
    return Math.max(Date.now(), prev ? prev.updatedAt + 1 : 0);
  }

  /** Crée ou met à jour une donnée. Renvoie son id. */
  put(kind, obj, prefix = kind) {
    const { id: givenId, ...data } = obj;
    const id = givenId || newId(prefix);
    const prev = this.recs.get(id);
    const rec = { id, kind, data, updatedAt: this._stamp(prev), deviceId: this.deviceId, deleted: false };
    this._write(rec, true);
    return id;
  }

  remove(id) {
    const prev = this.recs.get(id);
    if (!prev || prev.deleted) return null;
    this._write({ id, kind: prev.kind, data: {}, updatedAt: this._stamp(prev), deviceId: this.deviceId, deleted: true }, true);
    return prev;
  }

  /** Remet une donnée supprimée ou modifiée dans l'état « before » (annulation). */
  restore(before) {
    const prev = this.recs.get(before.id);
    this._write({ ...before, updatedAt: this._stamp(prev), deviceId: this.deviceId }, true);
  }

  /** Écrit un enregistrement complet tel quel (récurrences calculées, import). */
  writeRaw(rec, markDirty = true) {
    const cur = this.recs.get(rec.id);
    if (cur && !isNewer(rec, cur)) return false;
    this._write(rec, markDirty);
    return true;
  }

  _write(rec, markDirty) {
    this.recs.set(rec.id, rec);
    if (markDirty) this.dirty.set(rec.id, ++this._ver);
    this._touch();
  }

  // ------------------------------------------------------------ synchronisation
  /** Applique des enregistrements reçus. Renvoie le nombre de changements. */
  applyRemote(records) {
    let changed = 0;
    for (const r of records || []) {
      if (!r || !r.id || !r.kind) continue;
      const cur = this.recs.get(r.id);
      if (cur && !isNewer(r, cur)) continue;
      this.recs.set(r.id, r);
      this.dirty.delete(r.id); // notre version locale a perdu : rien à renvoyer
      changed++;
    }
    if (changed) this._touch();
    return changed;
  }

  /** Import d'une sauvegarde : comme applyRemote, mais ce qui est retenu sera aussi envoyé au PC. */
  importRecords(records) {
    let n = 0;
    for (const r of records || []) {
      if (!r || !r.id || !r.kind || typeof r.updatedAt !== 'number') continue;
      const cur = this.recs.get(r.id);
      if (cur && !isNewer(r, cur)) continue;
      this.recs.set(r.id, r);
      this.dirty.set(r.id, ++this._ver);
      n++;
    }
    if (n) this._touch();
    return n;
  }

  /** Enregistrements à envoyer, avec leur numéro de version locale. */
  pendingChanges() {
    const out = [];
    for (const [id, ver] of this.dirty) {
      const r = this.recs.get(id);
      if (r) out.push({ rec: r, ver });
    }
    return out;
  }

  /** Marque comme envoyés les enregistrements qui n'ont pas changé depuis l'envoi. */
  ackChanges(sent) {
    for (const { rec, ver } of sent) if (this.dirty.get(rec.id) === ver) this.dirty.delete(rec.id);
    this._emit();
  }

  markAllDirty() {
    for (const id of this.recs.keys()) this.dirty.set(id, ++this._ver);
    this._emit();
  }

  setMeta(patch) {
    this.meta = { ...this.meta, ...patch };
    this._emit();
  }

  // ------------------------------------------------------------ abonnements
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _touch() {
    this.rev++;
    this._emit();
  }

  _emit() {
    if (this._pending) return;
    this._pending = true;
    queueMicrotask(() => {
      this._pending = false;
      for (const fn of [...this._listeners]) {
        try { fn(this); } catch (e) { console.error(e); }
      }
    });
  }
}
