-- Liloword v2 : comptes invités (sans e-mail), versions gardées par le serveur, défis du jour secrets, Course, Duel,
-- ligues de la semaine, parrainage, cadeaux, signalements, messages, statistiques, erreurs, notifications, définitions.
-- Schéma privé : seule la fonction Edge « liloword » y accède (connexion Postgres directe). RLS activé, aucun droit pour anon/authenticated.
create schema if not exists liloword;
revoke all on schema liloword from public, anon, authenticated;

-- l'ancien schéma n'avait aucun joueur : on repart proprement
drop table if exists liloword.tokens, liloword.players, liloword.saves, liloword.levels, liloword.totals, liloword.daily,
  liloword.starts, liloword.flags, liloword.suspects cascade;

create table liloword.accounts (
  pid uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete cascade,      -- compte Supabase (e-mail, Google, Facebook)
  recovery_hash text unique check (recovery_hash ~ '^[0-9a-f]{64}$'),    -- empreinte du code de sauvegarde
  seed integer not null check (seed > 0),                                -- choisit la version de chaque niveau
  ref_code text not null unique check (ref_code ~ '^[A-Z0-9]{6}$'),      -- code de parrainage
  referred_by uuid references liloword.accounts (pid) on delete set null,
  ref_paid boolean not null default false,
  plus_until timestamptz,                                                -- Liloword+
  admin boolean not null default false,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now());
create index accounts_seen_idx on liloword.accounts (seen_at);
create index accounts_ref_idx on liloword.accounts (referred_by);

-- jetons des appareils : un par téléphone (le même compte peut servir sur plusieurs), seule l'empreinte est gardée
create table liloword.tokens (hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  pid uuid not null references liloword.accounts (pid) on delete cascade,
  created_at timestamptz not null default now(), used_at timestamptz not null default now());
create index tokens_pid_idx on liloword.tokens (pid, created_at desc);

