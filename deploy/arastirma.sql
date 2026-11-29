-- Sinema → Araştırma dosyaları tablosu. Sunucu açılışında otomatik uygulanır (psql, kendi sunucu modunda).
create table if not exists sinema_arastirma (
  id uuid primary key default gen_random_uuid(),
  title text not null, period text not null,
  scope text default '', seed text default '', notes text default '',
  narrator text default 'Cebertî', duration int default 25,
  agents jsonb not null default '[]',
  stage text not null default 'research', status text not null default 'idle',
  progress jsonb, error text,
  reports jsonb, cards jsonb, dropped jsonb, gaps jsonb, summary text,
  script jsonb, review jsonb, projects jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table sinema_arastirma add column if not exists meta jsonb;
alter table sinema_arastirma add column if not exists package jsonb;
alter table sinema_arastirma add column if not exists continuity jsonb;
alter table sinema_arastirma add column if not exists lexicon jsonb;
notify pgrst, 'reload schema';
