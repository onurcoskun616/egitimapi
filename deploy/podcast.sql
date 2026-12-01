-- Podcast Stüdyosu tablosu. Sunucu açılışında otomatik uygulanır (psql, kendi sunucu modunda).
create table if not exists podcast_projects (
  id uuid primary key default gen_random_uuid(),
  title text, topic text not null, opts jsonb not null default '{}',
  stage text not null default 'script', status text not null default 'idle',
  progress text, error text,
  script jsonb, audio jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table podcast_projects add column if not exists video jsonb;
notify pgrst, 'reload schema';
