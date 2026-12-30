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
  huidige_vraag int  not null default 0,   -- de open of eerstvolgende vraag; lagere nummers zijn dicht
  vraag_open    boolean not null default false,
  rondes        jsonb not null,            -- [{"naam": "Ronde 1", "van": 1, "tot": 10}, ...]; een stemronde heeft ook "stemmen": true, een ronde met meer punten per vraag "punten": 2
  aangemaakt_op timestamptz not null default now()
);
create index if not exists games_host_idx on public.games (host_id);

-- Vraag en goede antwoorden. Spelers mogen een rij pas lezen als die vraag dicht is.
create table if not exists public.questions (
  game_id    uuid not null references public.games on delete cascade,
  nummer     int  not null,
  ronde      int  not null,
  vraagtekst text not null check (length(vraagtekst) between 1 and 500),
  antwoorden text[] not null check (cardinality(antwoorden) <= 20),  -- leeg bij een stemvraag
  marge_van  numeric,  -- inschattingsvraag: elk getal van marge_van t/m marge_tot is ook goed
  marge_tot  numeric,
  stemmen    jsonb,    -- gesloten stemvraag: aantal stemmen per speler-id, {"<id>": 3, ...}
  primary key (game_id, nummer)
);

create table if not exists public.players (
  id             uuid primary key default gen_random_uuid(),
  game_id        uuid not null references public.games on delete cascade,
  user_id        uuid not null,
  naam           text not null check (length(naam) between 1 and 20),
  totaalscore    int  not null default 0,
  wacht_op       boolean not null default true,  -- uit = doet even niet mee: niet te kiezen bij stemmen en slokken
  toegetreden_op timestamptz not null default now(),
  unique (game_id, user_id)
);
create unique index if not exists players_naam_uniek on public.players (game_id, lower(naam));

create table if not exists public.answers (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null,
  nummer       int  not null,
  player_id    uuid not null references public.players on delete cascade,
  tekst        text not null check (length(tekst) <= 200),  -- leeg = 'weet ik niet'
  ingediend_op timestamptz not null default clock_timestamp(),
  correct      boolean,                                     -- leeg zolang de vraag open is
  afwijking    numeric,                                     -- inschattingsvraag: afstand tot het precieze antwoord
  slok_voor    uuid references public.players on delete set null, -- aan wie de snelste met het goede antwoord een slok gaf
  unique (player_id, nummer),                               -- één antwoord per speler per vraag
  foreign key (game_id, nummer) references public.questions on delete cascade
);
create index if not exists answers_game_idx on public.answers (game_id, nummer);

-- Database van vóór het spelen per vraag bijwerken.
alter table public.players add column if not exists wacht_op boolean not null default true;
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'games' and column_name = 'huidige_vraag') then
    alter table public.games add column huidige_vraag int not null default 0,
                             add column vraag_open boolean not null default false;
    update public.games
    set vraag_open = status = 'ronde_actief', huidige_vraag = case when status = 'ronde_actief'
      then (rondes->(huidige_ronde - 1)->>'van')::int
      else (rondes->(huidige_ronde - 1)->>'tot')::int + 1 end
    where huidige_ronde > 0;
  end if;
end $$;

-- Database van vóór de marges bijwerken.
alter table public.questions add column if not exists marge_van numeric,
                             add column if not exists marge_tot numeric;
alter table public.answers add column if not exists afwijking numeric;

-- Database van vóór de stemrondes bijwerken.
alter table public.questions add column if not exists stemmen jsonb;
alter table public.questions drop constraint if exists questions_antwoorden_check;
alter table public.questions add constraint questions_antwoorden_check check (cardinality(antwoorden) <= 20);

-- Database van vóór het slokken uitdelen bijwerken.
alter table public.answers add column if not exists slok_voor uuid references public.players on delete set null;

-- Wie op wie stemde. Dit staat bewust buiten de API: ook de host ziet alleen de aantallen.
-- In answers komt een lege rij, zodat zichtbaar is wie er al gestemd heeft.
create table if not exists intern.stemmen (
  game_id   uuid not null,
  nummer    int  not null,
  player_id uuid not null references public.players on delete cascade,
  op        uuid not null references public.players on delete cascade,
  primary key (player_id, nummer),
  foreign key (game_id, nummer) references public.questions on delete cascade
);
alter table intern.stemmen enable row level security;
revoke all on intern.stemmen from public, anon, authenticated;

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

