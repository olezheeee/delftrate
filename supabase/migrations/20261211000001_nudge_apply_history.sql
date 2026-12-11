-- Nudge: education and work experience as fields, next to a student's application details
-- (apogee#72). Login portals (ASML's Workday, apogee#69) ask for them field by field. AI reads
-- them from the student's confirmed profile facts; they are stored only when the student has
-- checked and saved them in Settings, "Application details".
--
-- Two lists on the student's own row of nudge.apply_details. The table's access rules (own row
-- only) cover the new columns. The shape of an entry is checked by the app
-- (lib/apply/history.ts); the database holds that each is a list of objects, and its size.
--
--   education:  [{ school, degree, field, startYear, endYear }]
--   experience: [{ company, title, location, startYear, startMonth, endYear, endMonth, current, description }]

-- Sizes are counted in characters, like the app's own limits (8 entries; 15 entries of three
-- 200-character names and a 2000-character description), with room for JSON's escapes, so a
-- text in any script that the Settings form accepts is accepted here.
alter table nudge.apply_details
  add column education jsonb not null default '[]'::jsonb
    constraint apply_details_education_list check (
      case when jsonb_typeof(education) = 'array' then jsonb_array_length(education) <= 8 else false end
      and not jsonb_path_exists(education, '$[*] ? (@.type() != "object")')
      and char_length(education::text) <= 16000
    ),
  add column experience jsonb not null default '[]'::jsonb
    constraint apply_details_experience_list check (
      case when jsonb_typeof(experience) = 'array' then jsonb_array_length(experience) <= 15 else false end
      and not jsonb_path_exists(experience, '$[*] ? (@.type() != "object")')
      and char_length(experience::text) <= 100000
    );

comment on column nudge.apply_details.education is 'Education entries for application forms, saved by the student (apogee lib/apply/history.ts).';
comment on column nudge.apply_details.experience is 'Work experience entries for application forms, saved by the student (apogee lib/apply/history.ts).';
