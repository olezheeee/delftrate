-- DelftRate data: clearer names for the parts of two courses.
--
-- Calculus I (WI1421LR) has "Calculus 1A" and "Calculus 1B" instead of Part A and Part B,
-- and Engineering Drawing (AE1111-II) has "Engineering drawing common conventions" and
-- "Engineering drawing 3D". This is a migration and not only a change of data/courses/AE.json
-- because the course import matches a part by its name and stops on a part that is missing
-- from the files (lib/courseImport/sql.ts), so a renamed file alone would not rename the
-- existing rows. Renaming in place keeps the ids, so the ratings of the parts stay.
-- data/courses/AE.json carries the new names, so the next import finds the same parts.
--
-- A database where a part has another name (a fresh or test database) is not changed: the
-- statement matches the old names only.
update public.course_parts cp set name = v.new_name
from public.courses c,
     (values
       ('WI1421LR', 'Part A', 'Calculus 1A'),
       ('WI1421LR', 'Part B', 'Calculus 1B'),
       ('AE1111-II', 'Common conventions', 'Engineering drawing common conventions'),
       ('AE1111-II', '3D', 'Engineering drawing 3D')
     ) as v(code, old_name, new_name)
where c.id = cp.course_id and c.code = v.code and cp.name = v.old_name;
