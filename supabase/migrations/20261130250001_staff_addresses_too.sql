-- DelftRate schema: TU Delft staff addresses can have an account too.
--
-- Until now only "@student.tudelft.nl" addresses could have an account. Staff addresses,
-- ending in "@tudelft.nl", are allowed as well. The rule is the same for both: one name,
-- then exactly "@student.tudelft.nl" or exactly "@tudelft.nl", and no "+" or whitespace in the name.
--
-- The pattern is still anchored at both ends and the dots are escaped, so
-- "a@ewi.tudelft.nl" (another subdomain), "a@tudelft.nl.evil.com", "a@nottudelft.nl" and
-- "a@student.tudelft.nl.x" are all refused, and so are plus tags ("a+1@tudelft.nl" would
-- reach the same mailbox as "a@tudelft.nl"). The check still ignores capitals.
--
-- Accounts that already exist are untouched. An update is only checked when the address
-- changes, so nothing is rewritten or removed here.
--
-- The function and the trigger keep the name student_addresses_only, because the earlier
-- migration (20261130230000_student_addresses_only.sql) is already applied. This migration
-- only replaces the function body; the trigger stays as it is and calls the new version.
-- Keep the pattern in step with lib/auth/validation.ts.
create or replace function private.student_addresses_only() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pattern constant text := '^[^@+[:space:]]+@(student\.)?tudelft\.nl$';
begin
  if new.email is not null
    and (tg_op = 'INSERT' or new.email is distinct from old.email)
    and lower(new.email) !~ pattern
  then
    raise exception 'Only TU Delft addresses (ending in @student.tudelft.nl or @tudelft.nl) can have an account.'
      using errcode = '23514';
  end if;
  -- A requested change of address waits in email_change until the new address confirms it.
  -- Refusing it here means no confirmation email is ever sent to another address.
  if coalesce(new.email_change, '') <> ''
    and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
    and lower(new.email_change) !~ pattern
  then
    raise exception 'Only TU Delft addresses (ending in @student.tudelft.nl or @tudelft.nl) can have an account.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
