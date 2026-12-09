create extension if not exists pgcrypto;

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  isbn text not null unique,
  title text not null check (char_length(title) between 1 and 180),
  author text not null check (char_length(author) between 1 and 120),
  cover_url text,
  description text check (description is null or char_length(description) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete cascade
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 10 and 4000),
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists reviews_created_at_idx on public.reviews (created_at desc);
create index if not exists reviews_book_id_idx on public.reviews (book_id);
create index if not exists comments_review_id_idx on public.comments (review_id, created_at);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'book-covers',
  'book-covers',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Readers can upload their own book covers" on storage.objects;
create policy "Readers can upload their own book covers"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Readers can delete their own book covers" on storage.objects;
create policy "Readers can delete their own book covers"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'book-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

alter table public.books enable row level security;
alter table public.reviews enable row level security;
alter table public.comments enable row level security;

drop policy if exists "Books are readable by everyone" on public.books;
create policy "Books are readable by everyone"
  on public.books for select using (true);

drop policy if exists "Authenticated readers can add books" on public.books;
create policy "Authenticated readers can add books"
  on public.books for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "Book creators can update their books" on public.books;
create policy "Book creators can update their books"
  on public.books for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "Book creators can delete their books" on public.books;
create policy "Book creators can delete their books"
  on public.books for delete to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "Reviews are readable by everyone" on public.reviews;
create policy "Reviews are readable by everyone"
  on public.reviews for select using (true);

drop policy if exists "Authenticated readers can add their reviews" on public.reviews;
create policy "Authenticated readers can add their reviews"
  on public.reviews for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and author_name = coalesce(
      nullif(trim(auth.jwt()->'user_metadata'->>'display_name'), ''),
      nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), ''),
      'Reader'
    )
  );

drop policy if exists "Readers can update their own reviews" on public.reviews;
create policy "Readers can update their own reviews"
  on public.reviews for update to authenticated
  using (author_id = (select auth.uid()))
  with check (
    author_id = (select auth.uid())
    and author_name = coalesce(
      nullif(trim(auth.jwt()->'user_metadata'->>'display_name'), ''),
      nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), ''),
      'Reader'
    )
  );

drop policy if exists "Readers can delete their own reviews" on public.reviews;
create policy "Readers can delete their own reviews"
  on public.reviews for delete to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "Comments are readable by everyone" on public.comments;
create policy "Comments are readable by everyone"
  on public.comments for select using (true);

drop policy if exists "Authenticated readers can add their comments" on public.comments;
create policy "Authenticated readers can add their comments"
  on public.comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and author_name = coalesce(
      nullif(trim(auth.jwt()->'user_metadata'->>'display_name'), ''),
      nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), ''),
      'Reader'
    )
  );

drop policy if exists "Readers can update their own comments" on public.comments;
create policy "Readers can update their own comments"
  on public.comments for update to authenticated
  using (author_id = (select auth.uid()))
  with check (
    author_id = (select auth.uid())
    and author_name = coalesce(
      nullif(trim(auth.jwt()->'user_metadata'->>'display_name'), ''),
      nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), ''),
      'Reader'
    )
  );

drop policy if exists "Readers can delete their own comments" on public.comments;
create policy "Readers can delete their own comments"
  on public.comments for delete to authenticated
  using (author_id = (select auth.uid()));

create or replace function public.create_book_review(
  p_isbn text,
  p_title text,
  p_author text,
  p_cover_url text,
  p_description text,
  p_review_title text,
  p_review_body text,
  p_review_rating smallint
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_book_id uuid;
  v_review_id uuid;
  v_user_id uuid := auth.uid();
  v_author_name text := coalesce(
    nullif(trim(auth.jwt()->'user_metadata'->>'display_name'), ''),
    nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), ''),
    'Reader'
  );
begin
  if v_user_id is null then
    raise exception 'Sign in to publish a review.';
  end if;

  insert into public.books (isbn, title, author, cover_url, description, created_by)
  values (
    upper(regexp_replace(trim(p_isbn), '[^0-9Xx]', '', 'g')),
    trim(p_title),
    trim(p_author),
    nullif(trim(p_cover_url), ''),
    nullif(trim(p_description), ''),
    v_user_id
  )
  on conflict (isbn) do nothing
  returning id into v_book_id;

  if v_book_id is null then
    select id into v_book_id
    from public.books
    where isbn = upper(regexp_replace(trim(p_isbn), '[^0-9Xx]', '', 'g'));
  end if;

  insert into public.reviews (book_id, author_id, author_name, title, body, rating)
  values (v_book_id, v_user_id, v_author_name, trim(p_review_title), trim(p_review_body), p_review_rating)
  returning id into v_review_id;

  return v_review_id;
end;
$$;

revoke all on function public.create_book_review(text, text, text, text, text, text, text, smallint) from public;
grant execute on function public.create_book_review(text, text, text, text, text, text, text, smallint) to authenticated;

grant select on public.books, public.reviews, public.comments to anon, authenticated;
grant insert, update, delete on public.books, public.reviews, public.comments to authenticated;
