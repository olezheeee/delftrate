-- Nudge: version 2 of the text a student accepts before automatic applying (apogee#113).
-- Runs after 20261209000002, which made the function. It does not depend on the migrations
-- of 16 December (assistant conversations, Workday feed kind).
--
-- The text names the hiring systems Nudge sends applications on. Version 2 adds SmartRecruiters,
-- Personio, Recruitee, Teamtailor and Workable, so everyone who had it on accepts it again.
--
-- Apply this before the Nudge site that asks for version 2 is deployed: a version the database
-- does not know is refused. Version 1 is still taken, so the site of before keeps working.
-- Agreements on record stay as they are.
create or replace function nudge_private.auto_apply_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 2 $$;
-- "create or replace" keeps the function's access rules; said again so this file stands alone.
revoke execute on function nudge_private.auto_apply_text_version() from public, anon, authenticated;
