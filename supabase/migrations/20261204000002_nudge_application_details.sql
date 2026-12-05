-- Nudge: what the manual application tracker records (Nudge build-plan step 2.5).
-- Runs after 20261204000001. Only adds columns to nudge.applications; the access rules of
-- 20261202000001 (a student reads and changes only their own rows) cover them as they are.
--
--   country  where the role is, for the country map on Overview and the Apply Guide. An
--            application typed in by hand has no job row to take the country from.
--   url      the listing or portal page, for an application without a job row.
--   notes    the student's own notes.

alter table nudge.applications
  add column country text
    check (country ~ '^[A-Z]{2}$'),
  add column url text
    check (char_length(url) <= 2000 and url ~* '^https?://'),
  add column notes text
    check (char_length(notes) <= 5000);

-- Free-text fields of a hand-entered application get the same bounds.
alter table nudge.applications
  add constraint applications_title_length check (char_length(title) <= 200),
  add constraint applications_company_name_length check (char_length(company_name) <= 200);

-- Status changes and interview rounds are lines in nudge.application_events; bound what a
-- student can write there too.
alter table nudge.application_events
  add constraint application_events_kind_length check (char_length(kind) between 1 and 50);
