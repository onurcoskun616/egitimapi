-- YouTube Stüdyosu tabloları. Sunucu açılışında otomatik uygulanır (psql, kendi sunucu modunda).
create table if not exists youtube_channels (
  id uuid primary key default gen_random_uuid(),
  name text not null, data jsonb not null default '{}',
  plan jsonb, stats jsonb, history jsonb not null default '[]',
  status text not null default 'idle', progress text, error text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists youtube_episodes (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null, day int, title text, topic text not null, opts jsonb not null default '{}',
  stage text not null default 'script', status text not null default 'idle',
  progress text, error text, script jsonb, voice jsonb, video jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists youtube_episodes_channel on youtube_episodes (channel_id, day);
notify pgrst, 'reload schema';
