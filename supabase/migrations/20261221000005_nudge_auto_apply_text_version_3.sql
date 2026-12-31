-- Nudge: version 3 of the text a student accepts before automatic applying (apogee#123).
-- Runs after 20261221000001, which raised it to 2.
--
-- The text says which jobs Nudge applies to. Until now a student who chose no country on the
-- map got none; version 3 says that no choice means every country (and names the ones that
-- have to be chosen first), so everyone who had it on accepts it again.
--
-- Apply this before the Nudge site that asks for version 3 is deployed: a version the database
-- does not know is refused. Versions 1 and 2 are still taken, so the site of before keeps
-- working. Agreements on record stay as they are.
create or replace function nudge_private.auto_apply_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 3 $$;
-- "create or replace" keeps the function's access rules; said again so this file stands alone.
revoke execute on function nudge_private.auto_apply_text_version() from public, anon, authenticated;
