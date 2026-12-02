-- =====================================================================================================
--  CuisineEnLigne : schéma de la base Supabase
--  À coller en entier dans Supabase › SQL Editor › New query, puis « Run ». Peut être relancé sans risque.
--
--  Sécurité :
--   - chaque donnée appartient à une « salle » ; seuls les membres d'une salle peuvent la lire
--     (Row Level Security sur toutes les tables, photos comprises) ;
--   - aucune écriture directe dans les tables : tout passe par les fonctions ci-dessous, qui vérifient
--     que l'utilisateur connecté est membre (ou propriétaire) de la salle ;
--   - la clé publique (« anon » / « publishable ») du site ne donne accès à rien sans connexion.
-- =====================================================================================================

-- ----------------------------------------------------------------------------------------- tables

create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  invite_code text not null unique,
  created_by  uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id      uuid not null references public.rooms (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  display_name text not null default '' check (char_length(display_name) <= 60),
  joined_at    timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists room_members_user on public.room_members (user_id);

create sequence if not exists public.records_seq;

-- Données d'une salle : recettes perso, photos (chemin), favoris, notes, repas, courses.
-- Même format que l'appli locale : la version la plus récente gagne (updated_at, puis device).
create table if not exists public.records (
  room_id    uuid not null references public.rooms (id) on delete cascade,
  id         text not null check (char_length(id) between 1 and 120),
  kind       text not null check (kind in ('recipe', 'photo', 'fav', 'note', 'meal', 'shopck', 'shopitem')),
  data       jsonb not null default '{}'::jsonb,
  updated_at bigint not null,
  device     text not null default '' check (char_length(device) <= 60),
  deleted    boolean not null default false,
  seq        bigint not null default nextval('public.records_seq'),
  author     uuid references auth.users (id) on delete set null,
  primary key (room_id, id)
);
create index if not exists records_room_seq on public.records (room_id, seq);

-- ----------------------------------------------------------------------------------------- outils

create or replace function public.is_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = auth.uid());
$$;

create or replace function public.is_owner(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.room_members m
                 where m.room_id = p_room and m.user_id = auth.uid() and m.role = 'owner');
$$;

-- Code d'invitation : 10 caractères sans ambiguïté (pas de 0/O, 1/I/L), tirés d'un UUID aléatoire.
create or replace function public.new_invite_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  raw bytea;
  code text := '';
begin
  loop
    raw := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    code := '';
    for i in 0..9 loop
      code := code || substr(alphabet, 1 + (get_byte(raw, i) % length(alphabet)), 1);
    end loop;
    exit when not exists (select 1 from public.rooms where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function public.clean_name(p text, p_default text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), 60), ''), p_default);
$$;

