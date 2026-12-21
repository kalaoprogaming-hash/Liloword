-- Liloword · schéma serveur dans le projet Supabase « app » (partagé avec Kalword). Déjà appliqué ; gardé ici pour référence.
-- Schéma privé : seule la fonction Edge « liloword » y accède (connexion Postgres directe). RLS activé, aucun droit pour anon/authenticated.
create schema if not exists liloword;
revoke all on schema liloword from public, anon, authenticated;

-- joueurs : un pseudo unique (sans tenir compte des majuscules)
create table liloword.players (user_id uuid primary key references auth.users (id) on delete cascade,
  pseudo text not null check (char_length(pseudo) between 3 and 16), avatar smallint not null default 0 check (avatar between 0 and 31),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index players_pseudo_key on liloword.players (lower(pseudo));

-- sauvegarde légère (indices, défis récents)
create table liloword.saves (user_id uuid primary key references auth.users (id) on delete cascade, data jsonb not null,
  updated_at timestamptz not null default now());

-- meilleure partie par niveau, rejouée coup par coup par la fonction (journal avec les mots annulés, temps de résolution)
create table liloword.levels (user_id uuid not null references auth.users (id) on delete cascade,
  level integer not null check (level between 1 and 1000), moves smallint not null check (moves between 1 and 60),
  stars smallint not null check (stars between 1 and 3), chain text not null check (char_length(chain) <= 500),
  log text check (char_length(log) <= 1200), secs integer check (secs between 0 and 86400),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key (user_id, level));
create index levels_recent_idx on liloword.levels (user_id, created_at);

-- début de chaque niveau, noté par le serveur : le temps de résolution ne dépend pas du téléphone
create table liloword.starts (user_id uuid not null references auth.users (id) on delete cascade,
  level integer not null check (level between 1 and 1000), started_at timestamptz not null default now(), primary key (user_id, level));

-- anti-triche : alertes (trop rapide, trop de niveaux d'un coup) ; à 3 alertes, le joueur n'apparaît plus aux classements
create table liloword.flags (id bigint generated always as identity primary key, user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(), kind text not null check (char_length(kind) <= 20), detail text check (char_length(detail) <= 300));
create index flags_user_idx on liloword.flags (user_id, at desc);
create table liloword.suspects (user_id uuid primary key references auth.users (id) on delete cascade,
  n smallint not null default 0, updated_at timestamptz not null default now());

-- classement des étoiles
create table liloword.totals (user_id uuid primary key references auth.users (id) on delete cascade,
  stars integer not null default 0, levels integer not null default 0, updated_at timestamptz not null default now());
create index totals_rank_idx on liloword.totals (stars desc, levels desc, updated_at);

-- défi du jour : départ noté par le serveur, meilleur résultat gardé
create table liloword.daily (user_id uuid not null references auth.users (id) on delete cascade,
  day integer not null check (day between 0 and 100000), started_at timestamptz not null default now(),
  moves smallint check (moves between 1 and 60), secs integer check (secs >= 0), chain text check (char_length(chain) <= 500),
  log text check (char_length(log) <= 1200), play_secs integer check (play_secs between 0 and 86400),
  done_at timestamptz, primary key (user_id, day));
create index daily_rank_idx on liloword.daily (day, moves, secs, done_at) where moves is not null;

-- copies vérifiées (par empreinte SHA-256) des fichiers publiés : mots.txt et niveaux.txt
create table liloword.dict (hash text primary key check (hash ~ '^[0-9a-f]{64}$'), body text not null, fetched_at timestamptz not null default now());

alter table liloword.players enable row level security;
alter table liloword.saves enable row level security;
alter table liloword.levels enable row level security;
alter table liloword.totals enable row level security;
alter table liloword.daily enable row level security;
alter table liloword.dict enable row level security;
alter table liloword.starts enable row level security;
alter table liloword.flags enable row level security;
alter table liloword.suspects enable row level security;
revoke all on all tables in schema liloword from public, anon, authenticated;
