-- Nudge: the AI Assistant keeps its conversations (apogee#105). Until now an answer was shown
-- and forgotten; the student could not come back to a conversation or continue it. The app side
-- is apogee lib/assistant/.
--
-- Two tables, both the student's own:
--   nudge.assistant_conversations  one row per conversation: a title and when it last changed
--   nudge.assistant_messages       the turns of a conversation, student and assistant
--
-- Design notes:
--   * Access is closed first. Students read, add and delete their own rows. A conversation can
--     be renamed and touched (title, updated_at) and nothing else; a message is never edited,
--     so there is no update right on messages at all.
--   * A message carries the user_id of its conversation: the foreign key is on
--     (conversation_id, user_id), as elsewhere in the schema, because a plain link to a
--     conversation id would let a student put a message into another student's conversation
--     (foreign key checks bypass row level security).
--   * Sizes are counted in characters, like the app's own limits. The row limits keep a student
--     from filling the database: 200 conversations per student, 100 messages per conversation
--     (error 54000, as the other row limits).
--   * Each student message carries the page's id for it (client_id) and each answer the message it
--     answers (reply_to), both unique: a message sent again after Stop or a lost answer is saved
--     once and answered once.
--   * links are the references the assistant shows under an answer (a job, a company, a page of
--     the site). The app checks their shape; the database holds that it is a list of objects,
--     and its size.

-- ---------------------------------------------------------------------------
-- Conversations.
-- ---------------------------------------------------------------------------
create table nudge.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The target of the messages' foreign key below.
  constraint assistant_conversations_id_user_id_key unique (id, user_id)
);
create index assistant_conversations_user_updated_idx
  on nudge.assistant_conversations (user_id, updated_at desc);

create trigger cap_rows_per_student before insert on nudge.assistant_conversations
  for each row execute function nudge_private.cap_rows_per_student('200');

-- ---------------------------------------------------------------------------
-- Messages. At most 100 per conversation. Like nudge_private.cap_rows_per_student, one insert
-- at a time per conversation (so two parallel inserts cannot both pass), and a row that is
-- already there is let through (an "insert ... on conflict" that adds no row).
-- ---------------------------------------------------------------------------
create function nudge_private.cap_messages_per_conversation() returns trigger
language plpgsql security invoker
set search_path = ''
as $$
declare
  v_max integer := tg_argv[0]::integer;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(
    'nudge.cap:' || tg_table_name || ':' || new.conversation_id::text, 0));
  if exists (select 1 from nudge.assistant_messages m where m.id = new.id and m.user_id = new.user_id) then
    return new;
  end if;
  select count(*) into v_count from nudge.assistant_messages m where m.conversation_id = new.conversation_id;
  if v_count >= v_max then
    raise exception 'Too many rows in %', tg_table_name using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function nudge_private.cap_messages_per_conversation() from public;

create table nudge.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('student', 'assistant')),
  text text not null check (char_length(text) between 1 and 8000),
  links jsonb not null default '[]'::jsonb
    constraint assistant_messages_links_list check (
      case when jsonb_typeof(links) = 'array' then jsonb_array_length(links) <= 10 else false end
      and not jsonb_path_exists(links, '$[*] ? (@.type() != "object")')
      and char_length(links::text) <= 4000
    ),
  -- client_id: the page's own id for a student message, kept when it sends the message again
  -- (Stop, Try again), so a message is saved once. reply_to: for an answer, the student message it
  -- answers; one answer per message, so two requests for the same message cannot both save one.
  client_id uuid,
  reply_to uuid,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references nudge.assistant_conversations (id, user_id)
    on delete cascade,
  constraint assistant_messages_id_conversation_key unique (id, conversation_id),
  constraint assistant_messages_client_id_key unique (conversation_id, client_id),
  constraint assistant_messages_reply_to_key unique (reply_to),
  -- An answer belongs to a message of the same conversation.
  constraint assistant_messages_reply_to_fkey foreign key (reply_to, conversation_id)
    references nudge.assistant_messages (id, conversation_id) on delete cascade,
  constraint assistant_messages_role_fields check (
    case when role = 'student' then reply_to is null else client_id is null and reply_to is not null end
  )
);
create index assistant_messages_conversation_created_idx
  on nudge.assistant_messages (conversation_id, created_at);

create trigger cap_messages_per_conversation before insert on nudge.assistant_messages
  for each row execute function nudge_private.cap_messages_per_conversation('100');

-- ---------------------------------------------------------------------------
-- Access: closed first, then what students need.
-- ---------------------------------------------------------------------------
alter table nudge.assistant_conversations enable row level security;
alter table nudge.assistant_messages enable row level security;

revoke all on nudge.assistant_conversations from public, anon, authenticated;
revoke all on nudge.assistant_messages from public, anon, authenticated;
grant all on nudge.assistant_conversations to service_role;
grant all on nudge.assistant_messages to service_role;

grant select, insert, delete on nudge.assistant_conversations to authenticated;
-- Renaming and touching only: not the owner, not the creation time.
grant update (title, updated_at) on nudge.assistant_conversations to authenticated;
grant select, insert, delete on nudge.assistant_messages to authenticated;

create policy "Students read their own conversations" on nudge.assistant_conversations
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students add their own conversations" on nudge.assistant_conversations
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students rename their own conversations" on nudge.assistant_conversations
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Students delete their own conversations" on nudge.assistant_conversations
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "Students read their own messages" on nudge.assistant_messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Students add their own messages" on nudge.assistant_messages
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Students delete their own messages" on nudge.assistant_messages
  for delete to authenticated using (user_id = (select auth.uid()));

comment on table nudge.assistant_conversations is 'Conversations of a student with the AI Assistant: a title and when it last changed (apogee lib/assistant/).';
comment on table nudge.assistant_messages is 'The turns of an assistant conversation, student and assistant, with the links shown under an answer; never edited (apogee lib/assistant/).';
