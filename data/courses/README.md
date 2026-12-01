# Course data

One JSON file per programme: `AE.json` (Sahil) and `CSE.json` (Oleg). Only edit
your own file, so our changes never collide.

## Where the data comes from

The lists are compiled **by hand**, from the public study guide
(https://studiegids.tudelft.nl) or from an export the programme gives us. Do not
scrape the site or use a script or bot to collect it. TU Delft's site
disclaimer says its texts "may not be copied or changed or used in any other
way, without written permission in advance", and nothing there explicitly
allows automated collection.

## File format

```json
{
  "programme": "AE",
  "academicYear": "2026-2027",
  "courses": [
    {
      "code": "AE1101",
      "name": "Introduction to Aerospace Engineering I",
      "year": 1,
      "quarters": [1, 2],
      "professors": ["Dr. Jane Doe", "Prof. John Smith"]
    },
    {
      "code": "CSE21B",
      "name": "Algorithm Design",
      "year": 2,
      "quarters": [1],
      "firstCohort": 2026,
      "previously": { "code": "CSE2310", "year": 2, "quarters": [2] },
      "professors": ["Dr. Jane Doe"]
    }
  ]
}
```

(That course is only an example.) The rules:

- `programme`: `AE` or `CSE`, and it must match the file name.
- `academicYear`: like `2026-2027`; the second year is the first plus one. Both
  files must say the same year.
- `code`: uppercase letters, digits and hyphens only. `ae1101` is an error.
  Each code may appear once across all files.
- `name`: not empty. Extra spaces are cleaned up for you.
- `year`: 1, 2 or 3 (bachelor year).
- `quarters`: at least one of 1, 2, 3, 4, no repeats; the quarters the home-page calendar shows the course in. Only an elective (see `elective`) may have an empty list, `[]`, when its quarters are not known yet.
- `professors`: at least one name, no repeats within a course. Only an elective may have an empty list, `[]`, when its lecturers are not known yet; such a course is shown but cannot be rated until a professor is listed.
- `firstCohort` (optional): a whole year between 2000 and 2100. Write it only for a course that
  students who started in an earlier year never took, for example `2026` for a course new in the
  2026-2027 curriculum. Only students who started in that year or later can rate it. Leave it out
  for every other course.
- `previously` (optional, only together with `firstCohort`): the old course a new course
  replaced, for example `{ "code": "CSE2310", "year": 2, "quarters": [2] }`. `code` is written
  like any course code, `year` is 1, 2 or 3, and `quarters` is a list like the one above, not
  empty. Students who started earlier took that old course, so they may rate the new one, and
  the site judges when they took it by the old year and quarters. A course with `firstCohort`
  but without `previously` cannot be rated by students who started earlier. `previously` may
  also have `name`, the old course's name, only when it differs from the course's own name
  (leave it out otherwise), and `elective: true` when the old course was an elective. The
  database ignores both; the old calendar uses them. Each `previously.code` may appear only once
  across all files, also next to the codes in `oldCourses`, and may not be the code of another
  course (it may be the course's own, when only its year or quarters changed). No other keys
  inside `previously`.
- `elective` (optional): `true` for an elective. Leave it out for other courses (`false` means
  the same as leaving it out). An elective may have `"quarters": []`.
- `taughtInParallel` (optional): `true` when several lecturers teach the same material at the
  same time (the Calculus courses). The rating then asks which lecturer was the best the student
  went to, and the course page shows those votes. Leave it out for other courses (`false` means
  the same as leaving it out). Refused with fewer than 2 professors, and refused on a course
  whose parts have pages of their own (at least 2 parts, all in one quarter, or a course listed in
  `PAGES_ACROSS_QUARTERS` in `lib/part-pages.ts`, such as Calculus I) unless every part lists every
  professor of the course, because the vote is for the whole course and is shown on every part's
  page. Parts rated together on the course page need not list every professor.
- `parts` (optional): the separate exams of a course, see below.
- No other keys. A typo such as `profesors` is reported as an error.

## Courses with separate exams (parts)

Some courses are graded from separate exams. Give each exam a part, and
students can rate each one on its own. The home-page calendar shows each part
in the quarter of its exam, so `quarter` should be the exam's quarter. Add
`parts` to the course:

```json
"parts": [
  { "name": "General", "quarter": 1, "professors": ["J M Hoekstra"] },
  { "name": "Aerodynamics", "quarter": 1, "professors": ["F Scarano"] }
]
```

- `parts` is optional. Leave it out for a normal course. When present it needs
  at least 2 parts (one part would just be the course itself).
- `name`: not empty, and different from the other parts of the course
  ("General" and "general" count as the same).
- `quarter`: one of the course's own `quarters`.
- `professors`: at least one name, no repeats within the part, and every name
  must also be in the course's own `professors` list.
- The same lecturer may appear in several parts.
- When every part of a course is in the same quarter, or the course code is in
  `PAGES_ACROSS_QUARTERS` in `lib/part-pages.ts` (Calculus I), each part is a subject of its own: it
  gets its own page at `/courses/<code>/part/<slug>` (the slug is the name in lower case with hyphens,
  such as `flight-mechanics`), rated on its own. Renaming such a part changes its address. Other
  parts in different quarters share the course page. Lecturer ratings are always per course: a lecturer
  who teaches several parts is rated once, from any of those parts' pages.
- When it is not known which lecturers teach which part, list every lecturer of the course on each
  part. The site then names no lecturer for that part, and the part's score uses the best-rated of
  them, the same as the course's.
- No other keys in a part.
- An elective may have parts too; since every part's `quarter` must be one of the
  course's `quarters`, an elective whose quarters are not known yet (`[]`) cannot.
- A course with parts follows the same rating rules as any other course, except that each part
  opens on its own: a part can be rated from the day after its own quarter's exam week. Students
  judged by `previously` (an older cohort) wait for the whole course to finish. `firstCohort` and
  the course's own `year` still decide who may rate it.
- Renaming an existing part needs a database rename first: the import matches parts by name, so
  a new name in the file would look like a missing part and a new one. A part with booklets also
  gets its new name in `content/resources/<code>/parts.json`, and its folder and slug follow the
  name (see content/resources/README.md), so the booklets' addresses change: add a redirect from
  the old addresses in `next.config.ts`, as for the Calculus I parts.

## Old courses (oldCourses)

The home-page calendar can show a programme's old curriculum next to the new one, for students
who started before the new one. It is built from `previously` (the old course of every new
course) and from `oldCourses`: courses of the old curriculum that have no course of their own in
the file. Add them at the top level of the file, next to `courses`:

```json
"oldCourses": [
  { "code": "CSE2115", "name": "Software Engineering Methods", "year": 2, "quarters": [1], "now": "CSE13B" },
  { "code": "CSE1500", "name": "Web- & Database Technology", "year": 1, "quarters": [2] }
]
```

- `oldCourses` is optional. It is not imported into the database. A file that has old courses
  needs at least one course with `firstCohort`: students who started before the smallest
  `firstCohort` of the courses with `previously` (of all courses, when none has `previously`)
  see the old calendar first.
- `code`, `name`, `year` and `quarters` follow the same rules as for a course. Only an elective
  may have `"quarters": []`.
- `elective` (optional): `true` when the old course was an elective, as for a course.
- `now` (optional): the code of a course in the same file that has `firstCohort`. The old course
  is then shown as a normal tile that links to that course and shows its ratings. Without `now`
  the course is gone: it is shown striped, cannot be opened and cannot be rated.
- An old code may appear only once across all `oldCourses` and all `previously.code` values in all
  files, and it may not be the code of a course. Courses that did not change are not listed: a
  course without `firstCohort` is on the old calendar at its own year and quarters, and a course
  with `firstCohort` and `previously` is on it at the old year and quarters, under the old code
  (and `previously.name`), rated through the new course. A course with `firstCohort` but without
  `previously` is new and not on it.
- The old calendar reads the files when the site is built; the ratings come from the database. A
  tile whose course is not in the database yet (the import has not run) is left out.
- No other keys.

## Writing professors

Write the full name as the study guide shows it, and write the same person the
same way in every course (same title, same initials, same spelling). The
loader matches professors on the exact name, so "Dr. Jane Doe" and "J. Doe"
become two different people. Two spellings that differ only in capitals
("Dr. Jane Doe" and "Dr. Jane doe") are reported as an error.

## Checking your file

Run `npm test`. One test reads the real files in this folder and fails with a
message naming the file and course (for example
`AE.json, course #3 (AE1101): year must be 1, 2 or 3`). Fix every message and
run it again.