-- Salle d'un fichier photo : le chemin commence par l'identifiant de la salle (« <salle>/<fichier>.jpg »).
create or replace function public.room_of_path(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- ----------------------------------------------------------------------------------------- salles

create or replace function public.create_room(p_name text, p_display_name text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.rooms;
begin
  if uid is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  if (select count(*) from public.room_members where user_id = uid) >= 30 then
    raise exception 'Trop de salles (30 au maximum)';
  end if;
  insert into public.rooms (name, invite_code, created_by)
  values (public.clean_name(p_name, 'Ma cuisine'), public.new_invite_code(), uid)
  returning * into r;
  insert into public.room_members (room_id, user_id, role, display_name)
  values (r.id, uid, 'owner', public.clean_name(p_display_name, ''));
  return jsonb_build_object('id', r.id, 'name', r.name, 'invite_code', r.invite_code, 'role', 'owner');
end $$;

create or replace function public.join_room(p_code text, p_display_name text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  r public.rooms;
begin
  if uid is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  select * into r from public.rooms where invite_code = code;
  if r.id is null then raise exception 'Code d''invitation inconnu' using errcode = 'P0002'; end if;
  if (select count(*) from public.room_members where room_id = r.id) >= 50 then
    raise exception 'Cette salle est complète (50 membres)';
  end if;
  insert into public.room_members (room_id, user_id, role, display_name)
  values (r.id, uid, 'member', public.clean_name(p_display_name, ''))
  on conflict (room_id, user_id) do nothing;
  return jsonb_build_object('id', r.id, 'name', r.name);
end $$;

create or replace function public.rename_room(p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_room) then raise exception 'Réservé au propriétaire de la salle' using errcode = '42501'; end if;
  update public.rooms set name = public.clean_name(p_name, name) where id = p_room;
end $$;

create or replace function public.regenerate_invite(p_room uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not public.is_owner(p_room) then raise exception 'Réservé au propriétaire de la salle' using errcode = '42501'; end if;
  code := public.new_invite_code();
  update public.rooms set invite_code = code where id = p_room;
  return code;
end $$;

create or replace function public.remove_member(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_room) then raise exception 'Réservé au propriétaire de la salle' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'Utilise « Quitter la salle »'; end if;
  delete from public.room_members where room_id = p_room and user_id = p_user;
end $$;

-- Quitter : si le propriétaire part, le membre le plus ancien le remplace ; le dernier membre supprime la salle.
create or replace function public.leave_room(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  was_owner boolean := public.is_owner(p_room);
  heir uuid;
begin
  if not public.is_member(p_room) then return; end if;
  delete from public.room_members where room_id = p_room and user_id = uid;
  if not exists (select 1 from public.room_members where room_id = p_room) then
    delete from public.rooms where id = p_room;
  elsif was_owner then
    select user_id into heir from public.room_members where room_id = p_room order by joined_at limit 1;
    update public.room_members set role = 'owner' where room_id = p_room and user_id = heir;
  end if;
end $$;

create or replace function public.delete_room(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_room) then raise exception 'Réservé au propriétaire de la salle' using errcode = '42501'; end if;
  delete from public.rooms where id = p_room;
end $$;

create or replace function public.set_display_name(p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.room_members set display_name = public.clean_name(p_name, '') where user_id = auth.uid();
end $$;

-- Mes salles, avec mon rôle et le nombre de membres.
create or replace function public.my_rooms()
returns table (id uuid, name text, invite_code text, role text, members bigint, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name,
         case when m.role = 'owner' then r.invite_code end,
         m.role,
         (select count(*) from public.room_members x where x.room_id = r.id),
         r.created_at
  from public.rooms r join public.room_members m on m.room_id = r.id and m.user_id = auth.uid()
  order by r.created_at;
$$;

-- ----------------------------------------------------------------------------------------- synchro

-- Un seul aller-retour : envoie les modifications locales et récupère celles des autres depuis « p_since ».
-- Un verrou par salle sérialise les écritures pour qu'aucune modification ne soit sautée.
create or replace function public.sync_room(p_room uuid, p_since bigint, p_changes jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  c jsonb;
  cur record;
  v_id text; v_kind text; v_data jsonb; v_upd bigint; v_dev text; v_del boolean;
  applied int := 0; rejected int := 0; invalid int := 0;
  out_records jsonb;
  out_seq bigint;
  n int;
  lim constant int := 500;
begin
  if uid is null then raise exception 'Connexion requise' using errcode = '42501'; end if;
  if not public.is_member(p_room) then raise exception 'Tu ne fais pas partie de cette salle' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_changes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_changes, '[]'::jsonb)) > 1000 then
    raise exception 'Envoi trop gros';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_room::text, 42));

  for c in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    begin
      v_id   := c ->> 'id';
      v_kind := c ->> 'kind';
      v_data := coalesce(c -> 'data', '{}'::jsonb);
      v_upd  := (c ->> 'updatedAt')::bigint;
      v_dev  := left(coalesce(c ->> 'deviceId', ''), 60);
      v_del  := coalesce((c ->> 'deleted')::boolean, false);
      if v_id is null or char_length(v_id) > 120 or v_upd is null
         or v_kind not in ('recipe', 'photo', 'fav', 'note', 'meal', 'shopck', 'shopitem')
         or jsonb_typeof(v_data) <> 'object' or octet_length(v_data::text) > 65536 then
        invalid := invalid + 1;
        continue;
      end if;
      if v_del then v_data := '{}'::jsonb; end if;
      select updated_at, device into cur from public.records where room_id = p_room and id = v_id;
      if found and not (v_upd > cur.updated_at or (v_upd = cur.updated_at and (v_dev collate "C") > (cur.device collate "C"))) then
        rejected := rejected + 1;
        continue;
      end if;
      insert into public.records (room_id, id, kind, data, updated_at, device, deleted, seq, author)
      values (p_room, v_id, v_kind, v_data, v_upd, v_dev, v_del, nextval('public.records_seq'), uid)
      on conflict (room_id, id) do update
        set kind = excluded.kind, data = excluded.data, updated_at = excluded.updated_at, device = excluded.device,
            deleted = excluded.deleted, seq = excluded.seq, author = excluded.author;
      applied := applied + 1;
    exception when invalid_text_representation or numeric_value_out_of_range then
      invalid := invalid + 1;
    end;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'data', x.data, 'updatedAt', x.updated_at,
                                               'deviceId', x.device, 'deleted', x.deleted) order by x.seq), '[]'::jsonb),
         max(x.seq), count(*)
    into out_records, out_seq, n
  from (select * from public.records where room_id = p_room and seq > coalesce(p_since, 0) order by seq limit lim) x;

  return jsonb_build_object('protocol', 1, 'serverId', p_room, 'seq', coalesce(out_seq, coalesce(p_since, 0)),
                            'records', out_records, 'more', n >= lim,
                            'applied', applied, 'rejected', rejected, 'invalid', invalid);
end $$;

-- ----------------------------------------------------------------------------------------- droits

alter table public.rooms        enable row level security;
alter table public.room_members enable row level security;
alter table public.records      enable row level security;

drop policy if exists "membres : voir la salle" on public.rooms;
create policy "membres : voir la salle" on public.rooms for select to authenticated using (public.is_member(id));

drop policy if exists "membres : voir les membres" on public.room_members;
create policy "membres : voir les membres" on public.room_members for select to authenticated using (public.is_member(room_id));

drop policy if exists "membres : lire les données" on public.records;
create policy "membres : lire les données" on public.records for select to authenticated using (public.is_member(room_id));

-- Lecture seule pour les utilisateurs connectés (filtrée par les politiques), rien pour les visiteurs.
revoke all on public.rooms, public.room_members, public.records from anon, authenticated;
-- (la table des salles n'est lue qu'à travers my_rooms(), qui ne montre le code d'invitation qu'au propriétaire)
grant select on public.room_members, public.records to authenticated;
revoke all on sequence public.records_seq from anon, authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_room(text, text), public.join_room(text, text), public.rename_room(uuid, text),
  public.regenerate_invite(uuid), public.remove_member(uuid, uuid), public.leave_room(uuid), public.delete_room(uuid),
  public.set_display_name(text), public.my_rooms(), public.sync_room(uuid, bigint, jsonb),
  public.is_member(uuid), public.is_owner(uuid), public.room_of_path(text)
  to authenticated;

-- ----------------------------------------------------------------------------------------- photos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

drop policy if exists "photos : lire" on storage.objects;
create policy "photos : lire" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member(public.room_of_path(name)));

drop policy if exists "photos : ajouter" on storage.objects;
create policy "photos : ajouter" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member(public.room_of_path(name)));

drop policy if exists "photos : remplacer" on storage.objects;
create policy "photos : remplacer" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_member(public.room_of_path(name)));

drop policy if exists "photos : supprimer" on storage.objects;
create policy "photos : supprimer" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_member(public.room_of_path(name)));