-- Voor inschattingsvragen: het ene getal in een antwoord als '95%', 'ongeveer 95 km' of '1,5 miljoen'.
-- Leeg als er geen of meer dan één getal staat: '90 of 100' is geen inschatting.
create or replace function intern.lees_getal(antwoord text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare
  s text := intern.normaliseer(regexp_replace(antwoord, '(?<=\d)\s(?=\d{3}(?!\d))', '', 'g')); -- 10 000
  los text;
  keer text;
  gevonden text[];
begin
  if s ~ '\d' then
    keer := substring(s from '\d ?(duizend|miljoen|miljard)\M');
  else
    -- 'vijf miljoen' is 5 keer een miljoen, maar 'ongeveer duizend' is gewoon 1000.
    los := intern.met_cijfers(regexp_replace(s, ' (duizend|miljoen|miljard)\M', ''));
    if los ~ '\d' then
      keer := substring(s from ' (duizend|miljoen|miljard)\M');
      s := los;
    else
      s := intern.met_cijfers(s);
    end if;
  end if;
  -- Een cijfer dat aan een letter vastzit telt niet mee, zoals in 'km2'.
  select array_agg(m[1]) into gevonden from regexp_matches(s, '(?<![a-z0-9.])(-?\d+(?:\.\d+)?)', 'g') as m;
  if cardinality(gevonden) is distinct from 1 then return null; end if;
  return gevonden[1]::numeric * case keer when 'duizend' then 1000 when 'miljoen' then 1000000
                                          when 'miljard' then 1000000000 else 1 end;
end $$;

create or replace function intern.in_marge(antwoord text, van numeric, tot numeric) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(intern.lees_getal(antwoord) between van and tot, false)
$$;

-- ---------- Row Level Security ----------

create or replace function intern.is_host(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.games where id = p_game and host_id = (select auth.uid()))
$$;

create or replace function intern.is_speler(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players where game_id = p_game and user_id = (select auth.uid()))
$$;

-- Host: altijd. Speler: zodra de vraag dicht is.
create or replace function intern.mag_uitslag_zien(p_game uuid, p_nummer int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.games g
    where g.id = p_game
      and (g.host_id = (select auth.uid())
        or (p_nummer < g.huidige_vraag and intern.is_speler(g.id)))
  )
$$;

-- Het eigen antwoord mag altijd: 'correct' wordt pas ingevuld als de vraag dichtgaat.
create or replace function intern.is_eigen_antwoord(p_player uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players where id = p_player and user_id = (select auth.uid()))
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
  using (intern.is_eigen_antwoord(player_id) or intern.mag_uitslag_zien(game_id, nummer));
drop function if exists intern.is_eigen_open_antwoord(uuid);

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

-- 1 punt per goed antwoord, of het aantal dat bij de ronde staat; alleen vragen die dicht zijn tellen mee.
create or replace function intern.herbereken_scores(p_game uuid) returns void
language sql volatile set search_path = '' as $$
  update public.players p
  set totaalscore = (
    select coalesce(sum(coalesce((g.rondes->(q.ronde - 1)->>'punten')::int, 1)), 0) from public.answers a
    join public.games g on g.id = a.game_id
    join public.questions q on q.game_id = a.game_id and q.nummer = a.nummer
    where a.player_id = p.id and a.correct and a.nummer < g.huidige_vraag)
  where p.game_id = p_game
$$;

create or replace function intern.is_stemronde(g public.games) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((g.rondes->(g.huidige_ronde - 1)->>'stemmen')::boolean, false)
$$;

-- Sluit de open vraag en kijkt hem na: iedereen ziet nu goed of fout. De host opent zelf de
-- volgende vraag. Na de laatste vraag is de ronde dicht.
-- Roep dit alleen aan met een slot op het spel.
create or replace function intern.sluit_open_vraag(p_game uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game;
  if intern.is_stemronde(g) then
    -- Geen goed of fout: alleen de stemmen tellen.
    update public.questions set stemmen = (
      select coalesce(jsonb_object_agg(t.op, t.aantal), '{}')
      from (select op, count(*) as aantal from intern.stemmen
            where game_id = g.id and nummer = g.huidige_vraag group by op) as t)
    where game_id = g.id and nummer = g.huidige_vraag;
  else
    update public.answers a
    set correct = a.tekst <> '' and (intern.is_goed(a.tekst, q.antwoorden) or intern.in_marge(a.tekst, q.marge_van, q.marge_tot)),
        -- Het eerste antwoord is het precieze. Wie geen getal invult, krijgt geen afwijking.
        afwijking = case when q.marge_van is not null
                         then abs(intern.lees_getal(a.tekst) - intern.lees_getal(q.antwoorden[1])) end
    from public.questions q
    where a.game_id = g.id and a.nummer = g.huidige_vraag
      and q.game_id = g.id and q.nummer = g.huidige_vraag;
  end if;
  update public.games
  set huidige_vraag = g.huidige_vraag + 1, vraag_open = false,
      status = case when g.huidige_vraag >= (g.rondes->(g.huidige_ronde - 1)->>'tot')::int
                    then 'ronde_nakijken' else 'ronde_actief' end
  where id = g.id;
  perform intern.herbereken_scores(g.id);
end $$;

-- Vervallen: een vraag sluit niet meer vanzelf, alleen de host sluit hem (sluit_vraag).
drop function if exists intern.sluit_als_iedereen_klaar_is(uuid);

-- Haalt het spel op en zet het op slot; alleen voor de host.
create or replace function intern.host_spel(p_game uuid) returns public.games
language plpgsql volatile set search_path = '' as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game and host_id = auth.uid() for update;
  if not found then raise exception 'Alleen de host kan dit doen.'; end if;
  return g;
end $$;

-- p_rondes: [{"naam": "Ronde 1", "vragen": [{"vraag": "...", "antwoorden": ["..."], "marge": {"van": 95, "tot": 100}}, ...]}, ...]; marge is optioneel
-- Een stemronde heeft "stemmen": true; de vragen hebben dan geen antwoorden.
-- "punten": 2 geeft 2 punten per goed antwoord in die ronde; zonder is het 1.
create or replace function public.maak_spel(p_rondes jsonb) returns public.games
language plpgsql security definer set search_path = '' as $$
declare
  g public.games;
  r jsonb; v jsonb; aw text[]; m_van numeric; m_tot numeric;
  n int := 0; rn int := 0; van int; stemronde boolean; pt int;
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
    stemronde := coalesce((r->>'stemmen')::boolean, false);
    pt := coalesce((r->>'punten')::int, 1);
    if pt not between 1 and 10 then raise exception 'Een goed antwoord levert 1 tot 10 punten op.'; end if;
    if jsonb_typeof(r->'vragen') is distinct from 'array' or jsonb_array_length(r->'vragen') = 0 then
      raise exception 'Ronde % heeft geen vragen.', rn;
    end if;
    for v in select value from jsonb_array_elements(r->'vragen') loop
      n := n + 1;
      if n > 100 then raise exception 'Een spel heeft maximaal 100 vragen.'; end if;
      if stemronde then
        insert into public.questions (game_id, nummer, ronde, vraagtekst, antwoorden)
        values (g.id, n, rn, btrim(v->>'vraag'), '{}');
        continue;
      end if;
      if jsonb_typeof(v->'antwoorden') is distinct from 'array' then
        raise exception 'Vraag % heeft geen antwoord.', n;
      end if;
      select array_agg(btrim(x)) into aw
        from jsonb_array_elements_text(v->'antwoorden') as x where btrim(x) <> '';
      if aw is null then raise exception 'Vraag % heeft geen antwoord.', n; end if;
      m_van := (v->'marge'->>'van')::numeric;
      m_tot := (v->'marge'->>'tot')::numeric;
      if (m_van is null) <> (m_tot is null) or m_van > m_tot then
        raise exception 'De marge van vraag % klopt niet.', n;
      end if;
      insert into public.questions (game_id, nummer, ronde, vraagtekst, antwoorden, marge_van, marge_tot)
      values (g.id, n, rn, btrim(v->>'vraag'), aw, m_van, m_tot);
    end loop;
    indeling := indeling || (jsonb_build_object(
      'naam', left(coalesce(nullif(btrim(r->>'naam'), ''), 'Ronde ' || rn), 60), 'van', van, 'tot', n)
      || case when stemronde then '{"stemmen": true}'::jsonb
              when pt > 1 then jsonb_build_object('punten', pt) else '{}' end);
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

-- Opent meteen de eerste vraag. p_ronde voorkomt dat een dubbele klik een ronde overslaat.
create or replace function public.start_ronde(p_game uuid, p_ronde int) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.huidige_ronde = p_ronde and g.status = 'ronde_actief' then return g; end if;
  if g.status not in ('lobby', 'ronde_klaar') or p_ronde is distinct from g.huidige_ronde + 1
     or p_ronde > jsonb_array_length(g.rondes) then
    raise exception 'Deze ronde kan nu niet gestart worden.';
  end if;
  update public.games set status = 'ronde_actief', huidige_ronde = p_ronde, vraag_open = true,
    huidige_vraag = (g.rondes->(p_ronde - 1)->>'van')::int
  where id = g.id returning * into g;
  return g;
end $$;

-- De tekst van de vraag die nu open is, voor spelers en host. Geeft bewust geen antwoord of marge terug:
-- de rij in questions zelf blijft voor spelers dicht tot de host de vraag sluit.
create or replace function public.lees_open_vraag(p_game uuid) returns table (nummer int, vraagtekst text)
language sql stable security definer set search_path = '' as $$
  select q.nummer, q.vraagtekst
  from public.games g join public.questions q on q.game_id = g.id and q.nummer = g.huidige_vraag
  where g.id = p_game and g.vraag_open and (intern.is_host(g.id) or intern.is_speler(g.id))
$$;

-- Een antwoord staat meteen vast. De vraag blijft open tot de host hem sluit.
-- In een stemronde is p_tekst het id van de speler op wie je stemt.
create or replace function public.geef_antwoord(p_game uuid, p_nummer int, p_tekst text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games; p public.players; v_tekst text := btrim(coalesce(p_tekst, '')); v_op uuid;
begin
  select * into p from public.players where game_id = p_game and user_id = auth.uid();
  if not found then raise exception 'Je doet niet mee aan dit spel.'; end if;
  if length(v_tekst) > 200 then raise exception 'Een antwoord is maximaal 200 tekens.'; end if;

  -- Slot op het spel: een antwoord en het sluiten van de vraag kunnen elkaar zo niet kruisen.
  select * into g from public.games where id = p_game for update;
  -- Opnieuw versturen na een haperende verbinding is onschadelijk.
  if exists (select 1 from public.answers where player_id = p.id and nummer = p_nummer) then return; end if;
  if not g.vraag_open or p_nummer is distinct from g.huidige_vraag then
    raise exception 'Deze vraag is niet open.';
  end if;

  if intern.is_stemronde(g) then
    select id into v_op from public.players where game_id = g.id and id::text = v_tekst;
    if not found then raise exception 'Kies een speler uit de lijst.'; end if;
    insert into intern.stemmen (game_id, nummer, player_id, op) values (g.id, p_nummer, p.id, v_op);
    v_tekst := '';
  end if;
  insert into public.answers (game_id, nummer, player_id, tekst) values (g.id, p_nummer, p.id, v_tekst);
  -- Wie weer antwoordt, doet weer mee.
  update public.players set wacht_op = true where id = p.id and not wacht_op;
end $$;

create or replace function public.open_vraag(p_game uuid, p_nummer int) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.status <> 'ronde_actief' or p_nummer is distinct from g.huidige_vraag then
    raise exception 'Deze vraag kan nu niet open.';
  end if;
  update public.games set vraag_open = true where id = g.id returning * into g;
  return g;
end $$;

-- Alleen de host sluit een vraag. p_nummer voorkomt dat een dubbele klik een vraag overslaat.
create or replace function public.sluit_vraag(p_game uuid, p_nummer int) returns public.games
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if g.vraag_open and g.huidige_vraag = p_nummer then
    perform intern.sluit_open_vraag(g.id);
    select * into g from public.games where id = g.id;
  end if;
  return g;
end $$;

-- Voor wie weg is: deze speler doet even niet mee, tot die weer antwoordt.
create or replace function public.wacht_op_speler(p_game uuid, p_speler uuid, p_wacht boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games := intern.host_spel(p_game);
begin
  if p_wacht is null then raise exception 'Kies of deze speler wel of niet meedoet.'; end if;
  update public.players set wacht_op = p_wacht where id = p_speler and game_id = g.id;
end $$;

-- Wie als eerste het goede antwoord gaf, laat één andere speler drinken. Dat kan tot de volgende vraag opengaat.
-- Niet bij inschattingsvragen: daar drinkt al wie er het verst naast zit.
create or replace function public.geef_slok(p_game uuid, p_nummer int, p_speler uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.games; p public.players; snelste public.answers;
begin
  select * into p from public.players where game_id = p_game and user_id = auth.uid();
  if not found then raise exception 'Je doet niet mee aan dit spel.'; end if;
  select * into g from public.games where id = p_game for update;
  -- Een gegeven slok staat vast; opnieuw versturen is onschadelijk.
  if exists (select 1 from public.answers
             where player_id = p.id and nummer = p_nummer and slok_voor is not null) then return; end if;
  if g.vraag_open or g.status not in ('ronde_actief', 'ronde_nakijken') or p_nummer is distinct from g.huidige_vraag - 1 then
    raise exception 'Je kunt voor deze vraag geen slok meer uitdelen.';
  end if;
  if exists (select 1 from public.answers where game_id = g.id and nummer = p_nummer and slok_voor is not null) then
    raise exception 'Voor deze vraag is al een slok uitgedeeld.';
  end if;
  select a.* into snelste
  from public.answers a join public.questions q on q.game_id = a.game_id and q.nummer = a.nummer
  where a.game_id = g.id and a.nummer = p_nummer and a.correct and q.marge_van is null
  order by a.ingediend_op limit 1;
  if snelste.player_id is distinct from p.id then
    raise exception 'Alleen wie als eerste het goede antwoord gaf, deelt een slok uit.';
  end if;
  if p_speler = p.id or not exists (select 1 from public.players where id = p_speler and game_id = g.id) then
    raise exception 'Kies een andere speler uit de lijst.';
  end if;
  update public.answers set slok_voor = p_speler where id = snelste.id;
end $$;

-- Vervallen sinds het spelen per vraag.
drop function if exists public.sluit_ronde(uuid, int);
drop function if exists public.heropen_ronde(uuid);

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
  if g.status <> 'ronde_nakijken' then raise exception 'De ronde is nog bezig.'; end if;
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
  intern.is_eigen_antwoord(uuid), intern.mag_uitslag_zien(uuid, int)
  to authenticated;

revoke all on function
  public.maak_spel(jsonb), public.doe_mee(text, text), public.start_ronde(uuid, int), public.lees_open_vraag(uuid),
  public.geef_antwoord(uuid, int, text), public.open_vraag(uuid, int), public.sluit_vraag(uuid, int), public.wacht_op_speler(uuid, uuid, boolean),
  public.beoordeel(uuid, uuid[], boolean), public.geef_slok(uuid, int, uuid), public.toon_uitslag(uuid), public.rond_spel_af(uuid)
  from public, anon;
grant execute on function
  public.maak_spel(jsonb), public.doe_mee(text, text), public.start_ronde(uuid, int), public.lees_open_vraag(uuid),
  public.geef_antwoord(uuid, int, text), public.open_vraag(uuid, int), public.sluit_vraag(uuid, int), public.wacht_op_speler(uuid, uuid, boolean),
  public.beoordeel(uuid, uuid[], boolean), public.geef_slok(uuid, int, uuid), public.toon_uitslag(uuid), public.rond_spel_af(uuid)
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