create table liloword.players (pid uuid primary key references liloword.accounts (pid) on delete cascade,
  pseudo text not null check (char_length(pseudo) between 3 and 16), avatar smallint not null default 0 check (avatar between 0 and 31),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index players_pseudo_key on liloword.players (lower(pseudo));

create table liloword.saves (pid uuid primary key references liloword.accounts (pid) on delete cascade, data jsonb not null,
  updated_at timestamptz not null default now());

-- meilleure partie par niveau, rejouée coup par coup ; path = chemin final, words = mots validés (annulés compris)
create table liloword.levels (pid uuid not null references liloword.accounts (pid) on delete cascade,
  level integer not null check (level between 1 and 1000), path smallint not null check (path between 1 and 60),
  words smallint not null check (words between 1 and 60), stars smallint not null check (stars between 1 and 3),
  gem boolean not null default false, vi smallint not null check (vi between 0 and 15), ranked boolean not null default true,
  chain text not null check (char_length(chain) <= 500), log text check (char_length(log) <= 1200), secs integer check (secs between 0 and 86400),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key (pid, level));
create index levels_recent_idx on liloword.levels (pid, created_at);

-- solutions vues : chacune débloque la version suivante du niveau (et le sort du classement)
create table liloword.reveals (pid uuid not null references liloword.accounts (pid) on delete cascade,
  level integer not null check (level between 1 and 1000), n smallint not null default 1 check (n between 1 and 99), primary key (pid, level));

-- départs notés par le serveur : le temps ne dépend pas du téléphone
create table liloword.starts (pid uuid not null references liloword.accounts (pid) on delete cascade,
  kind text not null check (kind in ('niveau', 'jour')), ref integer not null, started_at timestamptz not null default now(),
  primary key (pid, kind, ref));

create table liloword.flags (id bigint generated always as identity primary key,
  pid uuid not null references liloword.accounts (pid) on delete cascade, at timestamptz not null default now(),
  kind text not null check (char_length(kind) <= 20), detail text check (char_length(detail) <= 300));
create index flags_pid_idx on liloword.flags (pid, at desc);
create index flags_at_idx on liloword.flags (at desc);
create table liloword.suspects (pid uuid primary key references liloword.accounts (pid) on delete cascade,
  n smallint not null default 0, updated_at timestamptz not null default now());

create table liloword.totals (pid uuid primary key references liloword.accounts (pid) on delete cascade,
  stars integer not null default 0, levels integer not null default 0, gems integer not null default 0,
  updated_at timestamptz not null default now());
create index totals_rank_idx on liloword.totals (stars desc, levels desc, updated_at);

-- défis du jour : gardés secrets ici, servis le jour même
create table liloword.days (day integer primary key check (day between 0 and 100000), a text not null, b text not null,
  par smallint not null check (par between 2 and 12));

create table liloword.daily (pid uuid not null references liloword.accounts (pid) on delete cascade,
  day integer not null check (day between 0 and 100000), started_at timestamptz not null default now(),
  path smallint check (path between 1 and 60), words smallint, secs integer check (secs >= 0),
  chain text check (char_length(chain) <= 500), log text check (char_length(log) <= 1200), play_secs integer,
  ranked boolean not null default true, done_at timestamptz, primary key (pid, day));
create index daily_rank_idx on liloword.daily (day, path, secs, done_at) where path is not null;

-- Course : le plus de parties en 3 minutes ; graine tirée par le serveur
create table liloword.course (id bigint generated always as identity primary key,
  pid uuid not null references liloword.accounts (pid) on delete cascade, seed integer not null,
  started_at timestamptz not null default now(), score integer, solved integer, done_at timestamptz);
create index course_day_idx on liloword.course (done_at desc) where score is not null;
create index course_pid_idx on liloword.course (pid, started_at desc);

-- Duel : la même échelle pour deux joueurs (ou plus), le plus court puis le plus rapide gagne
create table liloword.duels (code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  creator uuid references liloword.accounts (pid) on delete set null, a text not null, b text not null,
  par smallint not null, created_at timestamptz not null default now());
create table liloword.duel_results (code text not null references liloword.duels (code) on delete cascade,
  pid uuid not null references liloword.accounts (pid) on delete cascade, started_at timestamptz not null default now(),
  path smallint, words smallint, secs integer, chain text check (char_length(chain) <= 500), done_at timestamptz,
  primary key (code, pid));
create index duel_results_pid_idx on liloword.duel_results (pid);

-- ligues de la semaine : groupes de 30 joueurs du même palier
create table liloword.league (week integer not null, pid uuid not null references liloword.accounts (pid) on delete cascade,
  tier smallint not null default 0 check (tier between 0 and 7), grp integer not null, points integer not null default 0,
  updated_at timestamptz not null default now(), primary key (week, pid));
create index league_grp_idx on liloword.league (week, tier, grp, points desc);

-- cadeaux venus du serveur (parrainage, administration) : remis une seule fois
create table liloword.gifts (id bigint generated always as identity primary key,
  pid uuid not null references liloword.accounts (pid) on delete cascade, kind text not null check (char_length(kind) <= 20),
  payload jsonb not null default '{}', created_at timestamptz not null default now(), claimed_at timestamptz);
create index gifts_open_idx on liloword.gifts (pid) where claimed_at is null;

create table liloword.reports (id bigint generated always as identity primary key,
  reporter uuid references liloword.accounts (pid) on delete set null,
  target uuid not null references liloword.accounts (pid) on delete cascade, pseudo text,
  reason text check (char_length(reason) <= 200), at timestamptz not null default now(), handled boolean not null default false);

create table liloword.messages (id bigint generated always as identity primary key,
  pid uuid references liloword.accounts (pid) on delete set null, email text check (char_length(email) <= 200),
  kind text not null default 'contact' check (char_length(kind) <= 20), body text not null check (char_length(body) between 2 and 3000),
  at timestamptz not null default now(), handled boolean not null default false);

-- statistiques d'usage (identifiant de joueur pseudonyme, pas de cookie) et erreurs de l'appli
create table liloword.events (id bigint generated always as identity primary key, pid uuid, at timestamptz not null default now(),
  kind text not null check (char_length(kind) <= 24), n integer, v jsonb);
create index events_at_idx on liloword.events (at);
create index events_kind_idx on liloword.events (kind, at);
create index events_pid_idx on liloword.events (pid) where pid is not null;
create table liloword.errors (id bigint generated always as identity primary key, pid uuid, at timestamptz not null default now(),
  msg text check (char_length(msg) <= 500), stack text check (char_length(stack) <= 2000), ver text check (char_length(ver) <= 40),
  ua text check (char_length(ua) <= 300), url text check (char_length(url) <= 300));
create index errors_at_idx on liloword.errors (at desc);
create index errors_pid_idx on liloword.errors (pid) where pid is not null;

-- notifications (Web Push) : rappels choisis par le joueur
create table liloword.push_subs (id bigint generated always as identity primary key,
  pid uuid not null references liloword.accounts (pid) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000), p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100), hour smallint not null default 18 check (hour between 0 and 23),
  tz smallint not null default 0 check (tz between -840 and 840), kinds text[] not null default '{jour,serie,vies}',
  lives_full_at timestamptz, last_jour integer, last_serie integer, last_vies timestamptz,
  failures smallint not null default 0, created_at timestamptz not null default now());
create index push_pid_idx on liloword.push_subs (pid);

-- fichiers du jeu (mots, niveaux…), repérés par leur empreinte SHA-256
create table if not exists liloword.dict (hash text primary key check (hash ~ '^[0-9a-f]{64}$'), body text not null,
  fetched_at timestamptz not null default now());

-- limite de requêtes partagée entre les instances de la fonction ; réglages et secrets du serveur ; définitions en cache
create table liloword.ratelimit (key text not null, win bigint not null, n integer not null default 0, primary key (key, win));
create table liloword.config (key text primary key, value jsonb not null);
create table liloword.defs (word text primary key, body jsonb not null, fetched_at timestamptz not null default now());

alter table liloword.accounts enable row level security;
alter table liloword.players enable row level security;
alter table liloword.saves enable row level security;
alter table liloword.levels enable row level security;
alter table liloword.tokens enable row level security;
alter table liloword.reveals enable row level security;
alter table liloword.starts enable row level security;
alter table liloword.flags enable row level security;
alter table liloword.suspects enable row level security;
alter table liloword.totals enable row level security;
alter table liloword.days enable row level security;
alter table liloword.daily enable row level security;
alter table liloword.course enable row level security;
alter table liloword.duels enable row level security;
alter table liloword.duel_results enable row level security;
alter table liloword.league enable row level security;
alter table liloword.gifts enable row level security;
alter table liloword.reports enable row level security;
alter table liloword.messages enable row level security;
alter table liloword.events enable row level security;
alter table liloword.errors enable row level security;
alter table liloword.push_subs enable row level security;
alter table liloword.ratelimit enable row level security;
alter table liloword.config enable row level security;
alter table liloword.defs enable row level security;
alter table liloword.dict enable row level security;
revoke all on all tables in schema liloword from public, anon, authenticated;
