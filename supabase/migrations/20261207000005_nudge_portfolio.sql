-- Nudge portfolio (Nudge build-plan step 5.7): a public page built from the student's profile.
-- Runs after 20261207000002_nudge_profile_inputs.sql, whose profile_facts table and
-- profiles.skills and profiles.languages columns it reads.
--
--   * nudge.portfolios               the student's settings: address, name, headline, about,
--                                    which confirmed facts to show, and whether it is published
--   * public.nudge_published_portfolio(slug)
--                                    the only way to read a portfolio without signing in. It
--                                    builds the page live from the current profile, so a fact
--                                    that is deleted or unconfirmed disappears at once. It
--                                    returns no ids, and nobody can write what it returns.
--
-- The function is in public, not nudge, so anon still gets nothing in the nudge schema.
-- It is the second thing a Nudge migration adds to public (after
-- own_account_deletion_refusal); nothing that was already in public changes.

create table nudge.portfolios (
  user_id uuid default auth.uid() references auth.users (id) on delete cascade,
  -- The address: /p/<slug> on the Nudge site. Lowercase letters and digits with single
  -- hyphens between them, 3 to 40 characters; so never ".", ".." or a slash of either kind,
  -- which the Nudge site refuses as an address too (lib/auth/routes.ts).
  slug text not null
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 40)
    -- Addresses that could look official. Keep in step with RESERVED_SLUGS in
    -- lib/portfolio/types.ts in the Nudge repository.
    check (slug not in ('admin', 'api', 'app', 'login', 'logout', 'auth', 'settings',
      'profile', 'dashboard', 'help', 'support', 'about', 'privacy', 'terms', 'nudge',
      'apogee', 'delftrate', 'www', 'p', 'new', 'edit')),
  display_name text not null check (char_length(display_name) <= 80 and display_name ~ '\S'),
  headline text not null default '' check (char_length(headline) <= 160),
  about text not null default '' check (char_length(about) <= 2000),
  -- Ids of the student's facts, in the order to show them. An id that is not (or no longer)
  -- a confirmed fact of this student is skipped by the function below.
  fact_ids uuid[] not null default '{}'
    check (cardinality(fact_ids) <= 30 and coalesce(array_ndims(fact_ids), 1) = 1
      and array_position(fact_ids, null) is null),
  show_degree boolean not null default true,
  show_skills boolean not null default true,
  show_languages boolean not null default true,
  -- Null while it is a draft. Set when the student publishes, cleared when they unpublish.
  -- The time is the database's own (see the trigger below).
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Named, because the Nudge site tells "you already have a portfolio" from "this address
  -- is taken" by the name of the constraint in the error (lib/portfolio/actions.ts).
  constraint portfolios_pkey primary key (user_id),
  constraint portfolios_slug_key unique (slug)
);

create trigger set_updated_at before update on nudge.portfolios
  for each row execute function nudge_private.set_updated_at();

-- The time of publishing is the time it happened. Whatever time is sent when a portfolio is
-- published, or published again, becomes now(); a portfolio that stays published keeps its
-- time. So the date the public page carries cannot be put in the past or the future.
create function nudge_private.portfolio_published_now() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.published_at is not null
     and (tg_op = 'INSERT' or new.published_at is distinct from old.published_at) then
    new.published_at = now();
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.portfolio_published_now() from public;

create trigger portfolio_published_now before insert or update on nudge.portfolios
  for each row execute function nudge_private.portfolio_published_now();

alter table nudge.portfolios enable row level security;
revoke all on nudge.portfolios from anon, authenticated;
grant all on nudge.portfolios to service_role;
grant select, insert, update, delete on nudge.portfolios to authenticated;

create policy "Students read their own rows" on nudge.portfolios
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students create their own rows" on nudge.portfolios
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students update their own rows" on nudge.portfolios
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Students delete their own rows" on nudge.portfolios
  for delete to authenticated using (user_id = (select auth.uid()));

-- The public page. Security definer, because the reader is usually signed out; it reads
-- only published rows and only what the student chose: confirmed facts from fact_ids (in
-- that order), and the degree, skills and languages when their switches are on. No id of
-- the student, a fact or a programme is returned.
--
-- A page is public only while its account is in good standing: the address confirmed, a
-- finished DelftRate registration, and not blocked. Blocking an account in the admin panel
-- therefore takes its page down at once, which is how a page is removed.
create function public.nudge_published_portfolio(p_slug text) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'displayName', p.display_name,
    'headline', p.headline,
    'about', p.about,
    'publishedAt', p.published_at,
    'degree', case when p.show_degree then (
      select jsonb_build_object('programmeName', pr.name, 'year', dp.year)
      from public.profiles dp
      left join public.programmes pr on pr.id = dp.programme_id
      where dp.id = p.user_id
    ) end,
    'skills', case when p.show_skills then coalesce(
      (select to_jsonb(np.skills) from nudge.profiles np where np.id = p.user_id), '[]'::jsonb)
      else '[]'::jsonb end,
    'languages', case when p.show_languages then coalesce(
      (select to_jsonb(np.languages) from nudge.profiles np where np.id = p.user_id), '[]'::jsonb)
      else '[]'::jsonb end,
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object('kind', f.kind, 'body', f.body)
                       order by array_position(p.fact_ids, f.id))
      from nudge.profile_facts f
      where f.user_id = p.user_id
        and f.confirmed_at is not null
        and f.id = any (p.fact_ids)
    ), '[]'::jsonb)
  )
  from nudge.portfolios p
  join auth.users u on u.id = p.user_id
  where p.slug = p_slug
    and p.published_at is not null
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
    and exists (select 1 from public.profiles dp where dp.id = p.user_id)
$$;

revoke all on function public.nudge_published_portfolio(text) from public;
grant execute on function public.nudge_published_portfolio(text) to anon, authenticated;
