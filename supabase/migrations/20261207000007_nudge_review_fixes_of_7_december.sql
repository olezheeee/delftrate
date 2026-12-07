-- Nudge: fixes from the review of the release of 7 December (pull request #87). Written to
-- run on a database that has 20261207000001..6 applied, so it only adds checks, replaces
-- functions and indexes, and corrects one comment. Nothing in DelftRate's own tables changes.
--
--   1. A saved login's site cannot be an IP address written in hex.
--   2. A fact's text is plain text, like the other texts a public portfolio shows.
--   3. A name, skill or language cannot be made of invisible characters only.
--   4. The row limit lets an upsert of a row that already exists through.
--   5. Career pages are told apart by their exact address; hiring-system boards still
--      ignore capitals.
--   6. The comment on portfolios.taken_down_at says what a takedown does not survive.
--
-- The new checks are tested against the rows that exist, and so are the list checks that
-- get stricter by a replaced function (step 3 looks for such rows itself and stops the
-- migration if it finds one). The development project had no saved logins, facts,
-- portfolios, feeds, answers or rules on 7 December 2026.

-- ---------------------------------------------------------------------------
-- 1. The vault's site check refused names made of digits and dots only, so "0x7f.0.0.1" and
-- "0xa9.0xfe.0xa9.0xfe" passed, and a browser reads both as addresses (127.0.0.1 and
-- 169.254.169.254). A public host name ends in a label that starts with a letter; an
-- address in any notation does not. Keep normalizeSite in Nudge's lib/vault/site.ts in step.
-- ---------------------------------------------------------------------------
alter table nudge.vault_credentials
  add constraint vault_credentials_site_ends_in_a_name check (site ~ '[.][a-z][a-z0-9-]*$');

-- ---------------------------------------------------------------------------
-- 2 and 3. Plain text with something to see in it.
-- ---------------------------------------------------------------------------

-- True when a text has at least one character that shows: not white space, and not one of
-- the characters that take no room or look like a space (no-break and other spaces, soft
-- hyphen, joiners and marks on their own, fillers, the empty braille cell, tag characters).
-- Every such character is written as an escape, here and below, so the file holds no
-- character that cannot be seen.
-- Used in check constraints, which run as whoever writes the row.
create function nudge_private.has_visible_text(p_text text) returns boolean
language sql immutable
set search_path = ''
as $$
  select p_text ~ '[^\s\u00A0\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]';
$$;
revoke all on function nudge_private.has_visible_text(text) from public, anon;
grant execute on function nudge_private.has_visible_text(text) to authenticated, service_role;

-- The same function as in 20261207000002, with one more rule: every entry has something to
-- see in it. The checks that call it keep pointing at it. The rule is written out here, not
-- a call of has_visible_text: this function runs as whoever writes the row, and the server
-- (service_role) has no right to look a function up in nudge_private by name.
create or replace function nudge_private.text_list_ok(p_list text[], p_max integer, p_pattern text default '\S')
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(array_ndims(p_list), 1) = 1
    and not exists (
      select 1 from unnest(p_list) as e(entry)
      where e.entry is null or char_length(e.entry) > p_max or e.entry !~ p_pattern
        or e.entry ~ '[\u0001-\u001F\u007F-\u009F\u200B\u2028-\u202E\u2060\u2066-\u2069\uFEFF]'
        or e.entry !~ '[^\s\u00A0\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'
    );
$$;

-- Replacing the function does not test the rows that are already there, and a row that
-- breaks the new rule would refuse every later change. So look, and stop if there is one.
do $$
begin
  if exists (select 1 from nudge.profiles p where not (
        nudge_private.text_list_ok(p.skills, 80) and nudge_private.text_list_ok(p.languages, 80)
        and nudge_private.text_list_ok(p.target_roles, 80)
        and nudge_private.text_list_ok(p.countries, 2, '^[A-Z]{2}$')))
     or exists (select 1 from nudge.rules r
        where not nudge_private.text_list_ok(r.excluded_company_names, 200))
     or exists (select 1 from nudge.answers a where not nudge_private.text_list_ok(a.tags, 40)) then
    raise exception 'A profile, rules or answers row has a list entry with nothing to see in it; clean it first';
  end if;
end $$;

alter table nudge.portfolios
  add constraint portfolios_display_name_visible check (nudge_private.has_visible_text(display_name));

-- A fact may have line breaks and tabs, like About; nothing else that does not show.
-- Facts are read from CV files and LinkedIn text, where a byte-order mark, a zero-width
-- space or a form feed is common, so those are taken out on the way in instead of refusing
-- the fact (and with it every other fact of the same CV). A line or paragraph separator
-- becomes a line break. The check below then holds for whatever is stored.
create function nudge_private.profile_fact_clean_body() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.body = regexp_replace(
    regexp_replace(new.body, '[\u2028\u2029]', E'\n', 'g'),
    '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]', '', 'g');
  return new;
end;
$$;
revoke all on function nudge_private.profile_fact_clean_body() from public;

-- Named to run before profile_fact_unconfirm_on_change (triggers run in name order), so a
-- fact whose text only lost such characters is not seen as changed.
create trigger profile_fact_clean_body before insert or update of body on nudge.profile_facts
  for each row execute function nudge_private.profile_fact_clean_body();

alter table nudge.profile_facts
  add constraint profile_facts_body_plain_text check (
    nudge_private.has_visible_text(body)
    and body !~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u2028-\u202E\u2060\u2066-\u2069\uFEFF]'
  );

