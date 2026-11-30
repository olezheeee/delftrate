-- DelftRate schema, part 19: scores show from 5 votes.
--
-- The minimum number of votes per criterion of a block drops from 10 to 5. Every function
-- that hides averages calls min_votes(), so this one change moves all of them: stats,
-- ranks, calendar, vote distribution and parts. The old migration is left as it was.

create or replace function public.min_votes() returns integer
language sql immutable
set search_path = ''
return 5;
