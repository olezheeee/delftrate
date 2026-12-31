-- Nudge: what a student is studying (apogee#124).
--
-- DelftRate knows bachelor years 1 to 3 only, so Nudge could not tell a master or PhD student
-- apart. Optional columns on nudge.profiles: the degree level, the year within that
-- degree, the name of the programme,
-- and the academic year the student last said so in (2026 for 2026-27): after it the site asks
-- again, because degrees and years move on. Null means "not given"; it is never guessed.
--
-- Apply this before the Nudge site that reads them is deployed. Existing rows get nulls, and
-- the access rules do not change: the table's grants and row level security
-- (20261202000001) already cover new columns.
alter table nudge.profiles
  add column degree_level text
    constraint profiles_degree_level_check check (degree_level in ('bachelor', 'master', 'phd')),
  add column study_year smallint
    constraint profiles_study_year_check check (study_year between 1 and 8),
  add column studies_as_of smallint
    constraint profiles_studies_as_of_check check (studies_as_of between 2020 and 2100),
  add column programme text
    constraint profiles_programme_check
      -- One line of plain text with nothing around it, by the rules of the profile's lists
      -- (text_list_ok refuses control and invisible characters; it also refuses null).
      check (programme is null
        or (programme !~ '^\s|\s$' and nudge_private.text_list_ok(array[programme], 120)));
