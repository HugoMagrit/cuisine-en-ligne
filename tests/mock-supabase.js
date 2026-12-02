// Remplace vendor/supabase.js pendant les tests : même interface (le sous-ensemble utilisé par cloud.js).
(function () {
  function createClient(base) {
    const KEY = 'mock.session';
    let session = null;
    try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { session = null; }
    const subs = [];
    const emit = (ev) => subs.forEach((f) => f(ev, session));
    const call = async (p, payload, raw) => {
      const headers = {};
      if (session) headers.authorization = `Bearer ${session.access_token}`;
      let bodyInit;
      if (raw) bodyInit = raw; else if (payload) { headers['content-type'] = 'application/json'; bodyInit = JSON.stringify(payload); }
      const r = await fetch(`${base}/mock/${p}`, { method: bodyInit ? 'POST' : 'GET', headers, body: bodyInit });
      const j = await r.json();
      return r.ok ? { data: j, error: null } : { data: null, error: { message: j.message, code: j.code, status: r.status } };
    };
    return {
      auth: {
        async getSession() { return { data: { session } }; },
        onAuthStateChange(fn) { subs.push(fn); return { data: { subscription: { unsubscribe() {} } } }; },
        async signInWithPassword({ email, password }) {
          const r = await call('login', { email, password });
          if (r.error) return r;
          session = { access_token: r.data.token, user: r.data.user };
          localStorage.setItem(KEY, JSON.stringify(session)); emit('SIGNED_IN');
          return { data: { session, user: session.user }, error: null };
        },
        async signUp({ email, password, options }) {
          const r = await call('signup', { email, password, name: options?.data?.name });
          if (r.error) return r;
          return { data: { session: null, user: { email } }, error: null };
        },
        async resend() { return { data: {}, error: null }; },
        async resetPasswordForEmail() { return { data: {}, error: null }; },
        async updateUser(u) {
          const r = await call('update-user', { name: u.data?.name, password: u.password });
          if (r.error) return r;
          session.user = r.data; localStorage.setItem(KEY, JSON.stringify(session)); emit('USER_UPDATED');
          return { data: { user: r.data }, error: null };
        },
        async signOut() { session = null; localStorage.removeItem(KEY); emit('SIGNED_OUT'); return { error: null }; },
      },
      rpc(fn, params) { return call(`rpc/${fn}`, params || {}); },
      from() {
        let room = null;
        const q = { select() { return q; }, eq(k, v) { room = v; return q; }, order() { return q; },
          then(res, rej) { return call(`members?room=${encodeURIComponent(room)}`).then(res, rej); } };
        return q;
      },
      storage: {
        from() {
          return {
            upload: (path, blob) => call(`upload?path=${encodeURIComponent(path)}`, null, blob),
            createSignedUrl: (path) => call(`sign?path=${encodeURIComponent(path)}`),
            remove: (paths) => call('remove', { paths }),
            list: (prefix) => call('list', { prefix }),
          };
        },
      },
    };
  }
  window.supabase = { createClient };
})();
