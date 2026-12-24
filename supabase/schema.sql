-- ============================================================
-- Live Quiz: tabellen, beveiliging (RLS) en spellogica
-- Plak dit hele bestand in Supabase > SQL Editor en klik op Run.
-- Je kunt het veilig opnieuw uitvoeren; bestaande spellen blijven staan.
--
-- Uitgangspunt: de browser mag tabellen alleen LEZEN (gefilterd door RLS).
-- Alles wat iets wijzigt loopt via de functies onderaan dit bestand.
-- ============================================================

create schema if not exists extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- Hulpfuncties staan in een schema dat niet via de API bereikbaar is.
create schema if not exists intern;

-- ---------- Tabellen ----------

create table if not exists public.games (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  host_id       uuid not null,
  -- lobby > ronde_actief > ronde_nakijken > ronde_klaar > (volgende ronde of) klaar
  status        text not null default 'lobby'
                check (status in ('lobby', 'ronde_actief', 'ronde_nakijken', 'ronde_klaar', 'klaar')),
  huidige_ronde int  not null default 0,   -- 0 = nog niet begonnen
  rondes        jsonb not null,            -- [{"naam": "Ronde 1", "van": 1, "tot": 10}, ...]
  aangemaakt_op timestamptz not null default now()
);
create index if not exists games_host_idx on public.games (host_id);

-- Vraag en goede antwoorden. Spelers mogen deze rijen pas lezen na de uitslag van de ronde.
create table if not exists public.questions (
  game_id    uuid not null references public.games on delete cascade,
  nummer     int  not null,
  ronde      int  not null,
  vraagtekst text not null check (length(vraagtekst) between 1 and 500),
  antwoorden text[] not null check (cardinality(antwoorden) between 1 and 20),
  primary key (game_id, nummer)
);

create table if not exists public.players (
  id             uuid primary key default gen_random_uuid(),
  game_id        uuid not null references public.games on delete cascade,
  user_id        uuid not null,
  naam           text not null check (length(naam) between 1 and 20),
  totaalscore    int  not null default 0,
  toegetreden_op timestamptz not null default now(),
  unique (game_id, user_id)
);
create unique index if not exists players_naam_uniek on public.players (game_id, lower(naam));

create table if not exists public.answers (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null,
  nummer       int  not null,
  player_id    uuid not null references public.players on delete cascade,
  tekst        text not null check (length(tekst) <= 200),  -- leeg = antwoord gewist
  ingediend_op timestamptz not null default clock_timestamp(),
  correct      boolean,                                     -- leeg zolang de ronde open is
  unique (player_id, nummer),                               -- één antwoord per speler per vraag
  foreign key (game_id, nummer) references public.questions on delete cascade
);
create index if not exists answers_game_idx on public.answers (game_id, nummer);

-- ---------- Antwoordcontrole ----------

