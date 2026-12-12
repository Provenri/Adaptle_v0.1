alter table public.catalog_items
  add column google_books_volume_id text,
  add column google_books_source_isbn13 text,
  add column google_books_cover_variant text,
  add column google_books_cover_width integer check (google_books_cover_width > 0),
  add column google_books_cover_height integer check (google_books_cover_height > 0),
  add column google_books_cover_validated_at timestamptz;

comment on column public.catalog_items.google_books_volume_id is
  'Google Books volume ID selected for the stored cover.';
comment on column public.catalog_items.google_books_source_isbn13 is
  'ISBN-13 from the selected Google Books volume, which may differ from the catalogue edition.';
comment on column public.catalog_items.google_books_cover_variant is
  'Selected imageLinks key or zoom variant used to validate the cover.';
comment on column public.catalog_items.google_books_cover_validated_at is
  'Time the stored Google Books cover last passed image validation.';

create table public.google_books_cover_overrides (
  isbn13 text primary key references public.catalog_items (isbn13) on delete cascade,
  volume_id text not null,
  note text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_books_cover_overrides enable row level security;

comment on table public.google_books_cover_overrides is
  'Editorially reviewed Google Books volume IDs for catalogue records whose title/ISBN searches omit the intended cover.';

grant select, insert, update, delete on public.google_books_cover_overrides to service_role;
revoke all on public.google_books_cover_overrides from public, anon, authenticated;

insert into public.google_books_cover_overrides (isbn13, volume_id, note)
values (
  '9780224026093',
  'PPPA0PPJALUC',
  'London Fields: reviewed Google Books Random House edition; ISBN search returns incomplete cover assets.'
)
on conflict (isbn13) do update
set volume_id = excluded.volume_id,
    note = excluded.note,
    active = true,
    updated_at = now();
