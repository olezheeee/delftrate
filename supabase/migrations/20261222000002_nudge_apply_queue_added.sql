-- Nudge: a student adds a job to the apply queue themselves (apogee#126).
-- Runs after 20261222000001. It needs nudge.apply_queue as 20261209000002 made it, and
-- nudge_private.text_list_ok (20261207000002).
--
-- Until now only Nudge put jobs in the queue. Six optional columns record what the student
-- did: when they added the job (null when Nudge picked it), which of its unclear requirements
-- they confirmed for it, when they moved it to the front of the queue, and when they took it
-- out while it may already have been sent (such a job is never added again, also after its
-- tracker entry is deleted). kept_out_at is when they took it out of the queue (Nudge does not
-- put it back on its own) and hidden_at when they said they are not interested. The text a student
-- accepts before automatic applying changes with this, so its version goes to 4 and everyone
-- who had it on accepts it again.
--
-- Existing rows get nulls (only jobs a student took out are marked as such), and the access rules do not change: the table's grants and row
-- level security (20261209000002) already cover new columns. Apply this before the Nudge site
-- that uses it is deployed: a column or a version the database does not know is refused.
-- Versions 1 to 3 are still taken, so the site of before keeps working. Agreements on record
-- stay as they are.
alter table nudge.apply_queue
  add column added_at timestamptz,
  add column confirmed text[]
    constraint apply_queue_confirmed_check
      -- At most 30 keys of 1 to 80 characters (text_list_ok also refuses blank, null and
      -- invisible-character entries, and a list of lists).
      check (confirmed is null
        or (cardinality(confirmed) <= 30 and nudge_private.text_list_ok(confirmed, 80))),
  add column moved_up_at timestamptz,
  add column maybe_sent_at timestamptz,
  add column kept_out_at timestamptz,
  add column hidden_at timestamptz;

-- What students took out before these columns: kept out, and never added again when its turn
-- had come, because it may have been sent.
update nudge.apply_queue
set kept_out_at = updated_at,
    maybe_sent_at = case when attempts > 0 then updated_at end
where state = 'skipped' and reason = 'removed';

create or replace function nudge_private.auto_apply_text_version() returns integer
language sql immutable
set search_path = ''
as $$ select 4 $$;
-- "create or replace" keeps the function's access rules; said again so this file stands alone.
revoke execute on function nudge_private.auto_apply_text_version() from public, anon, authenticated;
