-- Nudge: a CV written per job (build plan 6.2, "prepares documents").
--
-- One more rule of the student's: with tailored_cv on, automatic applying writes a CV for
-- each job from the student's confirmed profile facts, checks every line against them, and
-- sends that file instead of the CV the student uploaded. Off unless the student switches it
-- on, so what students agreed to before ("nothing is written for you") stays true for them.
-- The files themselves need nothing new: they are nudge.documents rows of kind 'generated'
-- with the application they belong to.

alter table nudge.rules add column tailored_cv boolean not null default false;

-- nudge.rules has grants per column (20261209000002), so a new column needs its own.
grant insert (tailored_cv), update (tailored_cv) on nudge.rules to authenticated;
