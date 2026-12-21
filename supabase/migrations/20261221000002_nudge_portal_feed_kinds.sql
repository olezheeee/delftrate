-- Nudge: three more hiring systems for nudge.employer_feeds: SuccessFactors, Oracle Recruiting
-- and Eightfold.
--
-- Large engineering employers publish their jobs on these (ZF, Alstom and Schaeffler on
-- SuccessFactors; Technip Energies and Arcadis on Oracle Recruiting; Infineon on Eightfold), and
-- the worker gets a reader for each in apogee#114. Until the kinds are allowed here the worker
-- skips those employers. Nothing else changes: the same indexes and the same access (the worker
-- only; students get nothing on this table).
--
-- The list is stated whole, 'workday' included (20261216000002), so this migration gives the
-- same check whether or not that one ran before it.

alter table nudge.employer_feeds drop constraint employer_feeds_kind_check;
alter table nudge.employer_feeds add constraint employer_feeds_kind_check
  check (kind in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'career_page',
                  'recruitee', 'personio', 'teamtailor', 'workable', 'workday',
                  'successfactors', 'oracle', 'eightfold'));
