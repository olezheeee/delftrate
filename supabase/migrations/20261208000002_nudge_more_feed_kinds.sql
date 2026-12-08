-- Nudge: four more hiring systems for nudge.employer_feeds.
--
-- The worker (apogee pull request #12) now also reads the public job feeds of Recruitee,
-- Personio, Teamtailor and Workable. Until a feed's kind is allowed here the worker skips
-- those employers. Nothing else changes: the same indexes and the same access (the worker
-- only; students get nothing on this table).

alter table nudge.employer_feeds drop constraint employer_feeds_kind_check;
alter table nudge.employer_feeds add constraint employer_feeds_kind_check
  check (kind in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'career_page',
                  'recruitee', 'personio', 'teamtailor', 'workable'));
