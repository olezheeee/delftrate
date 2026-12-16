-- Nudge: a tenth hiring system for nudge.employer_feeds, Workday.
--
-- Big engineering employers such as Airbus publish their jobs on Workday (apogee#107), and the
-- worker now has a Workday source. Until the kind is allowed here the worker skips those
-- employers. Nothing else changes: the same indexes and the same access (the worker only;
-- students get nothing on this table).

alter table nudge.employer_feeds drop constraint employer_feeds_kind_check;
alter table nudge.employer_feeds add constraint employer_feeds_kind_check
  check (kind in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'career_page',
                  'recruitee', 'personio', 'teamtailor', 'workable', 'workday'));
