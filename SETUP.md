# Setup from zero (Windows)

This takes you from an empty Windows computer to your first DelftRate briefing. It takes about 20 minutes. Every command goes into **Command Prompt**: press the Windows key, type `cmd`, press Enter.

On a Mac, open **Terminal** instead. Install the tools with [Homebrew](https://brew.sh) (`brew install git gh node python` and `brew install --cask claude-code`), skip steps 1 to 4, and continue from step 5. Where a command says `cd %USERPROFILE%\Documents`, type `cd ~/Documents` instead.

## Before you start

You need three accounts:

- **GitHub.** Create one at [github.com/signup](https://github.com/signup) if you have none.
- **Your username sent to Oleg.** He adds it to the team list and you get an invitation by email. Without this step the project does not know who you are.
- **A paid Claude account** (Pro, Max, Team or Console). The free claude.ai plan does not include Claude Code.

## 1. Install Git

```
winget install --id Git.Git -e
```

Git keeps the history of the code. Claude Code also uses the Git Bash that comes with it.

## 2. Install the GitHub CLI

```
winget install --id GitHub.cli -e
```

This gives you the `gh` command, which our scripts use to read tasks and pull requests.

## 3. Install Python and Node.js

Type this and press Enter:

```
python3
```

If Python is missing, the Microsoft Store opens on the Python page. Press **Get**. Install it this way and not from python.org, because our scripts call `python3` and only the Store version adds that command.

If Python is already installed, you see `>>>` instead. Type `exit()` and press Enter to get back to cmd.

Then install Node.js, which runs the app itself:

```
winget install --id OpenJS.NodeJS.LTS -e
```

## 4. Install Claude Code

```
curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd
```

It shows no progress while it downloads; wait for it to finish. You do not need to run it as Administrator.

## 5. Close cmd and open it again

The new commands only work in a new window. Check all five:

```
git --version
gh --version
python3 --version
node --version
claude --version
```

Each line should print a version number; for `node` it must be 24 or higher. If one says "is not recognized", repeat its install step and open a new window again.

## 6. Sign in to GitHub — this is how you select who you are

```
gh auth login
```

Answer the questions like this:

1. Where do you use GitHub? **GitHub.com**
2. Preferred protocol? **HTTPS**
3. Authenticate Git with your GitHub credentials? **Yes**
4. How would you like to authenticate? **Login with a web browser**

Copy the code it shows, press Enter, paste the code in the browser and approve.

There is no user menu in DelftRate. The project reads the account you signed in with here and looks it up in the team list, so sign in with the same username you sent to Oleg. To check which account is active:

```
gh api user -q .login
```

## 7. Accept the invitation

Open [github.com/olezheeee/delftrate/invitations](https://github.com/olezheeee/delftrate/invitations) and press **Accept invitation**. The same link is in the email from GitHub. If the page says there is no invitation, Oleg has not added your username yet.

## 8. Download the project

```
cd %USERPROFILE%\Documents
gh repo clone olezheeee/delftrate
cd delftrate
npm install
```

The project is now in `Documents\delftrate`. `npm install` downloads the libraries the app needs; it takes a minute. After it, `npm run dev` starts the app at http://localhost:3000.

Git keeps every file of the project with LF line endings (see `.gitattributes`), so there is nothing to configure: a file your editor saves with Windows line endings (CRLF) is stored with LF.

## 9. Start Claude Code

Always start it from inside the project folder:

```
claude
```

The first time, a browser opens: sign in with your Claude account. Then Claude asks whether you trust the folder; answer yes.

## 10. Run your first briefing

Inside Claude Code, type:

```
/start-session
```

The second line must show your name and role, for example `Signed in as Ariv (Coder)`. Below it you see the overall progress, the last changes and your own tasks. Leads also see the whole team.

If it shows `@yourusername (not in .github/team.json yet)`, you are signed in to GitHub with an account that is not on the team list. Send Oleg the username from step 6, or sign in with the right one:

```
gh auth logout
gh auth login
```

## Every day after this

```
cd %USERPROFILE%\Documents\delftrate
claude
```

Then `/start-session`. To open a task of your own, type `/new-task` followed by what you are going to do. How tasks, branches and reviews work is in [CONTRIBUTING.md](CONTRIBUTING.md).

## If something goes wrong

| What you see | What to do |
|---|---|
| `'winget' is not recognized` | Install **App Installer** from the Microsoft Store, then open a new cmd window. |
| `The token '&&' is not a valid statement separator` | You are in PowerShell. Open `cmd` instead. |
| `'claude' is not recognized` after installing | Close every cmd window and open a new one. |
| `>>>` appears and commands give `SyntaxError` | You are inside Python. Type `exit()` and press Enter. |
| `'npm' is not recognized` | Node.js is missing. Repeat the Node.js install in step 3 and open a new cmd window. |
| `python3` opens the Store every time | Python is not installed yet. Press **Get** in the Store. |
| `gh repo clone` says the repository was not found | Accept the invitation in step 7 first. |
| `/start-session` is an unknown command | You started `claude` outside the project folder. Leave with `/exit`, run `cd %USERPROFILE%\Documents\delftrate`, start again. |

## The database

Coders do not need this section to start working: `npm test` builds a throwaway database from the migration files on your own computer, with nothing to install. The steps below are for a lead who applies the schema to a Supabase project.

The whole schema lives in `supabase/migrations`: the tables, the access rules and the averages. A Supabase project gets its schema only from these files. Do not create or change tables in the Supabase dashboard, and do not edit a migration that is already merged. To change the schema, add a new file:

```
npx supabase migration new short_name_of_the_change
```

Write the SQL in the file it creates, add tests to `supabase/database.test.ts`, and open a pull request with the `fable-review` label.

Everything a migration adds starts closed. A new table needs its own `grant` and policies before the site can read it, and a new function needs `grant execute ... to authenticated` before anyone can call it. This also holds for a helper function outside `public` that a policy or a check on a table uses.

`supabase/config.jsonc` only describes a database running on your own computer. It is not our project's settings: sign-in, email and the rest are set in the Supabase dashboard (see "Sign-in and email settings" below). Never run `npx supabase config push`.

We have two Supabase projects, **development** and **production**. Both get the schema from the same files, and a brand-new project reaches the full schema with the four steps below. The project folder is always linked to the **development** project; production is never linked, it is named in the command each time.

1. Sign in to Supabase once per computer. A browser opens.

   ```
   npx supabase login
   ```

2. Point the folder at the development project. The project ref is the first part of the project URL: for `https://abcdefghijklmnopqrst.supabase.co` it is `abcdefghijklmnopqrst`. It asks for the database password of that project.

   ```
   npx supabase link --project-ref abcdefghijklmnopqrst
   ```

3. Apply the migrations. It lists the files it is going to run and asks before running them. Files that were applied earlier are skipped.

   ```
   npm run db:push
   ```

4. Check the result: in the Supabase dashboard, Table Editor shows the tables (`courses`, `professors`, `profiles` and the others), each marked as protected by row level security.

**Development project only: example data.** This loads a few fictional courses, professors and votes, so the pages have something to show before the real course import. Never run it on production.

```
npx supabase db push --remote --include-seed
```

**After a new migration is applied to development,** refresh the TypeScript types and commit the file it rewrites (`lib/supabase/database.types.ts`):

```
npm run db:types
```

**Production** gets the same migrations, without the example data. Do not link the folder to it. Name the production project ref in the command instead, so no later command can reach production by accident:

```
npx supabase db push --remote=<production-ref>
```

See "Production" below for the whole order.

**Making someone an admin.** The admin flag cannot be set from the site. In the Supabase dashboard, open SQL Editor and run this with the person's email address. They must have finished registering, including the programme and year.

```
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'name@student.tudelft.nl')
returning id;
```

It answers with one row. If it answers with no rows, nothing was changed: the email address is wrong, or the person has not finished registering.

## Sign-in and email settings

These are set by a lead in the Supabase dashboard, once per project (development and production). The site expects exactly these values; with different ones registration does not work.

Under **Authentication**:

| Where | Setting | Value |
|---|---|---|
| Sign In / Providers, Email | Confirm email | on |
| Sign In / Providers, Email | Minimum password length | 8 |
| Sign In / Providers, Email | Email OTP length | 6 |
| Sign In / Providers, Email | Email OTP expiration | 3600 seconds |
| Emails, SMTP Settings | Enable custom SMTP | on |
| Emails, SMTP Settings | Host, port, username | `smtp.resend.com`, `465`, `resend` |
| Emails, SMTP Settings | Password | the Resend API key (Oleg has it) |
| Emails, SMTP Settings | Sender email, sender name | `onboarding@resend.dev` for now, `DelftRate` |
| Emails, Templates, Confirm sign up | Subject, body | `Your DelftRate code`, the contents of `supabase/templates/confirmation.html` |
| Emails, Templates, Reset password | Subject, body | `Your DelftRate password reset code`, the contents of `supabase/templates/recovery.html` |
| Rate Limits | Emails sent per hour | 30 (raised for launch) |
| Rate Limits | Sign-ups and sign-ins, token verifications | see below |

Our emails carry a six-digit code that the student types on the site. They contain no link on purpose: the university's mail filter opens links in incoming mail to check them, which would use up a one-time link before the student sees it.

`onboarding@resend.dev` is Resend's test sender. It delivers only to the email address the Resend account was created with, so until our own domain is verified in Resend, only that one address can register. After the domain is verified, change the sender email to an address on it.

Supabase limits sign-ups, sign-ins and code checks per internet address (30 per 5 minutes by default). Our site sends these requests from its own server, so Supabase may count all students together as one address. Before launch, check how the limits behave with several people registering at once and raise them if needed; this is part of the abuse protection in Pack 7.

The length of the code and of the password are also written in `lib/auth/validation.ts`. Change them in both places or not at all.

## Importing the courses

The course lists in `data/courses` (`AE.json` and `CSE.json`) are written into the database by an import. Only a lead runs it. It needs the steps of "The database" first, including the migration that adds quarters to courses (`20261126000002_course_quarters.sql`): on a database without it, the import stops with `column "quarters" of relation "courses" does not exist` and writes nothing. It also needs the migration that adds the first cohort to courses (`20261130230003_curriculum_cohorts.sql`: the `first_cohort`, `previous_code`, `previous_year`, `previous_quarters` and `is_elective` columns): without it the import stops in the same way, with the missing column named. The course pages of the site need that migration too. Apply migrations to a database before the code that uses them is deployed, never after.

What the import does: it adds new courses, updates the name, programme, year and quarters of courses it already knows (matched on the course code), adds professors it does not know yet (matched on the exact name) and links each professor to their courses. It is one statement: everything is written, or nothing is.

What it never does: it never deletes or hides a course, a professor or a link, even when they are missing from the files. Deleting a link would delete the ratings on it. So a professor who stops teaching one course stays linked to it after the next import. Hiding the professor is not the answer: it hides them, and their ratings, on every course. Until there is a way to retire a single link, ask Oleg before removing one by hand. If one name matches two professors in the database, the import stops with an error naming them and changes nothing.

Run it for the development project:

1. Check the files and make the SQL files (it fails, and tells you why, if the files are wrong):

   ```
   npm run db:import:sql
   ```

2. Write it to the development project, then show the totals. It asks for confirmation first.

   ```
   npm run db:import
   ```

For production, make the files and run them with the project ref in the command:

```
npm run db:import:sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_import.sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_totals.sql
```

Keep it as one line: each `&&` runs the next part only when the one before it succeeded. (A failed check also deletes the old SQL files, so nothing stale can be sent.) Each file holds a single statement, because `supabase db query --file` runs a file as one statement.

**Try it locally first.** With a local Supabase running (`npx supabase start`, needs Docker), the same two files run without `--remote` and touch only your own computer: `npx supabase db query --file supabase/.temp/course_import.sql`.

**Development project with example data:** if the development project has the example data from `seed.sql`, a real course whose code is also an example code (such as `AE2001`) takes over that example course, with its fictional professors and votes. Before the first real import, reset the development project without the seed.

**Every new academic year:**

1. Change `academicYear` in both files.
2. Compile the new lists by hand, as described in `data/courses/README.md`.
3. Run `npm test`.
4. Run the import for development, then for production.

**Check the result.** After the import, the totals are printed: courses, professors, course_professors, course_parts and course_part_professors. Run the import a second time: the totals must be the same.

The import stores each course's quarters, which the home-page calendar uses.

Apply the migrations before you import (`npm run db:push`, then `npm run db:types`); without the course_parts migration the import stops with a message and changes nothing.

**Parts.** A course with separate exams can list `parts` in the file. The import adds them, and updates a part's order and quarter, matched on the course and the part name, together with the lecturer of each part. It needs the migration `20261130220001_course_parts.sql`. It never deletes a part or a part's lecturer: if the database has a part of a course, or a lecturer on a part, that the file no longer lists, the import stops with an error naming it and changes nothing. Part names are matched without regard to capitals. Removing a part is an admin's decision. The totals also show course_parts and course_part_professors.

## Production

Production is the live site students use. It is three services and a domain: a Supabase project for the database and sign-in, Vercel for the site, Resend for email. Only leads do this section; development stays as it is.

| What | Where | Note |
|---|---|---|
| Database and sign-in | Supabase project `delftrate-prod` (suggested name) | region eu-central-1 (Frankfurt), same as development |
| Development database | Supabase project `delftrate-dev`, ref `kajuxdduoupzsfusydly` | eu-central-1 (Frankfurt) |
| Site | Vercel project | deploys the `main` branch |
| Email | Resend | sends from `<your-domain>` (email task, pull request #39) |
| Domain | `<your-domain>` | points at Vercel |

The region goes into the privacy statement. `app/privacy/page.tsx` still has a placeholder for it (`PLACEHOLDERS.region`). Once production exists, fill it in as "EU, Frankfurt (Germany)", through a pull request.

### 1. The production Supabase project

1. In the Supabase dashboard, press **New project**, in the same organization as development. Name it `delftrate-prod` and choose the region **Central EU (Frankfurt)** (eu-central-1). Choose a strong database password and keep it in the team's password manager (or with Oleg): every push needs it. Oleg decides between the free plan and Pro; he has the facts in pull request #41.
2. Note the project ref: the first part of the project URL, as in "The database".
3. Do not link the folder to it. `npx supabase link` stores one project in `supabase/.temp` (not in Git), and `npm run db:push`, `npm run db:import` and `npm run db:types` all use that linked project (`--remote` with no value). The folder stays linked to development. Every Supabase CLI command (version 3.4.0) that reads or writes a database takes `--remote=<ref>` to name a project for that one command only, without changing the link. So production commands always carry `--remote=<production-ref>` and never go through the npm scripts.

   To check which project the folder is linked to, look at `supabase/.temp/project-ref`: it must hold the development ref `kajuxdduoupzsfusydly`. If someone linked production by mistake, link development again:

   ```
   npx supabase link --project-ref kajuxdduoupzsfusydly
   ```

4. Apply every migration. First a dry run that only lists the files:

   ```
   npx supabase db push --remote=<production-ref> --dry-run
   ```

   The list must include `20261126000001_forget_password_on_confirmation.sql` and end with the newest file in `supabase/migrations`. Then run it for real. It asks for confirmation and for the production database password.

   ```
   npx supabase db push --remote=<production-ref>
   ```

   Never add `--include-seed`.
5. Check in the Table Editor as in "The database", step 4. Also check that `courses` is empty.

**No example data on production.** The example courses on development (CSE1001, CSE1002, CSE2001, CSE2002 and AE2001, with fictional professors and votes) come from `supabase/seed.sql`. They reach a database only through `--include-seed` on `db push`, or through `supabase db reset`, which loads the seed (it is switched on in `supabase/config.jsonc`). The migrations themselves add no courses, only the programme names. So on production: never `--include-seed`, never `db reset`. If example courses ever show up on production, stop and tell Oleg. Do not delete them by hand: deleting a course deletes its ratings.

6. Import the courses with the production command from "Importing the courses":

   ```
   npm run db:import:sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_import.sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_totals.sql
   ```

   Then check the totals as described there.
7. Set the dashboard settings: see "2. Sign-in and email on production" below.
8. Make the first admin, but only after email works (it needs the domain verified in Resend, #39; before that only the Resend account's own address gets a code). The person registers on the production site with their @student.tudelft.nl address, including programme and year. Then, in the SQL Editor of the production project, run the `update public.profiles set is_admin = true ...` statement from "Making someone an admin" (in "The database"). Check first that the SQL Editor is open on the production project and not on development: the project name is at the top. Further admins are made the same way.

### 2. Sign-in and email on production

Every row of the table in "Sign-in and email settings" applies to production too. Go through it again on the production project. These rows differ or are added:

| Where | Setting | Value |
|---|---|---|
| Emails, SMTP Settings | Sender email | an address on `<your-domain>`, for example `noreply@<your-domain>`, once the domain is verified in Resend (#39). Not `onboarding@resend.dev` |
| URL Configuration | Site URL | `https://<your-domain>` |
| URL Configuration | Redirect URLs | `https://<your-domain>/**` |
| Sign In / Providers | Phone, Anonymous sign-ins and every provider other than Email | off |
| Sign In / Providers | Allow new users to sign up | on |

Our emails carry a code, not a link, so the site URL is in no email today. Set it anyway, so Supabase never builds a link to localhost.

Rate limits: do the check from "Sign-in and email settings" on production, before launch.

**Check that the registration migration is on production.** Registration has two steps. Step 1 makes an unconfirmed account with a random password nobody knows. Step 2 confirms the address with the code and only then saves the real password (see `app/(auth)/actions.ts`). The migration `forget_password_on_confirmation` makes the database forget the old password at the moment of confirmation, so a request that stops between the two leaves an account nobody can log in to by password. Both calls run inside one request on the server, so you cannot stop between them on the site. The migration tests (`supabase/database.test.ts`) prove the behaviour. On production, check it once, in two parts.

First, the trigger exists. In the SQL Editor of the production project, run:

```
select tgname from pg_trigger where tgname = 'forget_password_on_confirmation';
```

It must return one row. If it returns none, the migration is missing: go back to step 4 of subsection 1.

Then the interrupted registration itself. This plays a stranger who makes an account with a password of their own, and an owner who only enters the code. You need a student address that has no account yet and whose mail you can read, and email must work (#39). Run these in Git Bash or the Mac Terminal (not cmd), with the production ref and publishable key filled in.

1. Make an unconfirmed account with a password you know:

   ```
   curl -s https://<production-ref>.supabase.co/auth/v1/signup -H "apikey: <publishable-key>" -H "Content-Type: application/json" -d '{"email":"name@student.tudelft.nl","password":"Known-password-1"}'
   ```

2. Confirm it with the six-digit code from the email, and do nothing else:

   ```
   curl -s https://<production-ref>.supabase.co/auth/v1/verify -H "apikey: <publishable-key>" -H "Content-Type: application/json" -d '{"type":"signup","email":"name@student.tudelft.nl","token":"123456"}'
   ```

3. Try to log in with the known password. It must fail with `invalid_credentials`:

   ```
   curl -s "https://<production-ref>.supabase.co/auth/v1/token?grant_type=password" -H "apikey: <publishable-key>" -H "Content-Type: application/json" -d '{"email":"name@student.tudelft.nl","password":"Known-password-1"}'
   ```

4. In the SQL Editor, this must answer `true` for both columns:

   ```
   select email_confirmed_at is not null as confirmed, encrypted_password is null as no_password
   from auth.users where email = 'name@student.tudelft.nl';
   ```

5. Clean up: in Authentication, Users, delete the test account. (The owner of a real account in this state gets in with "Forgot your password?".)

If step 3 logs in, stop: the migration is not working on production, and the site must not launch. Tell Oleg.

### 3. Hosting on Vercel

1. Sign in to Vercel with the GitHub account that owns the repository (olezheeee). Press **Add New**, **Project**, and import `olezheeee/delftrate`. On the free Hobby plan the repository must stay under a personal GitHub account: Hobby cannot deploy a private repository of a GitHub organization. Hobby is for personal, non-commercial use and has no team members, so the Vercel project lives in one lead's account; whether that is enough is part of Oleg's plan decision (#41).
2. Settings:

   | Setting | Value |
   |---|---|
   | Framework Preset | Next.js |
   | Root Directory | `./` (the repository root) |
   | Build Command, Output Directory, Install Command | the defaults (`npm run build`, `.next`, `npm install`) |
   | Node.js Version | 24.x (the project needs 24 or higher, see `.nvmrc`) |
   | Production Branch (Settings, Environments, Production, Branch Tracking) | `main` |

   Vercel picks `main` by default when it exists, but check it, because our default branch on GitHub is `develop`.
3. Environment variables. The app reads exactly two, both in `lib/supabase/env.ts` and listed in `.env.example`:

   | Name | What it is | Secret? | Production value | Preview value |
   |---|---|---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | the project URL, `https://<ref>.supabase.co` | no, it is sent to every browser | the production project URL | the development project URL (`https://kajuxdduoupzsfusydly.supabase.co`) |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable key (Project Settings, API Keys) | no: it is public by design and sent to every browser; the access rules in the database protect the data | the production key | the development key |

   There are no other variables. The app has no service role key (secret key) and must never get one in Vercel: anything named `NEXT_PUBLIC_` is put into the browser code. The Resend API key lives only in the Supabase dashboard (SMTP settings), not in Vercel. `NEXT_PUBLIC_` values are written into the build, so after changing one, redeploy (Deployments, the three dots, **Redeploy**).
4. Previews never use the production database. Vercel builds every pushed branch as a preview. Give the Preview environment the development values only, and the Production environment the production values only; do not tick both environments for one value. Keep Vercel's Deployment Protection (Vercel Authentication) on for previews, so only team members open them. A preview is for looking at a change: it registers and rates against development.
5. Search engines. `next.config.ts` sends `X-Robots-Tag: noindex, nofollow` on every page, and `app/robots.ts` allows crawling on purpose, so crawlers can see that header. The comment in `next.config.ts` says this is deliberate: rating pages name professors. So launch day changes nothing here, and the site stays out of search results.

   If the leads decide that pages may be indexed (Oleg decides, with the privacy statement in mind), that is a code change through a pull request: remove the `headers()` entry with `X-Robots-Tag` from `next.config.ts`, or limit it (for example keep it on course pages and drop it on the home page). `app/robots.ts` already allows crawling and needs no change. After such a release, check with the command below; no line means the page can be indexed.

   ```
   curl -sI https://<your-domain> | grep -i x-robots-tag
   ```

### 4. Domain

1. In the Vercel project, open Settings, Domains. Add `<your-domain>` and `www.<your-domain>`. Vercel offers to redirect one to the other: redirect `www` to the bare domain.
2. At the registrar, add the DNS records Vercel shows on that page: for the bare domain an A record, for `www` a CNAME. Use the exact values Vercel shows; they can differ per project.
3. Wait until both show "Valid Configuration". Vercel issues the HTTPS certificate by itself and renews it; there is nothing to buy or upload.
4. Open `https://<your-domain>`. The browser shows the lock. `http://` redirects to `https://` automatically.

The same domain sends the email through Resend. Those records (SPF, DKIM and DMARC, and the MX record Resend asks for) are added in the same DNS zone. Which ones, and their values, belong to the email task, pull request #39. Do not remove or change records you did not add. After the domain is verified in Resend, change the sender in Supabase (subsection 2). After the domain works, set Site URL and Redirect URLs (subsection 2) if you have not yet.

### 5. Deploying a release

- A release is a pull request from `develop` into `main`, opened by a lead. Oleg reviews it with `/code-review` on Fable 5.2 (see CONTRIBUTING.md, "The cycle", step 6). After that, any lead merges. Vercel builds `main` and puts it live within a few minutes. Nobody deploys by hand.
- Migrations first. Before merging a release that contains new migration files, push them to production. Run the dry run and check that the list is exactly the new files of the release:

  ```
  npx supabase db push --remote=<production-ref> --dry-run
  ```

  Then run it without `--dry-run`. Only then merge. The new code expects the new schema ("Importing the courses" says the same: migrations before the code that uses them). A migration must therefore also keep the old code working until the merge; ask Oleg if one cannot.
- If the release changes `data/courses`, run the production import after the migrations.
- After the deploy, open the site, log in and open a course page.
- Rolling back a bad deploy: in Vercel, open the project overview, Production Deployment, and press **Instant Rollback**. It switches the domain back to the previous production deployment in seconds. On the free Hobby plan only the deployment directly before can be restored; Pro can pick any earlier production deployment. After a rollback Vercel stops putting new `main` deployments live by itself. When the fix is merged, press **Manage** on the production deployment tile and promote the new deployment, which turns automatic deploys back on. The fix itself goes the normal way: a `task/...` pull request into `develop`, then a release. Never commit to `main`.
- A rollback does not undo migrations: the database keeps the new schema. If a migration was wrong, the fix is a new migration (never edit one that is merged), with the `fable-review` label. That is why migrations must keep the previous code working.
- Restoring data depends on the plan (the facts are in pull request #41). On Pro, Database, Backups lists the daily backups of the last 7 days to restore from. The free plan makes no backups: there is only what the team saved itself, for example with `npx supabase db dump --remote=<production-ref> --data-only -f <file>`. Ask Oleg before restoring: it replaces everything written since.

### 6. Once a year, before 30 August 2027

The site knows only the academic year 2026-2027. On 30 August 2027 (the first day of 2027-2028) no course of a student's own year can be rated any more and the home-page calendar loses its "today" line, until the new year is added. Before that day, one pull request, labelled `fable-review` because it changes the rating rules, changes all of these together:

| Where | What changes |
|---|---|
| `lib/academic-year.ts`, `ACADEMIC_YEAR_2026` | the new year's start, next start and the four quarters (first teaching day, Monday and Friday of each exam week), from TU Delft's "Academische Jaarindeling 2027-2028"; update the source link at the top. The constant and `YEAR` may be renamed |
| `lib/academic-year.ts`, `COHORT_YEAR_2026` | 2027 |
| a new migration replacing `private.quarter_finished_on` (first made in `20261130230001_rate_only_finished_courses.sql`) | the day after each new exam week |
| the same new migration replacing `private.finished_for_year` (in `20261130230003_curriculum_cohorts.sql`) | the dates `2026-08-31` and `2027-08-30` become the new start and next start |
| the same new migration replacing `private.course_rateable_for` (same file) | `c_cohort_year` becomes 2027 |
| `data/courses/AE.json` and `CSE.json` | `academicYear`, and the lists, as in "Importing the courses", "Every new academic year" |

The tests (`npm test`) compare the TypeScript and SQL rules; run them. Push the migration to production before the release, as in subsection 5.

**Students' years.** Since migration `20261130230003_curriculum_cohorts.sql` a student cannot change their own year. It is set once at registration, and the database refuses a change through the site or the API, because the year decides what a student may rate. So on 30 August every student's year stays what they typed, while the site's cohort year moves on. A year-1 student of 2026-2027 would then be counted as a first-year of the 2027 cohort. Nothing moves years up today. Whatever moves them must happen on the same day the new year's release goes live, not before: the old calendar with the new years would unlock courses too early. Oleg decides before then which option to take. Do not build any now.

- **a.** An admin moves everyone up once a year with SQL in the SQL Editor (production). It is simple, but wrong for students who repeat a year, and year-3 students stay at 3 (the year is limited to 1-3 by the check `profiles_year_bachelor`).

  ```
  update public.profiles set year = year + 1 where year < 3;
  ```

- **b.** Store the year the student started (their cohort) instead of their year, and work out the year from the date. Nothing to do each August, but it is a schema and code change, with the same caveat for repeaters.
- **c.** Let each student confirm their year once at the start of a new academic year, through a function that allows one change per year. This is the most accurate and the most work, and it reopens a door the migration closed on purpose, so it needs a careful design and the `fable-review` label.

Individual corrections (a student who typed the wrong year) are done by an admin in the SQL Editor:

```
update public.profiles set year = 2 where id = (select id from auth.users where email = 'name@student.tudelft.nl') returning id;
```
