// Synchronisation d'une salle avec Supabase.
//
// Un échange = un appel à la fonction sync_room de la base : on envoie les enregistrements modifiés
// localement + le dernier numéro de séquence reçu ; la base applique ce qui est plus récent (la version la
// plus récente gagne) et renvoie ce qui a changé depuis ce numéro (par paquets de 500).

import { PROTOCOL } from './store.js';

export class SyncError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // 'offline' | 'unauthorized' | 'server' | 'protocol' | 'forbidden'
  }
}

const BATCH = 400;
const BATCH_BYTES = 900 * 1024;

function takeBatch(pending) {
  const out = [];
  let size = 0;
  for (const p of pending) {
    const n = JSON.stringify(p.rec.data || {}).length + 200;
    if (out.length && (out.length >= BATCH || size + n > BATCH_BYTES)) break;
    out.push(p);
    size += n;
  }
  return out;
}

export class SyncEngine {
  /** @param transport async ({ since, changes }) => { seq, records, more } ; lève SyncError */
  constructor(store, transport) {
    this.store = store;
    this.transport = transport;
    this.state = { status: 'idle', lastSync: store.meta.lastSync || 0, error: '' };
    this._listeners = new Set();
    this._busy = null;
    this._again = false;
    this._timer = null;
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this._listeners]) fn(this.state);
  }

  sync() {
    if (!this.transport) return Promise.resolve(false);
    if (this._busy) {
      this._again = true;
      return this._busy;
    }
    this._busy = this._run().finally(() => { this._busy = null; });
    return this._busy;
  }

  schedule(delayMs = 800) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.sync(), delayMs);
  }

  stop() {
    clearTimeout(this._timer);
    this.transport = null;
    this._listeners.clear();
  }

  async _run() {
    const store = this.store;
    this._set({ status: 'syncing' });
    let rounds = 0;
    try {
      do {
        this._again = false;
        const sent = takeBatch(store.pendingChanges());
        const res = await this.transport({ since: store.meta.lastSeq || 0, changes: sent.map((s) => s.rec) });
        if (!res || typeof res.seq !== 'number' || !Array.isArray(res.records)) throw new SyncError('protocol', 'Réponse illisible.');
        if (res.protocol && res.protocol > PROTOCOL) throw new SyncError('protocol', 'Une version plus récente du site est en ligne : recharge la page.');
        if (this.transport == null) return false; // salle quittée pendant l'échange
        store.applyRemote(res.records);
        store.ackChanges(sent);
        store.setMeta({ lastSeq: res.seq, lastSync: Date.now() });
        if (res.more || store.pendingChanges().length > 0) this._again = true;
      } while (this._again && ++rounds < 40);
      this._set({ status: 'ok', lastSync: store.meta.lastSync, error: '' });
      return true;
    } catch (e) {
      const code = e instanceof SyncError ? e.code : 'server';
      this._set({ status: code === 'offline' ? 'offline' : code === 'unauthorized' ? 'unauthorized' : 'error', error: e.message || String(e) });
      return false;
    }
  }
}

export function syncStatusText(state) {
  switch (state.status) {
    case 'syncing': return 'Synchronisation…';
    case 'ok': return 'À jour';
    case 'offline': return 'Hors ligne : tes modifications partiront dès le retour du réseau';
    case 'unauthorized': return 'Session expirée : reconnecte-toi';
    case 'forbidden': return "Tu ne fais plus partie de cette salle";
    case 'error': return state.error || 'Erreur de synchronisation';
    default: return '';
  }
}
