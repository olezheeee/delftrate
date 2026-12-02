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

The project is now in `Documents\delftrate`. `npm install` downloads the libraries the app needs; it takes a minute. To run the site itself, see "Running the site on your computer" below; `npm test` works without it.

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

## Running the site on your computer

The site runs against a Supabase of its own on your computer, with example courses and votes. Nothing you do there reaches the real projects, and you need no keys from anyone.

1. Install Docker Desktop from docker.com (it asks to set up WSL 2; say yes and restart if it asks). Start it and wait until it says it is running.
2. In the project folder, start the local Supabase. The first time it downloads for a few minutes.

   ```
   npx supabase start
   ```

3. Copy `.env.example` to `.env.local`, then fill in three values from what this prints:

   ```
   npx supabase status -o env
   ```

   | In `.env.local` | From `supabase status -o env` |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `API_URL` (`http://127.0.0.1:54321`) |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `PUBLISHABLE_KEY` |
   | `SUPABASE_SECRET_KEY` | `SECRET_KEY` |

   Leave the two Turnstile keys as they are in `.env.example` (Cloudflare's test keys; the bot check then always passes and says "for testing only") and `CLIENT_IP_HEADER` empty. These local keys are the same on every computer and open only your own local Supabase.

4. Start the site with `npm run dev` and open http://localhost:3000.

Register with any address ending in `@student.tudelft.nl` or `@tudelft.nl`: no real email is sent. The codes arrive in the local mailbox at http://127.0.0.1:54324. To start again with a clean database, run `npx supabase db reset`. When you are done for the day, `npx supabase stop`.

Never put the secret key of the development or production project in your `.env.local` unless a lead asks you to; it opens the whole project.

## The database

Coders do not need this section to start working: `npm test` builds a throwaway database from the migration files on your own computer, with nothing to install. The steps below are for a lead who applies the schema to a Supabase project.

The whole schema lives in `supabase/migrations`: the tables, the access rules and the averages. A Supabase project gets its schema only from these files. Do not create or change tables in the Supabase dashboard, and do not edit a migration that is already merged. To change the schema, add a new file:

```
npx supabase migration new short_name_of_the_change
```

Write the SQL in the file it creates, add tests to `supabase/database.test.ts`, and open a pull request with the `fable-review` label.

Everything a migration adds starts closed. A new table needs its own `grant` and policies before the site can read it, and a new function needs `grant execute ... to authenticated` before anyone can call it. This also holds for a helper function outside `public` that a policy or a check on a table uses.

`supabase/config.jsonc` only describes a database running on your own computer. It is not our project's settings: sign-in, email and the rest are set in the Supabase dashboard (see "Sign-in and email settings" below). Never run `npx supabase config push`.

We have two Supabase projects, **development** and **production**. Both get the schema from the same files, and a brand-new project reaches the full schema with the steps below. The project folder is always linked to the **development** project; production is never linked, it is named in the command each time.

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

5. Nudge, the sister app on the same project, calls its tables and functions through the API in schema `nudge` (the migrations with `_nudge_` in their name, `20261202000001` to `20261202000005`). In the dashboard, under Project Settings > Data API, add `nudge` to the exposed schemas. Never add `nudge_private`. This is a dashboard setting of each project: `supabase/config.jsonc` has `nudge` for a database on your own computer only, and development and production each need it set by hand.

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
| Sign In / Providers, Email | Email OTP length | 8 |
| Sign In / Providers, Email | Email OTP expiration | 3600 seconds |
| Emails, SMTP Settings | Enable custom SMTP | on |
| Emails, SMTP Settings | Host, port, username | `smtp.resend.com`, `465`, `resend` |
| Emails, SMTP Settings | Password | the Resend API key (Oleg has it) |
| Emails, SMTP Settings | Sender email, sender name | `onboarding@resend.dev` for now, `DelftRate` |
| Emails, Templates, Confirm sign up | Subject, body | `Your DelftRate code`, the contents of `supabase/templates/confirmation.html` |
| Emails, Templates, Reset password | Subject, body | `Your DelftRate password reset code`, the contents of `supabase/templates/recovery.html` |
| Rate Limits | Emails sent per hour | 30 (raised for launch) |
| Rate Limits | Sign-ups and sign-ins, token verifications | see below |
| Attack Protection | Enable CAPTCHA protection | on |
| Attack Protection | CAPTCHA provider | Cloudflare Turnstile |
| Attack Protection | Captcha secret | the Turnstile secret key (see "Keys for the site") |

Our emails carry an eight-digit code that the student types on the site. They contain no link on purpose: the university's mail filter opens links in incoming mail to check them, which would use up a one-time link before the student sees it.

`onboarding@resend.dev` is Resend's test sender. It delivers only to the email address the Resend account was created with, so until our own domain is verified in Resend, only that one address can register. After the domain is verified, change the sender email to an address on it.

Supabase limits sign-ups, sign-ins and code checks per internet address (30 per 5 minutes by default, for sign-ups and sign-ins and for code checks). Our site sends these requests from its own server. It makes them with the secret key and passes on the student's own internet address, so Supabase counts each student separately. The default limits stay as they are.

This works only after one call to the Supabase Management API, made once per hosted project (development and production). It switches on the setting that makes Supabase use the student's address. It is not in the dashboard. Create a personal access token at supabase.com/dashboard/account/tokens, then run this in Command Prompt. Replace `PROJECTREF` with the project ref and `TOKEN` with the token:

```
curl -X PATCH "https://api.supabase.com/v1/projects/PROJECTREF/config/auth" -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d "{\"security_sb_forwarded_for_enabled\": true}"
```

Without this call, Supabase ignores the student's address and every student again counts as one address. Do not paste the token into chat or a file in the repository.

The length of the code and of the password are also written in `lib/auth/validation.ts` (the code is 8 digits there too). Change them in both places or not at all.

### Keys for the site

The site reads six variables and two optional ones. Locally they go into `.env.local` (copy `.env.example`); on the hosting they go into its environment settings.

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase, Project Settings > API (or Connect), the project URL. For the local stack, `npx supabase status -o env` prints it as API_URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase, Project Settings > API Keys, the `sb_publishable_...` key. For the local stack, `npx supabase status -o env` prints it as PUBLISHABLE_KEY. |
| `SUPABASE_SECRET_KEY` | Supabase, Project Settings > API Keys, the `sb_secret_...` key. For the local stack, `npx supabase status -o env` prints it as SECRET_KEY (see "Running the site on your computer"). |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare dashboard, Turnstile: add a widget for the site's domain (not `localhost`: local runs use the test key), then copy the site key. Locally, `.env.example` has Cloudflare's test key, which works on any address. |
| `TURNSTILE_SECRET_KEY` | The same Turnstile widget, the secret key. This is also the secret you enter under Attack Protection in Supabase. Locally, `.env.example` has Cloudflare's test secret. |
| `CLIENT_IP_HEADER` | The header in which the hosting tells us the visitor's address: `x-real-ip` on Vercel. Empty locally. It must be a header the hosting sets itself to exactly one address, such as `x-real-ip`; never one the visitor can set, and never `x-forwarded-for` (a visitor can write the start of that list). A header holding a list, or anything that is not an IPv4 or IPv6 address, is ignored. Without it, Supabase sees one address for everyone. |
| `VIEW_AS_USER_ID` | Optional. The id of the one account that may use "View as" in the admin panel, which shows the calendar and course pages as a student of another programme and year (display only: ratings are not saved while it is on). Find the id in the Supabase dashboard under Authentication > Users. It is an id, not a secret. Empty switches the feature off for everyone; the account must also be an admin. On Vercel, set it in the Production variables (a development account has a different id). |
| `NUDGE_HANDOFF_RETURN_URL` | Optional. Where "Continue with DelftRate" sends a student back to in the sister app Nudge: Nudge's full `/auth/delftrate/callback` address, for example `http://127.0.0.1:3001/auth/delftrate/callback` locally. It is not a secret. Empty switches `/connect/nudge` off (it answers "Nudge is not set up"). On the live site it must start with `https://`, or the route refuses it. |

`SUPABASE_SECRET_KEY` and `TURNSTILE_SECRET_KEY` go only into `.env.local` and the hosting's settings. Never put them in the repository, a pull request or a chat. Only `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is public.

On the live site (`VERCEL_ENV=production`) Cloudflare's test secrets (`1x…`, `2x…`, `3x…AA`) are refused: every form then says the bot check is not working, and the server log says why. Preview deployments and a local `next start` may use them.

## Importing the courses

The course lists in `data/courses` (`AE.json` and `CSE.json`) are written into the database by an import. Only a lead runs it. It needs the steps of "The database" first, including the migration that adds quarters to courses (`20261126000002_course_quarters.sql`): on a database without it, the import stops with `column "quarters" of relation "courses" does not exist` and writes nothing. It also needs the migration that adds the first cohort to courses (`20261130230003_curriculum_cohorts.sql`: the `first_cohort`, `previous_code`, `previous_year`, `previous_quarters` and `is_elective` columns): without it the import stops in the same way, with the missing column named. The course pages of the site need that migration too. The import also needs the migration `20261130260001_best_lecturer.sql` (the `taught_in_parallel` column) applied to the database first; without it the import stops with an error naming that column. The course pages need that migration too: they read the column and the votes, so without it every course page fails. The import also needs `20261130270002_part_names.sql` (it renames the parts of Calculus I and Engineering Drawing to the names in `AE.json`); without it the import stops with "parts that are missing from the files" and writes nothing. Apply migrations to a database before the code that uses them is deployed, never after.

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

**The deployed site does not see an import at once.** The home page caches the course list, and nothing expires that cache when the import runs. The server keeps the course list for about a minute, and a browser that already has the page open keeps its copy for up to 5 minutes. So after an import the new list shows within a few minutes. A redeploy is not needed.

Apply the migrations before you import (`npm run db:push`, then `npm run db:types`); without the course_parts migration the import stops with a message and changes nothing.

**Parts.** A course with separate exams can list `parts` in the file. The import adds them, and updates a part's order and quarter, matched on the course and the part name, together with the lecturer of each part. It needs the migration `20261130220001_course_parts.sql`. It never deletes a part or a part's lecturer: if the database has a part of a course, or a lecturer on a part, that the file no longer lists, the import stops with an error naming it and changes nothing. Part names are matched without regard to capitals. Removing a part is an admin's decision. The totals also show course_parts and course_part_professors.

## Production

Production is the live site students use. It is three services and a domain: a Supabase project for the database and sign-in, Vercel for the site, Resend for email. Only leads do this section; development stays as it is.

| What | Where | Note |
|---|---|---|
| Database and sign-in | Supabase project `delftrate-prod` (suggested name) | region eu-central-1 (Frankfurt), same as development |
| Development database | Supabase project `delftrate-dev`, ref `kajuxdduoupzsfusydly` | eu-central-1 (Frankfurt) |
| Site | Vercel project | deploys the `main` branch |
| Email | Resend | sends from `<your-domain>` (see "4. Domain") |
| Domain | `<your-domain>` | points at Vercel |

The region goes into the privacy statement: `app/privacy/page.tsx` states "Frankfurt, Germany (European Union)." (`SUPABASE_REGION`). If production is ever created in another region, change it there through a pull request.

### Plan and backups

Oleg decides between the free plans and the paid ones. These are the facts this guide relies on, from the vendors' own pages, checked on 30 November 2026. Prices change: look at the pricing pages again on the day you decide.

| | Free | Paid |
|---|---|---|
| Supabase, price | Free plan, $0 | Pro, from $25 a month ([pricing](https://supabase.com/pricing)). The plan belongs to the organization, not to one project: every project in a Pro organization is on Pro ([billing](https://supabase.com/docs/guides/platform/billing-on-supabase)). Each project also pays for its compute, about $10 a month for the smallest size, and the plan includes $10 of compute credit ([compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute)). So production and development together in one Pro organization come to about $35 a month; production alone in its own Pro organization to about $25 |
| Supabase, pausing | A project with too little database activity over 7 days is paused; the owner gets an email about a week before. Visits to the site count as activity. A paused project is offline until someone presses **Resume project** in the dashboard ([project pausing](https://supabase.com/docs/guides/platform/project-pausing)). In a quiet holiday week, the site could go down | never paused for inactivity |
| Supabase, backups | no automatic backups; Supabase recommends exporting the data yourself ([backups](https://supabase.com/docs/guides/platform/backups)). We do: see "Nightly dump of the production database" below | daily backups, the last 7 days can be restored. Restoring to any moment (point-in-time recovery) is an add-on, $100 a month per 7 days kept ([pricing](https://supabase.com/pricing)) |
| Supabase, size | 500 MB database, 50,000 monthly active users, 5 GB egress; at most 2 active free projects, so development and production would use both ([pricing](https://supabase.com/pricing)) | 8 GB disk, 100,000 monthly active users, 250 GB egress included, more is paid per use ([pricing](https://supabase.com/pricing)) |
| Vercel, price | Hobby, $0 | Pro, $20 a month per developer seat ([Hobby plan](https://vercel.com/docs/plans/hobby)) |
| Vercel, who may use it | only "for your personal or non-commercial use" ([terms, section 4](https://vercel.com/legal/terms)). Whether DelftRate counts as non-commercial is Oleg's call | commercial use allowed |
| Vercel, team | no team collaboration features, so the project lives in one lead's account; cannot connect to a repository owned by a GitHub organization ([limits](https://vercel.com/docs/limits)) | team members, organization repositories |
| Vercel, usage per month | 100 GB Fast Data Transfer, 1,000,000 function invocations, 4 hours of Active CPU, 100 deployments a day. Above a limit, the feature usually stops until 30 days have passed ([Hobby plan](https://vercel.com/docs/plans/hobby)) | 1 TB Fast Data Transfer included, the rest paid per use ([pricing](https://vercel.com/pricing)) |
| Vercel, rollback | only to the deployment directly before ([Instant Rollback](https://vercel.com/docs/instant-rollback)) | to any earlier production deployment |

Not verified: how long a paused free Supabase project can still be resumed (Supabase's own pages disagree), and whether hosted Supabase lets you download any backup on the free plan. Check both on Supabase's pages before relying on them.

### Nightly dump of the production database

Production is on the free plan, and the free plan makes no backups. So GitHub makes a copy of the production database every night, at about 03:17 UTC, and keeps each copy for 30 days.

The copies live in a separate private repository, `olezheeee/delftrate-backups`, not in this one. This repository is public, and a copy holds every student's account. Even there, a copy is only kept encrypted: only Oleg's private key opens it, and GitHub never has that key.

**What a copy has:** everything in the database. The accounts (email addresses and password hashes), profiles, courses, professors, every rating and vote, and the access rules and functions. It is made with Supabase's own backup commands.

**What a copy does not have:**

- files in Storage buckets (for example `student-files`); only the list of them
- the dashboard settings: sign-in and email settings, SMTP, CAPTCHA protection, redirect URLs, API keys, the Management API setting
- the three triggers on `auth.users`; the backups repository's README says how to make them again after a restore
- Vercel's variables

**One-time setup (Oleg).** The backups repository's README has every command and the full restore.

1. Install age (`brew install age`) and make a key pair with `age-keygen`. Keep a second copy of the private key away from the Mac. If the key is lost, no copy can ever be opened.
2. Set the public key as the repository variable `BACKUP_AGE_RECIPIENT` of `olezheeee/delftrate-backups`.
3. Set the production **Session pooler** connection string, with the database password in it, as the secret `PROD_DB_URL` of the same repository. Not the direct string: GitHub's computers cannot reach it.
4. Start a first run by hand (`gh workflow run nightly-dump.yml -R olezheeee/delftrate-backups`), then download that copy and open it once, to be sure the key works.
5. In GitHub, Settings, Notifications, switch on emails for failed Actions runs.

**How to tell that it ran.** The **Actions** tab of `olezheeee/delftrate-backups` lists every night's run; a green tick means the copy was made, checked and kept. The file `status/last-run.json` there shows the date of the last good run. When a run fails, GitHub emails Oleg. If the production database password is ever changed, set `PROD_DB_URL` again, or the next run fails.

### 1. The production Supabase project

1. In the Supabase dashboard, press **New project**, in the organization Oleg chose: the same organization as development on the free plan, or the one he chose for Pro (see "Plan and backups" above: the plan belongs to the organization). Name it `delftrate-prod` and choose the region **Central EU (Frankfurt)** (eu-central-1). Choose a strong database password and keep it in the team's password manager (or with Oleg): every push needs it.
2. Note the project ref: the first part of the project URL, as in "The database".
3. Do not link the folder to it. `npx supabase link` stores one project in `supabase/.temp` (not in Git), and `npm run db:push`, `npm run db:import` and `npm run db:types` all use that linked project (`--remote` with no value). The folder stays linked to development. Every Supabase CLI command (version 3.4.0) that reads or writes a database takes `--remote=<ref>` to name a project for that one command only, without changing the link. So production commands always carry `--remote=<production-ref>` and never go through the npm scripts.

   To check which project the folder is linked to, look at `supabase/.temp/project-ref`: it must hold the development ref `kajuxdduoupzsfusydly`. If someone linked production by mistake, link development again:

   ```
   npx supabase link --project-ref kajuxdduoupzsfusydly
   ```

4. Apply every migration. `supabase db push` sends whatever files are in `supabase/migrations` on your computer, so it must run from `main` as it is on GitHub, never from a `task/...` branch or `develop`. Production gets what has been released, and nothing else:

   ```
   git checkout main
   git pull
   git status --short
   ```

   `git status --short` must print nothing; a stray file there (even one Git does not track yet) would be sent too. Then list the migration files of `main`:

   ```
   git ls-tree --name-only HEAD supabase/migrations/
   ```

   Then a dry run that only lists the files it would apply:

   ```
   npx supabase db push --remote=<production-ref> --dry-run
   ```

   On a new project the two lists must be exactly the same files, no more and no fewer, and include `20261126000001_forget_password_on_confirmation.sql`. If they differ, stop and ask Oleg. Then run it for real. It asks for confirmation and for the production database password.

   ```
   npx supabase db push --remote=<production-ref>
   ```

   Never add `--include-seed`.
5. Check in the Table Editor as in "The database", step 4. Also check that `courses` is empty.

**No example data on production.** Development has example data: fictional courses, professors and votes from `supabase/seed.sql` (the file lists them). They reach a database only through `--include-seed` on `db push`, or through `supabase db reset`, which loads the seed (it is switched on in `supabase/config.jsonc`). The migrations themselves add no courses, only the programme names. So on production: never `--include-seed`, never `db reset`. If example courses ever show up on production, stop and tell Oleg. Do not delete them by hand: deleting a course deletes its ratings.

6. Import the courses with the production command from "Importing the courses":

   ```
   npm run db:import:sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_import.sql && npx supabase db query --remote=<production-ref> --file supabase/.temp/course_totals.sql
   ```

   Then check the totals as described there. The live site can show the old course list for a few minutes.
7. Set the dashboard settings: see "2. Sign-in and email on production" below.
8. Make the first admin, but only after email works (it needs the domain verified in Resend (see "4. Domain"); before that only the Resend account's own address gets a code). The person registers on the production site with their TU Delft address (@student.tudelft.nl or @tudelft.nl), including programme and year. Then, in the SQL Editor of the production project, run the `update public.profiles set is_admin = true ...` statement from "Making someone an admin" (in "The database"). Check first that the SQL Editor is open on the production project and not on development: the project name is at the top. Further admins are made the same way.

### 2. Sign-in and email on production

Do this subsection in this order: the settings, then the registration check, then CAPTCHA protection last. The check below calls Supabase directly, without a bot-check token, and Supabase refuses such calls once CAPTCHA protection is on. The site itself is not affected by the order: it checks Turnstile on its own server.

1. Every row of the table in "Sign-in and email settings" applies to production too, except the three **Attack Protection** rows, which come in step 4. Go through it again on the production project. Email OTP length is 8 there, as on development. These rows differ or are added:

   | Where | Setting | Value |
   |---|---|---|
   | Emails, SMTP Settings | Sender email | an address on `<your-domain>`, for example `noreply@<your-domain>`, once the domain is verified in Resend (see "4. Domain"). Not `onboarding@resend.dev` |
   | Rate Limits | Emails sent per hour | higher than development, for launch (decided in #38). Every new student needs at least one email, so it must cover the busiest hour; Oleg sets the number |
   | URL Configuration | Site URL | `https://<your-domain>` |
   | URL Configuration | Redirect URLs | `https://<your-domain>/**` |
   | Sign In / Providers | Phone, Anonymous sign-ins and every provider other than Email | off |
   | Sign In / Providers | Allow new users to sign up | on |

   Our emails carry a code, not a link, so the site URL is in no email today. Set it anyway, so Supabase never builds a link to localhost.
2. Make the Management API call from "Sign-in and email settings" (`security_sb_forwarded_for_enabled`) once for production, with the production ref as `PROJECTREF`. Without it, Supabase counts every student as one address, so the whole site shares one set of limits (30 per 5 minutes). `CLIENT_IP_HEADER` in Vercel (subsection 3) is the other half of this.
3. Do the registration check below. It needs working email, so steps 3 and 4 may have to wait until the domain is verified in Resend (subsection 4). Do them before launch either way.
4. Switch on CAPTCHA protection: the three **Attack Protection** rows of "Sign-in and email settings". The captcha secret is the secret key of the production Turnstile widget, the same value as `TURNSTILE_SECRET_KEY` in Vercel's Production environment (subsection 3), never Cloudflare's test secret. Do this before the site's address is shared with anyone.

**Check that the registration migration is on production.** Registration has two steps. Step 1 makes an unconfirmed account with a random password nobody knows. Step 2 confirms the address with the code and only then saves the real password (see `app/(auth)/actions.ts`). The migration `forget_password_on_confirmation` makes the database forget the old password at the moment of confirmation, so a request that stops between the two leaves an account nobody can log in to by password. Both calls run inside one request on the server, so you cannot stop between them on the site. The migration tests (`supabase/database.test.ts`) prove the behaviour. On production, check it once, in two parts.

First, the trigger exists. In the SQL Editor of the production project, run:

```
select tgname from pg_trigger where tgname = 'forget_password_on_confirmation';
```

It must return one row. If it returns none, the migration is missing: go back to step 4 of subsection 1.

Then the interrupted registration itself. This plays a stranger who makes an account with a password of their own, and an owner who only enters the code. You need a TU Delft address that has no account yet and whose mail you can read, and email must work (see "4. Domain"). CAPTCHA protection must still be off (step 4 above comes after this); with it on, steps 1 and 3 are refused with a captcha error. If you repeat the check later, switch CAPTCHA protection off only for these few minutes and on again straight after. Run these in Git Bash or the Mac Terminal (not cmd), with the production ref and publishable key filled in.

1. Make an unconfirmed account with a password you know:

   ```
   curl -s https://<production-ref>.supabase.co/auth/v1/signup -H "apikey: <publishable-key>" -H "Content-Type: application/json" -d '{"email":"name@student.tudelft.nl","password":"Known-password-1"}'
   ```

2. Confirm it with the eight-digit code from the email, in a separate request, and do nothing else:

   ```
   curl -s https://<production-ref>.supabase.co/auth/v1/verify -H "apikey: <publishable-key>" -H "Content-Type: application/json" -d '{"type":"signup","email":"name@student.tudelft.nl","token":"12345678"}'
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

If step 3 logs in, stop: the migration is not working on production, and the site must not launch. Tell Oleg. Otherwise go on with step 4 at the top of this subsection: switch on CAPTCHA protection.

### 3. Hosting on Vercel

1. Sign in to Vercel with the GitHub account that owns the repository (olezheeee). Press **Add New**, **Project**, and import `olezheeee/delftrate`. On the free Hobby plan the repository must stay under a personal GitHub account: Hobby cannot deploy a private repository of a GitHub organization. Hobby is for personal, non-commercial use and has no team members, so the Vercel project lives in one lead's account; whether that is enough is part of Oleg's plan decision (see "Plan and backups").
2. Settings:

   | Setting | Value |
   |---|---|
   | Framework Preset | Next.js |
   | Root Directory | `./` (the repository root) |
   | Build Command, Output Directory, Install Command | the defaults (`npm run build`, `.next`, `npm install`) |
   | Node.js Version | 24.x (the project needs 24 or higher, see `.nvmrc`) |
   | Production Branch (Settings, Environments, Production, Branch Tracking) | `main` |

   Vercel picks `main` by default when it exists, but check it, because our default branch on GitHub is `develop`.
3. Environment variables (Settings, Environment Variables). The app reads six, all listed in `.env.example`; where each comes from is in "Keys for the site" (under "Sign-in and email settings"). A name that starts with `NEXT_PUBLIC_` is put into the code that every browser downloads, so only public values may have that prefix. The two secrets have no prefix: they stay on Vercel's servers. When you add them, choose the type **Secret**, so they cannot be read back after saving ([environment variables](https://vercel.com/docs/environment-variables), checked 30 November 2026). Never give a secret a `NEXT_PUBLIC_` name, and never put one in the repository, a pull request or a chat.

   | Name | Public or secret | Production value | Preview value |
   |---|---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | public | the production project URL, `https://<production-ref>.supabase.co` | the development project URL (`https://kajuxdduoupzsfusydly.supabase.co`) |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public by design; the access rules in the database protect the data | the production publishable key | the development publishable key |
   | `SUPABASE_SECRET_KEY` | **secret**, server only. It opens the whole project | the production secret key (`sb_secret_...`, Project Settings, API Keys) | the development secret key |
   | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | public | the site key of the production Turnstile widget, whose hostname list holds `<your-domain>` | Cloudflare's test site key from `.env.example` |
   | `TURNSTILE_SECRET_KEY` | **secret**, server only | the secret key of the same production widget | Cloudflare's test secret from `.env.example` |
   | `CLIENT_IP_HEADER` | not secret | `x-real-ip` | `x-real-ip` |
   | `NUDGE_HANDOFF_RETURN_URL` (optional; needed once the site offers the Nudge hand-off) | not secret | Nudge's live `/auth/delftrate/callback` address, starting with `https://` | Nudge's development callback address, or empty to switch `/connect/nudge` off |

   Previews get Cloudflare's test keys because a Turnstile widget only loads on the hostnames listed for it, and preview addresses change with every branch; Cloudflare's test keys work on any address ([Turnstile testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/), [hostname management](https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/), checked 30 November 2026). The bot check on previews then always passes, which is acceptable only because previews use development and are behind Vercel Authentication (step 4). Production must never get the test keys.

   `CLIENT_IP_HEADER` must name a header the hosting sets itself to the visitor's one address; never `x-forwarded-for` or any other header a visitor could send. On Vercel `x-real-ip` holds the visitor's address and Vercel overwrites it, so a visitor cannot choose it ([request headers](https://vercel.com/docs/headers/request-headers), checked 30 November 2026).

   The Resend API key lives only in the Supabase dashboard (SMTP settings), not in Vercel. A changed variable only reaches new deployments, and `NEXT_PUBLIC_` values are written into the build, so after changing any variable, redeploy (Deployments, the three dots, **Redeploy**).
4. Previews never use the production database or production's secrets. Vercel builds every pushed branch as a preview. Give the Preview environment the development values only, and the Production environment the production values only; do not tick both environments for one value (`CLIENT_IP_HEADER` is the only one that is the same; add it to each). Keep Vercel's Deployment Protection (Vercel Authentication) on for previews, so only team members open them. A preview is for looking at a change: it registers and rates against development.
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

The same domain sends the email through Resend. Do not remove or change DNS records you did not add.

**Email through Resend.** Do this once the domain works. Never put a real key or address in a file in the repository.
1. In Resend, add the domain `<your-domain>` and choose **Ireland (eu-west-1)**; Resend has no Frankfurt region. The privacy statement (`app/privacy/page.tsx`) says the email is sent from Ireland, so a different region means changing that text through a pull request. Resend then lists the DNS records to add at the registrar. Use the exact values it shows; they can differ per account:
   - the DKIM record, a TXT record on `resend._domainkey`;
   - on the `send` subdomain, the SPF record (TXT) and the MX record;
   - optionally a `_dmarc` TXT record (for example `v=DMARC1; p=none;`), so receivers know what to do with mail that fails the checks.
2. Wait until Resend shows the domain as "Verified". Create an API key in Resend with permission to send only, and keep it in your password manager.
3. In the Supabase production project, open Authentication, Emails, SMTP Settings and switch on custom SMTP:

   | Field | Value |
   |---|---|
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the Resend API key from step 2 |
   | Sender email | `noreply@<your-domain>` |
   | Sender name | `DelftRate` (shows as `DelftRate <noreply@<your-domain>>`) |

4. In Supabase, Authentication, Rate Limits, set "Emails sent per hour" to 30 (the number used in the settings table above; raise it for launch as decided there).
5. Check that email arrives: register on the production site with a TU Delft address you can read (@student.tudelft.nl or @tudelft.nl) that has no account yet, and see that the code arrives, in the inbox and not in spam. After the domain is verified, set Site URL and Redirect URLs (subsection 2) if you have not yet.

### 5. Deploying a release

- A release is a pull request from `develop` into `main`, opened by a lead. Oleg reviews it with `/code-review` on Fable 5.2 (see CONTRIBUTING.md, "The cycle", step 6). After that, any lead merges. Vercel builds `main` and puts it live within a few minutes. Nobody deploys by hand.
- Migrations first. Before merging a release that contains new migration files, push them to production, from the commit being released: the head of the release pull request, which is `develop`. Never from a `task/...` branch. `supabase db push` sends whatever is in `supabase/migrations` on your computer.

  ```
  git checkout develop
  git pull
  git status --short
  git rev-parse HEAD
  gh pr view <release-pr-number> --json headRefOid -q .headRefOid
  ```

  `git status --short` must print nothing, and the last two lines must show the same commit. If they differ, someone pushed to `develop` after the review: stop and ask Oleg. Then list the new migration files of the release, and do the dry run:

  ```
  git fetch origin
  git diff --name-only --diff-filter=A origin/main HEAD -- supabase/migrations/
  npx supabase db push --remote=<production-ref> --dry-run
  ```

  The dry run must list exactly the new files of the release: the same files as the `git diff` line, no more and no fewer. Anything else, stop and ask Oleg. Then run it without `--dry-run`. Only then merge. The new code expects the new schema ("Importing the courses" says the same: migrations before the code that uses them). A migration must therefore also keep the old code working until the merge; ask Oleg if one cannot.
- A release with the Nudge hand-off (`app/connect/nudge`) or Nudge's file storage needs three things on production before the merge, besides the code:
  1. All the Nudge migrations, `20261202000001` to `20261202000005` (the files with `_nudge_` in their name). The dry run above shows the ones production does not have yet. The hand-off and the account deletion call functions from these files, so without them both fail.
  2. `nudge` in the exposed schemas of the production project: Project Settings > Data API, as in "The database", step 5. `supabase/config.jsonc` does not reach a hosted project; without this setting "Continue with DelftRate" answers "Could not continue to Nudge".
  3. `NUDGE_HANDOFF_RETURN_URL` in the Vercel Production environment, with Nudge's live `https://` callback address (see "Keys for the site"). Without it the route answers "Nudge is not set up". After adding it, redeploy.
- If the release changes `data/courses`, run the production import after the migrations. The site can show the old course list for a few minutes.
- After the deploy, open the site, log in and open a course page.
- Rolling back a bad deploy: in Vercel, open the project overview, Production Deployment, and press **Instant Rollback**. It switches the domain back to the previous production deployment in seconds. On the free Hobby plan only the deployment directly before can be restored; Pro can pick any earlier production deployment. After a rollback Vercel stops putting new `main` deployments live by itself. When the fix is merged, press **Manage** on the production deployment tile and promote the new deployment, which turns automatic deploys back on. The fix itself goes the normal way: a `task/...` pull request into `develop`, then a release. Never commit to `main`.
- A rollback does not undo migrations: the database keeps the new schema. If a migration was wrong, the fix is a new migration (never edit one that is merged), with the `fable-review` label. That is why migrations must keep the previous code working.
- Restoring data depends on the plan (see "Plan and backups"). On Pro, Database, Backups lists the daily backups of the last 7 days to restore from. The free plan makes no backups of its own: there are the nightly copies of the last 30 days (see "Nightly dump of the production database"), restored into a new project as the backups repository's README says. Ask Oleg before restoring: it replaces everything written since.

### 6. Once a year, before 30 August 2027

The site knows only the academic year 2026-2027. On 30 August 2027 (the first day of 2027-2028) no course of a student's own year can be rated any more and the home-page calendar loses its "today" line, until the new year is added. Before that day, one pull request, labelled `fable-review` because it changes the rating rules, changes all of these together:

| Where | What changes |
|---|---|
| `lib/academic-year.ts`, `ACADEMIC_YEAR_2026` | the new year's start, next start and the four quarters (first teaching day, Monday and Friday of each exam week), from TU Delft's "Academische Jaarindeling 2027-2028"; update the source link at the top. The constant and `YEAR` may be renamed |
| `lib/academic-year.ts`, `COHORT_YEAR_2026` | 2027 |
| a new migration replacing `private.quarter_finished_on` (first made in `20261130230001_rate_only_finished_courses.sql`) | the day after each new exam week |
| the same new migration replacing `private.finished_for_year` (in `20261130230003_curriculum_cohorts.sql`) | the dates `2026-08-31` and `2027-08-30` become the new start and next start |
| the same new migration replacing `private.course_rateable_for` (same file) | `c_cohort_year` becomes 2027 |
| the same new migration replacing `private.part_rateable_for` (in `20261130270001_rate_parts_by_quarter.sql`) | `c_cohort_year` becomes 2027 |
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