-- Kleine letters, zonder accenten en leestekens. Decimalen blijven herkenbaar:
-- "3,5" wordt "3.5" en "10.000" wordt "10000".
create or replace function intern.normaliseer(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text;
  komma constant text := chr(57344); -- tijdelijke tekens die de opschoning overleven
  min   constant text := chr(57345);
begin
  s := regexp_replace(t, '[''\u2018\u2019\u0060\u00b4]', '', 'g');
  s := lower(regexp_replace(normalize(s, NFKD), '[\u0300-\u036f]', '', 'g'));
  s := replace(replace(replace(translate(s, 'øØłŁđĐ', 'oolldd'), 'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe');
  s := regexp_replace(s, '(?<=\d)(?<!\m0)\.(?=\d{3}(?!\d))', '', 'g');
  s := regexp_replace(s, '(?<=\d)[.,](?=\d)', komma, 'g');
  s := regexp_replace(s, '^\s*[-\u2212\u2013]\s*(?=\d)', min);
  -- Leestekens worden spaties; + en # blijven staan (denk aan C++ en C#).
  s := regexp_replace(s, '[\u0001-\u0022\u0024-\u002a\u002c-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u20a0-\u20cf]+', ' ', 'g');
  s := btrim(regexp_replace(s, '\s+', ' ', 'g'));
  s := replace(replace(s, komma, '.'), min, '-');
  if s = '' then
    return lower(btrim(t)); -- het antwoord bestaat alleen uit leestekens
  end if;
  return s;
end $$;

-- Nederlandse telwoorden: 0 t/m 99, honderdtallen, duizend en miljoen.
create or replace function intern.getal(woord text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  klein constant text[] := array['nul','een','twee','drie','vier','vijf','zes','zeven','acht','negen',
    'tien','elf','twaalf','dertien','veertien','vijftien','zestien','zeventien','achttien','negentien'];
  tientallen constant text[] := array['twintig','dertig','veertig','vijftig','zestig','zeventig','tachtig','negentig'];
  i int := array_position(klein, woord);
begin
  if i is not null then return (i - 1)::text; end if;
  if woord = 'duizend' then return '1000'; end if;
  if woord = 'miljoen' then return '1000000'; end if;
  if woord = 'honderd' then return '100'; end if;
  for e in 2..9 loop
    if woord = klein[e + 1] || 'honderd' then return (e * 100)::text; end if;
  end loop;
  for t in 1..8 loop
    if woord = tientallen[t] then return ((t + 1) * 10)::text; end if;
    for e in 1..9 loop
      if woord = klein[e + 1] || 'en' || tientallen[t] then return ((t + 1) * 10 + e)::text; end if;
    end loop;
  end loop;
  return woord;
end $$;

create or replace function intern.met_cijfers(s text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(intern.getal(w), ' ' order by n), '')
  from unnest(string_to_array(s, ' ')) with ordinality as x(w, n)
$$;

-- Spaties weghalen ("New York" = "newyork"), behalve tussen twee cijfers.
create or replace function intern.compact(s text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(s, ' (?!\d)', '', 'g'), '(?<!\d) ', '', 'g')
$$;

create or replace function intern.is_goed(antwoord text, goede text[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  g text; a text; b text; ac text; bc text;
  getalvorm constant text := '^-?\d+(\.\d+)?$';
begin
  foreach g in array goede loop
    a := intern.normaliseer(antwoord);
    b := intern.normaliseer(g);
    ac := intern.compact(intern.met_cijfers(a));
    bc := intern.compact(intern.met_cijfers(b));
    if ac = bc then return true; end if;

    if ac ~ getalvorm and bc ~ getalvorm then
      -- Getallen moeten exact kloppen; een tikfout is hier een ander antwoord.
      if ac::numeric = bc::numeric then return true; end if;
      continue;
    end if;

    a := left(intern.compact(a), 250);
    b := left(intern.compact(b), 250);
    if length(b) >= 5
       and regexp_replace(a, '[^0-9.-]', '', 'g') = regexp_replace(b, '[^0-9.-]', '', 'g')
       and extensions.levenshtein(a, b) <= 1 then
      return true;
    end if;
  end loop;
  return false;
end $$;

-- ---------- Row Level Security ----------

create or replace function intern.is_host(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.games where id = p_game and host_id = (select auth.uid()))
$$;

create or replace function intern.is_speler(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players where game_id = p_game and user_id = (select auth.uid()))
$$;

-- Host: altijd. Speler: pas als de host de uitslag van die ronde toont.
create or replace function intern.mag_uitslag_zien(p_game uuid, p_nummer int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.questions q join public.games g on g.id = q.game_id
    where q.game_id = p_game and q.nummer = p_nummer
      and (g.host_id = (select auth.uid())
        or (intern.is_speler(g.id)
            and (q.ronde < g.huidige_ronde
              or (q.ronde = g.huidige_ronde and g.status in ('ronde_klaar', 'klaar')))))
  )
$$;

-- Eigen antwoord tijdens de ronde. Niet tijdens het nakijken: dan staat 'correct' er al bij.
create or replace function intern.is_eigen_open_antwoord(p_player uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.players p join public.games g on g.id = p.game_id
    where p.id = p_player and p.user_id = (select auth.uid()) and g.status = 'ronde_actief')
$$;

alter table public.games     enable row level security;
alter table public.questions enable row level security;
alter table public.players   enable row level security;
alter table public.answers   enable row level security;

revoke all on public.games, public.questions, public.players, public.answers from anon, authenticated;
grant select on public.games, public.questions, public.players, public.answers to authenticated;

drop policy if exists lezen on public.games;
create policy lezen on public.games for select to authenticated
  using (host_id = (select auth.uid()) or intern.is_speler(id));

drop policy if exists lezen on public.questions;
create policy lezen on public.questions for select to authenticated
  using (intern.mag_uitslag_zien(game_id, nummer));

drop policy if exists lezen on public.players;
create policy lezen on public.players for select to authenticated
  using (intern.is_host(game_id) or intern.is_speler(game_id));

drop policy if exists lezen on public.answers;
create policy lezen on public.answers for select to authenticated
  using (intern.is_eigen_open_antwoord(player_id) or intern.mag_uitslag_zien(game_id, nummer));

-- ---------- Spelacties (aan te roepen vanuit de app) ----------

create or replace function intern.nieuwe_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  tekens constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- zonder 0/O en 1/I/L
  c text;
begin
  loop
    select string_agg(substr(tekens, 1 + floor(random() * length(tekens))::int, 1), '')
      into c from generate_series(1, 6);
    exit when not exists (select 1 from public.games where code = c);
  end loop;
  return c;
end $$;

-- 1 punt per goed antwoord; alleen rondes waarvan de uitslag getoond is tellen mee.
create or replace function intern.herbereken_scores(p_game uuid) returns void
language sql volatile set search_path = '' as $$
  update public.players p
  set totaalscore = (
    select count(*) from public.answers a
    join public.questions q on q.game_id = a.game_id and q.nummer = a.nummer
    join public.games g on g.id = a.game_id
    where a.player_id = p.id and a.correct
      and (q.ronde < g.huidige_ronde or g.status in ('ronde_klaar', 'klaar')))
  where p.game_id = p_game
$$;

-- Haalt het spel op en zet het op slot; alleen voor de host.
create or replace function intern.host_spel(p_game uuid) returns public.games
language plpgsql volatile set search_path = '' as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game and host_id = auth.uid() for update;
  if not found then raise exception 'Alleen de host kan dit doen.'; end if;
  return g;
end $$;

-- p_rondes: [{"naam": "Ronde 1", "vragen": [{"vraag": "...", "antwoorden": ["..."]}, ...]}, ...]
create or replace function public.maak_spel(p_rondes jsonb) returns public.games
language plpgsql security definer set search_path = '' as $$
declare
  g public.games;
  r jsonb; v jsonb; aw text[];
  n int := 0; rn int := 0; van int;
  indeling jsonb := '[]';
begin
  if auth.uid() is null then raise exception 'Je bent niet aangemeld.'; end if;
  if p_rondes is null or jsonb_typeof(p_rondes) <> 'array' or jsonb_array_length(p_rondes) = 0 then
    raise exception 'Een spel heeft minstens één ronde nodig.';
  end if;

  insert into public.games (code, host_id, rondes)
  values (intern.nieuwe_code(), auth.uid(), '[]') returning * into g;

  for r in select value from jsonb_array_elements(p_rondes) loop
    rn := rn + 1;
    van := n + 1;
    if jsonb_typeof(r->'vragen') is distinct from 'array' or jsonb_array_length(r->'vragen') = 0 then
      raise exception 'Ronde % heeft geen vragen.', rn;
    end if;
    for v in select value from jsonb_array_elements(r->'vragen') loop
      n := n + 1;
      if n > 100 then raise exception 'Een spel heeft maximaal 100 vragen.'; end if;
      if jsonb_typeof(v->'antwoorden') is distinct from 'array' then
        raise exception 'Vraag % heeft geen antwoord.', n;
      end if;
      select array_agg(btrim(x)) into aw
        from jsonb_array_elements_text(v->'antwoorden') as x where btrim(x) <> '';
      if aw is null then raise exception 'Vraag % heeft geen antwoord.', n; end if;
      insert into public.questions values (g.id, n, rn, btrim(v->>'vraag'), aw);
    end loop;
    indeling := indeling || jsonb_build_object(
      'naam', left(coalesce(nullif(btrim(r->>'naam'), ''), 'Ronde ' || rn), 60), 'van', van, 'tot', n);
  end loop;

  update public.games set rondes = indeling where id = g.id returning * into g;
  return g;
end $$;

create or replace function public.doe_mee(p_code text, p_naam text) returns public.players
language plpgsql security definer set search_path = '' as $$
declare
  g public.games; p public.players;
  v_naam text := btrim(regexp_replace(coalesce(p_naam, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'Je bent niet aangemeld.'; end if;
  select * into g from public.games where code = upper(btrim(p_code));
  if not found then raise exception 'Deze spelcode bestaat niet.'; end if;

  -- Opnieuw binnenkomen: zelfde naam en score.
  select * into p from public.players where game_id = g.id and user_id = auth.uid();
  if found then return p; end if;

  if g.host_id = auth.uid() then
    raise exception 'Je bent de host van dit spel. Speel mee op een ander apparaat of in een privévenster.';
  end if;
  if g.status = 'klaar' then raise exception 'Dit spel is al afgelopen.'; end if;
  if length(v_naam) not between 1 and 20 then raise exception 'Kies een naam van 1 tot 20 tekens.'; end if;

  begin
    insert into public.players (game_id, user_id, naam) values (g.id, auth.uid(), v_naam) returning * into p;
  exception when unique_violation then
    select * into p from public.players where game_id = g.id and user_id = auth.uid();
    if not found then raise exception 'Deze naam is al bezet. Kies een andere.'; end if;
  end;
  return p;
end $$;

-- p_ronde voorkomt dat een dubbele klik een ronde overslaat.
create or replace function public.start_ronde(p_game uuid, p_ronde int) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.huidige_ronde = p_ronde and g.status = 'ronde_actief' then return g; end if;
  if g.status not in ('lobby', 'ronde_klaar') or p_ronde is distinct from g.huidige_ronde + 1
     or p_ronde > jsonb_array_length(g.rondes) then
    raise exception 'Deze ronde kan nu niet gestart worden.';
  end if;
  update public.games set status = 'ronde_actief', huidige_ronde = p_ronde where id = g.id returning * into g;
  return g;
end $$;

-- Opslaan of aanpassen, zolang de ronde open is.
create or replace function public.geef_antwoord(p_game uuid, p_nummer int, p_tekst text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games; p public.players; v_tekst text := btrim(coalesce(p_tekst, ''));
begin
  select * into p from public.players where game_id = p_game and user_id = auth.uid();
  if not found then raise exception 'Je doet niet mee aan dit spel.'; end if;
  if length(v_tekst) > 200 then raise exception 'Een antwoord is maximaal 200 tekens.'; end if;

  -- Slot op het spel: opslaan en sluiten kunnen elkaar zo niet kruisen.
  select * into g from public.games where id = p_game for share;
  if g.status <> 'ronde_actief' or not exists (
    select 1 from public.questions where game_id = g.id and nummer = p_nummer and ronde = g.huidige_ronde) then
    raise exception 'Deze ronde is gesloten.';
  end if;

  insert into public.answers (game_id, nummer, player_id, tekst) values (g.id, p_nummer, p.id, v_tekst)
  on conflict (player_id, nummer) do update set tekst = excluded.tekst, ingediend_op = clock_timestamp();
end $$;

-- Sluit de ronde en kijkt automatisch na. Alleen de host ziet het resultaat.
create or replace function public.sluit_ronde(p_game uuid, p_ronde int) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.status <> 'ronde_actief' or g.huidige_ronde is distinct from p_ronde then return g; end if;
  update public.answers a
  set correct = a.tekst <> '' and intern.is_goed(a.tekst, q.antwoorden)
  from public.questions q
  where a.game_id = g.id and q.game_id = g.id and q.nummer = a.nummer and q.ronde = p_ronde;
  update public.games set status = 'ronde_nakijken' where id = g.id returning * into g;
  return g;
end $$;

-- Te vroeg gesloten? Kan zolang de uitslag nog niet getoond is.
create or replace function public.heropen_ronde(p_game uuid) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.status <> 'ronde_nakijken' then raise exception 'Deze ronde kan niet meer open.'; end if;
  update public.answers a set correct = null
  from public.questions q
  where a.game_id = g.id and q.game_id = g.id and q.nummer = a.nummer and q.ronde = g.huidige_ronde;
  update public.games set status = 'ronde_actief' where id = g.id returning * into g;
  return g;
end $$;

-- Meerdere tegelijk, zodat gelijke antwoorden in één keer goed- of afgekeurd worden.
create or replace function public.beoordeel(p_game uuid, p_answers uuid[], p_correct boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if p_correct is null then raise exception 'Kies goed of fout.'; end if;
  update public.answers a set correct = p_correct
  where a.game_id = g.id and a.id = any(p_answers) and a.correct is not null;
  perform intern.herbereken_scores(g.id);
end $$;

create or replace function public.toon_uitslag(p_game uuid) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.status = 'ronde_klaar' then return g; end if;
  if g.status <> 'ronde_nakijken' then raise exception 'Sluit eerst de ronde.'; end if;
  update public.games set status = 'ronde_klaar' where id = g.id returning * into g;
  perform intern.herbereken_scores(g.id);
  return g;
end $$;

create or replace function public.rond_spel_af(p_game uuid) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.status = 'klaar' then return g; end if;
  if g.status <> 'ronde_klaar' then raise exception 'Toon eerst de uitslag van de ronde.'; end if;
  update public.games set status = 'klaar' where id = g.id returning * into g;
  return g;
end $$;

-- ---------- Rechten op functies ----------

revoke all on all functions in schema intern from public;
revoke all on schema intern from public;
grant usage on schema intern to authenticated;
grant execute on function
  intern.is_host(uuid), intern.is_speler(uuid),
  intern.is_eigen_open_antwoord(uuid), intern.mag_uitslag_zien(uuid, int)
  to authenticated;

revoke all on function
  public.maak_spel(jsonb), public.doe_mee(text, text), public.start_ronde(uuid, int),
  public.geef_antwoord(uuid, int, text), public.sluit_ronde(uuid, int), public.heropen_ronde(uuid),
  public.beoordeel(uuid, uuid[], boolean), public.toon_uitslag(uuid), public.rond_spel_af(uuid)
  from public, anon;
grant execute on function
  public.maak_spel(jsonb), public.doe_mee(text, text), public.start_ronde(uuid, int),
  public.geef_antwoord(uuid, int, text), public.sluit_ronde(uuid, int), public.heropen_ronde(uuid),
  public.beoordeel(uuid, uuid[], boolean), public.toon_uitslag(uuid), public.rond_spel_af(uuid)
  to authenticated;

-- ---------- Realtime ----------

do $$
declare t text;
begin
  foreach t in array array['games', 'players', 'answers'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
