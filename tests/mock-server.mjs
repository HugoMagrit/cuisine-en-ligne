// Faux Supabase pour les tests : la vraie base (supabase/schema.sql) tourne dans PGlite, avec une
// authentification et un stockage de photos simplifiés. Sert aussi le site (dossier site/).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT || 8930);
const db = new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id serial primary key, bucket_id text, name text unique);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated; grant usage on sequence storage.objects_id_seq to authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;`);
await db.exec(fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8'));

const users = new Map(); // email -> { id, password, name }
const tokens = new Map(); // token -> user
const files = new Map(); // path -> Buffer
let chain = Promise.resolve();
const serial = (fn) => (chain = chain.then(fn, fn));

async function asUser(uid, q, params) {
  return serial(async () => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid || ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try { return await db.query(q, params); } finally { await db.exec('reset role'); }
  });
}

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://x`);
  const user = tokens.get((req.headers.authorization || '').replace('Bearer ', ''));
  try {
    if (url.pathname.startsWith('/mock/')) {
      const p = url.pathname.slice(6);
      const b = req.method === 'POST' ? await body(req) : null;
      const j = b && req.headers['content-type']?.includes('json') ? JSON.parse(b.toString() || '{}') : {};
      if (p === 'signup') {
        if (users.has(j.email)) return json(res, 400, { message: 'User already registered' });
        if ((j.password || '').length < 8) return json(res, 400, { message: 'Password should be at least 8 characters' });
        const id = crypto.randomUUID();
        users.set(j.email, { id, password: j.password, name: j.name, email: j.email });
        await db.query('insert into auth.users values ($1)', [id]);
        return json(res, 200, { ok: true });
      }
      if (p === 'login') {
        const u = users.get(j.email);
        if (!u || u.password !== j.password) return json(res, 400, { message: 'Invalid login credentials' });
        const t = crypto.randomUUID();
        tokens.set(t, u);
        return json(res, 200, { token: t, user: { id: u.id, email: u.email, user_metadata: { name: u.name } } });
      }
      if (!user) return json(res, 401, { message: 'JWT expired' });
      if (p === 'update-user') { if (j.name != null) user.name = j.name; if (j.password) user.password = j.password; return json(res, 200, { id: user.id, email: user.email, user_metadata: { name: user.name } }); }
      if (p.startsWith('rpc/')) {
        const fn = p.slice(4);
        const keys = Object.keys(j);
        const args = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
        const vals = keys.map((k) => (typeof j[k] === 'object' && j[k] !== null ? JSON.stringify(j[k]) : j[k]));
        const isTable = fn === 'my_rooms';
        const r = await asUser(user.id, isTable ? `select * from public.${fn}(${args})` : `select public.${fn}(${args}) as r`, vals);
        return json(res, 200, isTable ? r.rows.map((x) => ({ ...x, members: Number(x.members) })) : r.rows[0]?.r ?? null);
      }
      if (p === 'members') {
        const r = await asUser(user.id, 'select user_id, role, display_name, joined_at from public.room_members where room_id = $1 order by joined_at', [url.searchParams.get('room')]);
        return json(res, 200, r.rows);
      }
      if (p === 'upload') {
        const name = url.searchParams.get('path');
        await asUser(user.id, `insert into storage.objects(bucket_id, name) values ('photos', $1)`, [name]);
        files.set(name, b);
        return json(res, 200, { path: name });
      }
      if (p === 'sign') {
        const name = url.searchParams.get('path');
        const r = await asUser(user.id, `select 1 from storage.objects where bucket_id='photos' and name=$1`, [name]);
        if (!r.rows.length) return json(res, 400, { message: 'Object not found' });
        return json(res, 200, { signedUrl: `http://localhost:${PORT}/mock-file/${encodeURIComponent(name)}` });
      }
      if (p === 'remove') {
        for (const name of j.paths) {
          const r = await asUser(user.id, `delete from storage.objects where bucket_id='photos' and name=$1 returning name`, [name]);
          if (r.rows.length) files.delete(name);
        }
        return json(res, 200, {});
      }
      if (p === 'list') {
        const r = await asUser(user.id, `select name from storage.objects where bucket_id='photos' and name like $1`, [`${j.prefix}/%`]);
        return json(res, 200, r.rows.map((x) => ({ name: x.name.split('/')[1] })));
      }
      return json(res, 404, { message: 'inconnu' });
    }
    if (url.pathname.startsWith('/mock-file/')) {
      const f = files.get(decodeURIComponent(url.pathname.slice(11)));
      if (!f) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(f);
    }
    if (url.pathname === '/__stats') return json(res, 200, { files: files.size, users: users.size });
    let p = path.join(ROOT, 'site', decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) p = path.join(p, 'index.html');
    if (!p.startsWith(path.join(ROOT, 'site'))) { res.writeHead(403); return res.end(); }
    if (p.endsWith('vendor/supabase.js')) p = path.join(ROOT, 'tests/mock-supabase.js');
    if (p.endsWith('js/config.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`export const SUPABASE_URL='http://localhost:${PORT}'; export const SUPABASE_KEY='test';`); }
    const data = fs.readFileSync(p);
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (e) {
    json(res, 400, { message: e.message, code: e.code });
  }
}).listen(PORT, () => console.log(`faux Supabase + site sur http://localhost:${PORT}/`));
