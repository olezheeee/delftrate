-- Private file storage for Nudge.
--
-- Each student gets a private folder in ONE Storage bucket, `student-files`, for CVs,
-- LinkedIn exports and generated documents. Object names look like
-- `<user id>/<kind>/<uuid>-<file name>`, so the first folder is always the owner's user id
-- (nudge.documents.storage_path follows the same rule). The bucket is private, holds files
-- up to 10 MB, and accepts only PDF, ZIP, plain text, CSV and Word types.
--
-- Access is decided by policies on storage.objects: a signed-in student can read, add,
-- change and delete objects only in their own folder. Signed-out visitors get no policy,
-- so they can do nothing. Hosted Supabase owns storage.objects and already has row level
-- security enabled on it, so this migration only adds the bucket and the policies.
--
-- Removing a row from storage.objects in SQL does NOT remove the stored file. Deleting a
-- student's files must go through the Storage API (a follow-up task).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-files', 'student-files', false, 10485760,
  array[
    'application/pdf',
    'application/zip',
    'application/x-zip-compressed',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'
  ]
)
on conflict (id) do nothing;

create policy "nudge: students read their own files" on storage.objects
  for select to authenticated
  using (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "nudge: students add files to their own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Both clauses, so a file cannot be moved into another student's folder.
create policy "nudge: students change their own files" on storage.objects
  for update to authenticated
  using (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "nudge: students delete their own files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
