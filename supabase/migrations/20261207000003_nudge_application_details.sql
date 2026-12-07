-- Nudge: what the manual application tracker records (Nudge build-plan step 2.5).
-- Runs after 20261207000002. Only adds columns and checks to nudge.applications and
-- nudge.application_events; the access rules of 20261202000001 (a student reads and changes
-- only their own rows) cover them as they are.
--
--   country  where the role is, for the country map on Overview and the Apply Guide. An
--            application typed in by hand has no job row to take the country from.
--   url      the listing or portal page, for an application without a job row.
--   notes    the student's own notes.
--
-- The checks on columns that were already there are tested against the rows that exist, so
-- this migration fails on a database where a row breaks one (a title over 300 characters,
-- an event with an empty kind). Count such rows before pushing; the development project had
-- none on 7 December 2026.

alter table nudge.applications
  add column country text
    check (country ~ '^[A-Z]{2}$'),
  add column url text
    check (char_length(url) <= 2000 and url ~* '^https?://'),
  add column notes text
    check (char_length(notes) <= 5000);

-- The free-text fields that were already there get bounds too. They hold for every writer,
-- so the title's is the longest a job's title may be (300, in the job pipeline migration): an
-- application made from a job row can always copy its title. The Nudge site keeps
-- hand-entered titles to 200 itself.
alter table nudge.applications
  add constraint applications_title_length check (char_length(title) <= 300),
  add constraint applications_company_name_length check (char_length(company_name) <= 200),
  add constraint applications_channel_length check (char_length(channel) <= 50);

-- Status changes, interview rounds and notes are lines in nudge.application_events; bound
-- what a student can write there too. The site's longest line is a note of 2000 characters;
-- written as JSON a character takes at most six (a control character), hence the room.
alter table nudge.application_events
  add constraint application_events_kind_length check (char_length(kind) between 1 and 50),
  add constraint application_events_details_size check (char_length(details::text) <= 15000);
