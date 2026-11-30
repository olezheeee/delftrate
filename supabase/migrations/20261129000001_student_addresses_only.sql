-- DelftRate schema, part 15: only TU Delft student addresses can have an account.
--
-- The forms refuse other addresses (lib/auth/validation.ts), but the forms are not the
-- door: anyone can call Supabase Auth directly with the public key. So the database
-- refuses them too. Every way an account gets an email address ends in a write to
-- auth.users, so a trigger there covers all of them.
--
-- The address must be one name, then exactly "@student.tudelft.nl". The dots are escaped
-- and the pattern is anchored at both ends, so "a@x.student.tudelft.nl",
-- "a@student.tudelft.nl.evil.com" and "a@studenttudelft.nl" are all refused. The check
-- ignores capitals.
--
-- The name may not contain a "+": one student, one account. "name+1@student.tudelft.nl"
-- would be delivered to the same mailbox as "name@student.tudelft.nl", so a plus tag would
-- let one student make any number of accounts.
--
-- An account without an address is allowed: the test helpers make them, and phone and
-- anonymous sign-ins are switched off in this project, so the API cannot make one.
--
-- A change of address is checked twice: when it is asked for (email_change) and when it
-- is confirmed (email). An update is only checked when the address changes. Accounts that already exist on the
-- development project under other addresses keep working until their address is changed.
create function private.student_addresses_only() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pattern constant text := '^[^@+]+@student\.tudelft\.nl$';
begin
  if new.email is not null
    and (tg_op = 'INSERT' or new.email is distinct from old.email)
    and lower(new.email) !~ pattern
  then
    raise exception 'Only TU Delft student addresses (ending in @student.tudelft.nl) can have an account.'
      using errcode = '23514';
  end if;
  -- A requested change of address waits in email_change until the new address confirms it.
  -- Refusing it here means no confirmation email is ever sent to another address.
  if coalesce(new.email_change, '') <> ''
    and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
    and lower(new.email_change) !~ pattern
  then
    raise exception 'Only TU Delft student addresses (ending in @student.tudelft.nl) can have an account.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- "before", so that a refused address never reaches the table.
create trigger student_addresses_only
  before insert or update of email, email_change on auth.users
  for each row
  execute function private.student_addresses_only();
