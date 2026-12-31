// The "Resources" block of the course card: the booklets (the second one only where it exists) and the study material the
// student-run archives hold for the course (Lightspace for Computer Science, the AE student
// Drive and the Treasure cave for Aerospace), as links. No state: it only shows what it gets.
import Link from "next/link";
import type { Practice } from "@/lib/practice";
import { bookletHref, type CourseResources, type ResourceKind } from "@/lib/resources";
import { materialWords } from "./material";
import styles from "./Resources.module.css";

// What the card needs to know about one pair of booklets to link to them.
export type BookletPair = {
  knowledge: { topics: number; lectures: number } | null;
  // `noun` is what the papers are: "past papers", or "practice papers" when that is all there is.
  exams: { papers: number; noun: string } | null;
  // The practice page of the course or part, where it has one.
  practice?: Practice | null;
};

// The pair of the whole course, or (with `parts`) one pair per part, in order. With parts the
// pair of the whole course is not shown.
export type BookletSummary = BookletPair & { parts?: (BookletPair & { slug: string; name: string })[] };

const GROUP_LABELS: Record<ResourceKind, string> = {
  lectures: "Lectures",
  exams: "Past exams",
  solutions: "Solutions",
  notes: "Notes",
  textbooks: "Books",
  links: "Videos and links",
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// "2026-11-26" as "26 November 2026". Locale and time zone are fixed, so the server and the
// browser write the same text.
function day(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function Resources({
  code,
  resources,
  booklets,
}: {
  code: string;
  resources: CourseResources | null;
  booklets: BookletSummary;
}) {
  const total = resources?.groups.reduce((sum, group) => sum + group.items.length, 0) ?? 0;

  return (
    <section className={styles.block} aria-labelledby="resources-title">
      <div className={styles.head}>
        <h2 className="mono" id="resources-title">
          Resources
        </h2>
        {total > 0 && <span className={styles.count}>{plural(total, "item", "items")}</span>}
      </div>

      {booklets.parts && booklets.parts.length > 0
        ? booklets.parts.map((part) => (
            <BookletTiles key={part.slug} code={code} pair={part} part={part.slug} name={part.name} />
          ))
        : (booklets.knowledge || booklets.practice) && <BookletTiles code={code} pair={booklets} />}

      {resources ? (
        <>
          <div className={styles.groups}>
            {resources.groups.map((group) => (
              <details key={group.kind} className={styles.group}>
                <summary>
                  {GROUP_LABELS[group.kind]}
                  <span>{group.items.length}</span>
                </summary>
                <ul>
                  {group.items.map((item, index) => (
                    // The archive may list one file under two headings, so the link alone is no key.
                    <li key={index}>
                      {item.url ? (
                        <a href={item.url} target="_blank" rel="noopener noreferrer">
                          {item.title}
                        </a>
                      ) : (
                        <span>{item.title}</span>
                      )}
                      {(item.section || item.size) && (
                        <small>{[item.section, item.size].filter(Boolean).join(" · ")}</small>
                      )}
                    </li>
                  ))}
                </ul>
                {group.kind === "textbooks" && <p className={styles.note}>Books are listed by title only.</p>}
              </details>
            ))}
          </div>
          <p className={styles.source}>
            Material collected by{" "}
            <a href={resources.source.url} target="_blank" rel="noopener noreferrer">
              {resources.source.name}
            </a>
            , a student-run archive, and opened there. Not an official TU Delft source. List checked on{" "}
            {day(resources.source.retrieved)}.
          </p>
        </>
      ) : (
        <p className={styles.empty}>No study material has been collected for this course yet.</p>
      )}
    </section>
  );
}

// The two tiles of one pair of booklets, for the course or for one of its parts, and below them
// the tile of the practice page where there is one. It may be there alone.
function BookletTiles({ code, pair, part, name }: { code: string; pair: BookletPair; part?: string; name?: string }) {
  if (!pair.knowledge && !pair.practice) return null;
  const kicker = (n: number) => (name ? `${name} · Booklet ${n}` : `Booklet ${n}`);
  return (
    <div className={styles.booklets}>
      {pair.knowledge && (
        <Link href={bookletHref(code, "knowledge", part)} className={styles.booklet}>
          <span className="mono">{kicker(1)}</span>
          <b>What to know</b>
          <small>
            {plural(pair.knowledge.topics, "topic", "topics")}, with the {materialWords(pair.knowledge.lectures).card}
            {pair.exams && pair.exams.papers > 0 ? " and exam weight" : ""} of each
          </small>
        </Link>
      )}
      {pair.exams ? (
        <Link href={bookletHref(code, "exams", part)} className={styles.booklet}>
          <span className="mono">{kicker(2)}</span>
          <b>{pair.exams.papers > 0 ? "The exam" : "The assessment"}</b>
          <small>
            {pair.exams.papers > 0
              ? `What ${pair.exams.papers} ${pair.exams.noun} ${pair.exams.papers === 1 ? "shows" : "show"}, and how to prepare`
              : "How the course is assessed, and how to prepare"}
          </small>
        </Link>
      ) : (
        // No exams.json: nothing was known about the assessment, so there is no booklet to link to.
        pair.knowledge && (
          <div className={`${styles.booklet} ${styles.missing}`}>
            <span className="mono">{kicker(2)}</span>
            <b>No exam booklet</b>
            <small>No past papers were summarised for this {name ? "part" : "course"}.</small>
          </div>
        )
      )}
      {pair.practice && (
        // A plain <a>, not next/link: the target is a static file in public/, not a route.
        <a href={pair.practice.href} className={`${styles.booklet} ${styles.wide}`}>
          <span className="mono">{name ? `${name} · Practice` : "Practice"}</span>
          <b>Notes, videos and practice questions</b>
          <small>
            {pair.practice.topics} topics with videos and key ideas, over{" "}
            {new Intl.NumberFormat("en-GB").format(pair.practice.questions)} questions with worked answers, and{" "}
            {pair.practice.exams} practice exams
          </small>
        </a>
      )}
    </div>
  );
}
