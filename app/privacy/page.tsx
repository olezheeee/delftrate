import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/app/_components/SiteFooter";
import { ACCOUNT_EMAIL_ENDINGS } from "@/lib/auth/validation";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Privacy — DelftRate" };

// The region of the Supabase project (production is in Frankfurt, see SETUP.md).
const SUPABASE_REGION = "Frankfurt, Germany (European Union).";

// Where Resend sends the emails from: the region of our domain on the Resend domain page.
const RESEND_SEND_REGION = "Ireland (European Union).";
// Where Resend stores its records of each email, and for how long: from Resend's documentation
// (GDPR page and DPA). The sending region does not change this.
const RESEND_STORAGE = "in the United States, for 30 days.";

// Where people send questions and requests about their data.
const CONTACT_EMAIL = "o.fishman@student.tudelft.nl";

const LAST_UPDATED = "3 December 2026";

// The page itself reads no data and needs no sign-in. Only the "View as" bar in the root
// layout is rendered per request.
export default function PrivacyPage() {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      <main className={styles.article}>
        <span className="mono">Privacy</span>
        <h1 className={styles.title}>
          Privacy <em>statement.</em>
        </h1>
        <p className={styles.updated}>Last updated: {LAST_UPDATED}</p>

        <h2>Who we are</h2>
        <p>
          DelftRate is a student-run site where TU Delft students rate courses and professors. It
          is not an official TU Delft service, and TU Delft does not run it.
        </p>

        <h2>What we store about people with an account</h2>
        <ul>
          <li>Your email address. It must be a TU Delft address, ending in {ACCOUNT_EMAIL_ENDINGS}.</li>
          <li>Your password, only as a hash made by Supabase Auth. We cannot read it.</li>
          <li>Your programme and year.</li>
          <li>Sign-in session data, so you stay signed in.</li>
          <li>The ratings you give to courses and professors.</li>
          <li>Whether you have done the scan on the Calculus 1B practice page, so it runs only once.</li>
        </ul>
        <p>The same is stored for a member of TU Delft staff who registers.</p>
        <p>
          On the site, your individual ratings are visible to you only. Other people with an account
          cannot see them, and neither can admins. Others see only averages and vote counts, and
          from 5 votes also how many votes each value got. An average appears once a course, a part
          of a course or a professor has 3 votes; until it has 5, it is shown as an early rating,
          rounded to the nearest half. The averages on the calendar of the home page can be seen
          without signing in. While there are only a few votes, someone who rated the same course
          may be able to work out how the others rated it. The few team members who manage
          the database itself have technical access to everything in it, including individual
          ratings.
        </p>
        <p>
          Admins can see the programme and year of every account, so they can help with
          problems. They cannot see your password.
        </p>
        <p>
          We also count, per month, how many ratings were added or changed, for example to show a
          trend later. These counts are not linked to who gave the rating.
        </p>
        <p>
          While you register or reset your password, your email address is kept for up to one hour
          in a cookie in your browser, so the next step can fill it in for you.
        </p>

        <h2>What we store about professors</h2>
        <ul>
          <li>Their name and the courses they teach.</li>
          <li>The averages of the student ratings.</li>
        </ul>
        <p>
          Votes collected in person can be entered by admins. These manual votes count like
          student votes, and every change to them is logged. An admin can hide a professor. Then
          students see neither the name nor the ratings.
        </p>

        <h2>Why we store it</h2>
        <p>
          To run the site: to let students sign in, rate the courses they took, and see averages.
        </p>

        <h2>Who processes the data</h2>
        <ul>
          <li>
            Supabase, for the database and sign-in. Region: {SUPABASE_REGION}
          </li>
          <li>
            Resend, the email provider that sends the verification codes. It sends them from {RESEND_SEND_REGION} Resend stores its records of each email, including your email address, {RESEND_STORAGE}
          </li>
          <li>
            Vercel, which hosts the site. It receives every request to the site, including your
            internet address.
          </li>
          <li>
            Cloudflare Turnstile, which checks on the forms for registering, logging in and
            resetting your password that you are not a bot. For this it receives your internet address and browser details.
          </li>
        </ul>

        <h2>Cookies</h2>
        <p>
          We use only the cookies needed to sign you in, and the short-lived registration cookie
          described above. We use no tracking or advertising cookies.
        </p>

        <h2>How long we keep it</h2>
        <p>
          Until you delete your account. You can do that yourself on your account page. It removes
          your account and every rating you gave, and the scores no longer count them.
        </p>

        <h2>Your rights and contact</h2>
        <p>
          You can ask what we store about you, and ask us to correct or delete it. Contact:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