-- ---------------------------------------------------------------------------
-- 4. The row limit is a before-insert trigger, so it also ran for
-- "insert ... on conflict (id) do update" on a row that is already there, and refused it at
-- the limit although no row would be added. Such a row is now let through: the insert then
-- either updates it or fails on its key. (Under row level security a student sees only
-- their own rows here, so this tells nobody whether someone else's id exists.)
-- ---------------------------------------------------------------------------
create or replace function nudge_private.cap_rows_per_student() returns trigger
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_max integer := tg_argv[0]::integer;
  v_count integer;
  v_there boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(
    'nudge.cap:' || tg_table_name || ':' || coalesce(auth.uid(), new.user_id)::text, 0));
  -- A row of this student with this id: someone else's row with it is not "already there".
  execute format('select exists (select 1 from %I.%I t where t.id = $1 and t.user_id = $2)',
      tg_table_schema, tg_table_name)
    into v_there using new.id, new.user_id;
  if v_there then
    return new;
  end if;
  execute format('select count(*) from %I.%I t where t.user_id = $1', tg_table_schema, tg_table_name)
    into v_count using new.user_id;
  if v_count >= v_max then
    raise exception 'Too many rows in %', tg_table_name using errcode = '54000';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. One index on (kind, lower(board)) treated every board as a name. A career page's
-- board is its address, where capitals in the path matter and which may be long: two pages
-- that differ only in capitals could not both be added, and a long address did not fit in
-- the index. Hiring-system boards keep ignoring capitals and are short names; career pages
-- are told apart exactly, through a hash. In an address only the path tells pages apart by
-- capitals, so the scheme and the host of a career page are stored in lower case.
-- These two indexes are partial: an "on conflict" on this table has to name the same
-- "where", and the old index name employer_feeds_kind_board_idx is gone.
-- ---------------------------------------------------------------------------
drop index nudge.employer_feeds_kind_board_idx;
create unique index employer_feeds_board_idx on nudge.employer_feeds (kind, lower(board))
  where kind <> 'career_page';
create unique index employer_feeds_career_page_idx on nudge.employer_feeds (md5(board))
  where kind = 'career_page';
alter table nudge.employer_feeds
  add constraint employer_feeds_board_name_length
    check (kind = 'career_page' or char_length(board) <= 200),
  add constraint employer_feeds_career_page_address
    check (kind <> 'career_page' or board ~ '^https?://[^/?#A-Z[:space:]]+([/?#]|$)');

-- ---------------------------------------------------------------------------
-- 6. What a takedown holds against, and what it does not.
-- ---------------------------------------------------------------------------
comment on column nudge.portfolios.taken_down_at is
  'Set by a lead to take the page down. The student cannot write it, and cannot delete the row while it is set. It goes with the account: a student who deletes their account and registers again starts without it. Nothing is kept about a deleted account to prevent that.';
