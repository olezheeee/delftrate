# Course resources and booklets

One folder per course, named by the course code as the database spells it (`CSE21C`).
The course card shows what is in it under "Resources". A course without a folder, or with
only some of the files, simply shows less.

| File | What it is | Made by |
| --- | --- | --- |
| `resources.json` | The study material of the course, as titles and links | `scripts/import_lightspace.py` (Computer Science); written by hand from the two archives' file lists (Aerospace) |
| `knowledge.json` | Booklet 1, "What to know": topics, lecture time, importance | written per course |
| `exams.json` | Booklet 2, "The exam": what the past papers show. Absent for a course with no past papers and no described assessment | written per course |
| `parts.json` | Only for a course with a pair of booklets per part: the list of parts (see "Booklets per part") | written by hand |

The format of these files is defined and checked in `lib/resources.ts`. A file that does
not pass is not shown, and `content/resources/content.test.ts` (part of `npm test`) fails.

## Where it comes from

The material is collected by [Lightspace](https://lightspace.study), a student-run archive
of the TU Delft Computer Science and Engineering bachelor. It is not an official TU Delft
source, and we say so wherever we show it.

The Aerospace material is collected by two student-run archives of the Aerospace
Engineering bachelor: the AE student Drive (a public
[Google Drive folder](https://drive.google.com/drive/folders/1F-LJHkjcxgfOEMrYkWE33JNS7TMrCp0P))
and the [Treasure cave](https://aerotreasurecave.thinkific.com/). Neither is an official
TU Delft source, and we say so wherever we show them. The same rules below hold: links
only, books by title only (and no solution manuals of textbooks), booklets in our own words.
The Treasure cave keeps its files on Thinkific's file host, so its links start with
`https://import.cdn.thinkific.com/`. These are the cave's own links, as its pages give them.

## Rules (keep these when you add or change a file)

- **Links only.** Nothing from the archive is copied into this repository: no slides, no
  papers, no solutions, no descriptions. `resources.json` holds titles and links that open
  on the archive's own site.
- **Books by title only.** A textbook is listed without a link (the check refuses one).
- **Booklets in our own words.** A booklet names concepts and describes kinds of questions.
  It never repeats a slide, an exam question or a model answer.
- **Only what was counted.** Every share, number of questions, points and minutes comes
  from the material. `basis` says what a booklet rests on and where it had to estimate.
  A course whose sources describe the assessment but hold no past papers (the projects) has
  `available: false`, no numbers and no `recurring` lines.
- **Plain text.** No Markdown, LaTeX or links in a booklet: the page shows the text as it is.
  Formulas use real symbols (`θ`, `∫`, `Σ`, `√`, `≤`, `→`), and a subscript or superscript is
  written with `_` or `^`: `F_x`, `x^2`, `A^-1`, and braces for a longer group, `x_{n+1}`,
  `e^{-x^2}`. The page draws them as a real subscript and superscript. Names of programs
  (`my_list`) are left alone.
- **One mark: what to know by heart.** In a line of a list (what to know, what to be able
  to do, the pitfalls, the exam lists) the bit a student has to memorise stands between
  `[[` and `]]`: `"Taylor coefficients: [[the coefficient of x^n is f^(n)(0)/n!]]"`. The
  page draws a highlighter over it. Mark a formula, the defining words of a definition, a
  named rule with its condition, a fixed list; not a skill or a piece of advice. At most
  three marks in a line, never the whole line, and no more than a quarter of the text of a
  booklet: a highlighter used on everything says nothing. Nowhere else (names, lecture
  names, summaries) may a mark stand. Two brackets together always mean a mark, so brackets
  that only meet get a space between them: `w[v[i] ]` and `[ [1, 2], [3, 4] ]`.
- **A course whose archive holds no past papers** and whose assessment the sources do not
  describe has no `exams.json`, only `knowledge.json`. The page says there is no exam
  booklet because no past papers were summarised. `exams.json` without `knowledge.json` is an
  error.
- Where both booklets exist they carry the same `title`, and the exam booklet weighs the
  topics of the knowledge booklet (or `Other`).

## How the numbers are made

- **Lecture time** of a topic: its share of the lecture slides that carry content
  (lectures are counted where the slides are not available as text).
- **Exam points** of a topic: its share of the points over the papers listed in
  `basis.papers` of `exams.json` (at most the six most recent complete papers).
- **Suggested study time**: the course's hours (28 per EC) divided over the topics by the
  mean of the two shares, in whole hours that add up to the course. Exam points filed
  under "Other" belong to no topic and are left out of the division. Not shown for a
  course without past papers (the projects): there lecture time
  says how the taught sessions are divided, not where the hours go. Worked out by
  `topicStatistics` in `lib/resources.ts`, not stored.

For Aerospace the booklets were converted from summaries made from the archives' files, and
the same numbers are made a little differently:

- **Course material** instead of lecture time: where a course has no lecture slides, the
  share of a topic counts what the booklet's `basis.description` names (tutorial problems,
  reader chapters or pages). `basis.lectures` is then 0, and the page says "course
  material" instead of "lecture time".
- **Exam points** are counted over all the papers listed in `basis.papers`. For Aerospace
  that can be more than six, and the papers are older (mostly 2010 to 2020); `basis.note`
  says so.
- **Two halves**: a course examined in two halves has either one pair of booklets or one
  pair per part. Calculus I and Introduction to Aerospace Engineering-I (AE1110-I: General,
  Aerodynamics, Flight mechanics) have a pair per part (see "Booklets per part"),
  save Calculus 1B, which has a practice page instead. Physics still
  has one pair, with each half's shares scaled by one half, and can move to per-part booklets
  the same way.

## Booklets per part

A course examined in parts may have a pair of booklets for each part instead of one pair
for the whole course. The course page then shows a row of two tiles per part ("Calculus 1A ·
Booklet 1", "Calculus 1A · Booklet 2"), and the booklets live at
`/courses/<CODE>/booklet/<knowledge|exams>/<slug>`.

```
content/resources/WI1421LR/
  resources.json               stays at the top level
  parts.json                   the manifest
  calculus-1a/knowledge.json   required, one per part
  calculus-1a/exams.json       optional, as for a whole course
```

- **The manifest** `parts.json` has exactly two keys: `course` (the folder's code) and
  `parts`, 2 to 8 entries of exactly `slug` and `name`. A `slug` is lower-case words joined
  by hyphens (`calculus-1a`), at most 30 characters, unique; it is also the name of the folder.
  It must be the slug of the part's name (lower case, words joined by hyphens: "Flight mechanics"
  gives `flight-mechanics`), because the part's page uses the same address word.
  A `name` is plain text (no `[[marks]]`), at most 60 characters, unique ignoring case.
- **The manifest names are the course's part names in `data/courses`, in order.**
  `content.test.ts` compares them with the `parts` of the course in `data/courses/<programme>.json`.
- **Each file** uses exactly the format of `knowledge.json` and `exams.json` above, with
  `course` the folder's code and `ects` that part's share of the course.
- **The title rule.** The two booklets of one part carry the same `title`, and that title
  contains the part's `name` (case-sensitive), for example "Calculus 1A".
  `crossCheckPart` checks it, together with the checks of a whole course.
- **No top-level pair.** A course with `parts.json` has no `knowledge.json` or `exams.json`
  beside it. A part whose knowledge booklet is missing or not valid is left out of the page,
  unless it has a practice page and no folder: then only its practice tile is shown.
- The folder holds `resources.json`, `parts.json` and the folders `parts.json` lists, and
  nothing else; a part's folder holds `knowledge.json` and `exams.json` only.

## Practice pages

A course or a part may also have a practice page: a static page in `public/practice/<CODE>/<slug>/`, listed in
`lib/practice.ts`, which puts a "Practice" tile under the booklets. Calculus 1B, Aerospace Materials (AE1108-I),
Introduction to Aerospace Engineering II (AE1110-II) and Dynamics (AE1130-II) have one, and no booklets of
their own: they were taken out because the practice page covers them with newer material.

Calculus 1B is one file with everything in it. The other pages share one engine, `public/practice/engine/`
(`practice.js`, `practice.css`), and are data:

| File in the page's folder | What it is |
| --- | --- |
| `index.html` | the empty page that loads the engine |
| `course.json` | parts, topics with their notes and videos, question types and how often they come up, the exam format |
| `figs.js` | the small moving figures on the start page |
| `q/<topic>.json` | the questions of a topic: level (`e`, `m`, `h`), type, text, answer fields, solution, hint, trap |
| `q/exam.json` | the predicted exams |

The rules above hold there too: questions are written for the page, in the style of the exam, and
no past paper, exam question or model answer is copied. Shared fonts and KaTeX are in
`public/practice/vendor/`. Pictures there can be opened without signing in (see `proxy.ts`).
The Videos tab loads its pictures from
YouTube, and the player only after a click.
The lecture slides and the real exam papers are in the page's `s/` folder and shown on the live site: everything
the pages show was approved for it (Oleg, 31 Dec 2026). `s/past.json` holds the past exam questions per topic and the
real papers, `s/<topic>.json` the slides of a topic, and the folders next to them their pictures. The questions of
`q/` stay written for the page: a real question belongs in `s/past.json`, never in `q/`.
The recorded lectures of AE1110-II are not in the repository, because the files are too large for it (14 GB). On a
developer's own computer `s/rec.json` says which part of which recording belongs to a topic, and `s/rec/space` and
`s/rec/structure` are links to the folders with the files; git ignores both. The live site shows the YouTube
videos of `course.json` instead.
The "Cooked attention span" button shows gameplay videos next to the questions. They are short, small copies in
`public/practice/vendor/cooked/`, listed in `CKS` in the page or the engine.
The predicted exams appear after "Scan the professor", a playful animation with the lecturer's photo.
He agreed to it (Oleg, Dec 2026). The photo is loaded from TU Delft's own site, never copied into the
repository; when it doesn't load, a drawing of nobody in particular takes its place. The lecturers of
the other pages agreed too (Oleg, Dec 2026): their pictures are `prof1.webp` and `prof2.webp` in the page's folder. The scan runs once per account and page: `app/practice/scan/route.ts` remembers it. On your own computer, `?scan` in the address shows it again.

## Refreshing

```
python3 scripts/import_lightspace.py            # every course
python3 scripts/import_lightspace.py CSE21C     # one course
npx vitest run content                          # check everything
npx vitest run content -t CSE21C                # check one course
```

The import script covers only the Computer Science courses. The Aerospace `resources.json`
files are written by hand.

The import only rewrites `resources.json`. It reads the public course pages, keeps to the
site's `robots.txt` and waits between requests. Courses the archive files under another
programme, the electives, and courses it holds nothing for are not imported.
