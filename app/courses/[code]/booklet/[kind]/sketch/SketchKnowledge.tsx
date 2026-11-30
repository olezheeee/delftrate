// Booklet 1: what a student should know, topic by topic, with where the hours go. Drawn by
// hand: ink on a white sheet, the diagrams in coloured pencil.
import {
  HOURS_PER_ECTS,
  OTHER_TOPIC,
  papersNoun,
  topicStatistics,
  bookletHref,
  type BookletPart,
  type ExamBooklet,
  type Importance,
  type KnowledgeBooklet,
} from "@/lib/resources";
import { materialWords } from "../../../material";
import { pencil } from "./colours";
import { Badge, Bar, Pie, Swatch, scaleMax } from "./figures";
import { Formula, Lines, Rests, Section, Sheet, plural } from "./parts";
import styles from "./Sketch.module.css";

const IMPORTANCE: Record<Importance, string> = {
  essential: "Essential",
  important: "Important",
  useful: "Useful",
};

export function SketchKnowledge({
  knowledge,
  exams,
  part,
  back,
}: {
  knowledge: KnowledgeBooklet;
  exams: ExamBooklet | null;
  // The part of the course the booklets are about; null or absent for a course with one pair.
  part?: BookletPart | null;
  // Where the way back leads when it is not the course; absent for the course.
  back?: { href: string; label: string };
}) {
  // With past papers a topic has a share of the exam points and a suggested number of
  // hours. Without them (a project) there is only the lecture time (or course material).
  // A course with no exams.json (no past papers were summarised) behaves as without past papers.
  const counted = exams?.available === true;
  const word = materialWords(knowledge.basis.lectures);
  const statistics = topicStatistics(knowledge, exams).map((row) => ({
    ...row,
    examShare: row.examShare ?? 0,
    hours: row.hours ?? 0,
  }));
  const papers = exams?.basis.papers.length ?? 0;
  const hours = knowledge.ects * HOURS_PER_ECTS;
  const outside = exams?.topicWeights.some((weight) => weight.topic === OTHER_TOPIC) ?? false;
  const max = scaleMax(statistics.flatMap((row) => [row.timeShare, row.examShare]));

  return (
    <Sheet
      back={back}
      code={knowledge.course}
      title={knowledge.title}
      about="what to know"
      other={
        exams
          ? {
              href: bookletHref(knowledge.course, "exams", part?.slug),
              label: counted ? "The exam booklet" : "The assessment booklet",
            }
          : undefined
      }
      intro={
        <>
          <p className={styles.lead}><Formula text={knowledge.summary} /></p>
          <p>
            {knowledge.ects} EC is about {hours} hours of study. This booklet covers{" "}
            {knowledge.basis.lectures > 0 && <>{plural(knowledge.basis.lectures, "lecture", "lectures")} in </>}
            {plural(knowledge.topics.length, "topic", "topics")}
            {counted && exams && `, and counts exam points from ${papers} ${papersNoun(exams)}`}.
          </p>
        </>
      }
    >
      <Section title={counted ? `Where the ${hours} hours go` : `Where the ${word.time} goes`}>
        <div className={styles.figure}>
          <Pie
            label={
              counted
                ? `Circle diagram of the suggested study hours per topic, out of ${hours}`
                : `Circle diagram of the share of the ${word.time} per topic`
            }
            slices={statistics.map((row, index) => ({
              title: counted
                ? `${row.name}: about ${plural(row.hours, "hour", "hours")}`
                : `${row.name}: ${row.timeShare}% of the ${word.time}`,
              sign: String(index + 1),
              value: counted ? row.hours : row.timeShare,
              pencil: pencil(index),
            }))}
          />
          <div>
            {counted && (
              <ul className={styles.legend} aria-label="Legend">
                <li>
                  <Swatch dense={false} />
                  {word.legend}
                </li>
                <li>
                  <Swatch dense />
                  Exam points
                </li>
              </ul>
            )}
            <ol className={styles.rows}>
              {statistics.map((row, index) => (
                <li key={row.name} className={styles.row}>
                  <Badge sign={String(index + 1)} pencil={pencil(index)} label={`Topic ${index + 1}`} />
                  <div>
                    <div className={styles.rowHead}>
                      <a href={`#topic-${index + 1}`}>
                        <Formula text={row.name} />
                      </a>
                      {counted && <span>about {row.hours} h</span>}
                    </div>
                    <dl className={styles.bars}>
                      <div>
                        <dt>{word.label}</dt>
                        <dd>
                          <Bar
                            label={`${row.name}: ${row.timeShare}% of the ${word.time}`}
                            value={row.timeShare}
                            max={max}
                            pencil={pencil(index)}
                            dense={false}
                          />
                        </dd>
                      </div>
                      {counted && (
                        <div>
                          <dt>Exam</dt>
                          <dd>
                            <Bar
                              label={`${row.name}: ${row.examShare}% of the exam points`}
                              value={row.examShare}
                              max={max}
                              pencil={pencil(index)}
                              dense
                            />
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
        {counted ? (
          <p className={styles.note}>
            The circle divides the {hours} hours ({knowledge.ects} EC of {HOURS_PER_ECTS} hours) over the topics. A
            topic&apos;s part is the mean of two shares: its share of the {word.share}, and its share of the points
            in {papers} {exams && papersNoun(exams)}
            {outside ? ", leaving out the exam points that belong to no topic" : ""}. Take it as a starting point.
          </p>
        ) : !exams ? (
          <p className={styles.note}>
            The circle shows each topic&apos;s share of the {word.share}. There is no exam booklet for this course
            because no past papers were summarised, so no exam points are counted and no study time is suggested: the
            shares say how the {word.divided} divided, not where the hours of the course go.
          </p>
        ) : (
          <p className={styles.note}>
            The circle shows each topic&apos;s share of the {word.share}. There are no past papers to count exam
            points from, so no study time is suggested: the shares say how the {word.divided} divided, not where
            the hours of the course go.
          </p>
        )}
      </Section>

      <Section title={`The ${plural(knowledge.topics.length, "topic", "topics")}`}>
        <ol className={styles.topics}>
          {knowledge.topics.map((topic, index) => {
            const row = statistics[index];
            return (
              <li key={topic.name} className={styles.topic} id={`topic-${index + 1}`}>
                <div className={styles.topicHead}>
                  <Badge sign={String(index + 1)} pencil={pencil(index)} label={`Topic ${index + 1}`} />
                  <h3>
                    <Formula text={topic.name} />
                  </h3>
                </div>
                <p className={styles.meta}>
                  {IMPORTANCE[topic.importance]}. {topic.timeShare}% of the {word.time}
                  {counted &&
                    `, ${row.examShare}% of the exam points, about ${plural(row.hours, "hour", "hours")} of study`}
                  .
                </p>
                {topic.lectures.length > 0 && <p className={styles.meta}><Formula text={topic.lectures.join("; ")} /></p>}
                <div className={styles.columns}>
                  <div>
                    <h4>Know</h4>
                    <Lines items={topic.know} />
                  </div>
                  <div>
                    <h4>Be able to</h4>
                    <Lines items={topic.do} sign="arrow" />
                    {topic.pitfalls.length > 0 && (
                      <div className={styles.box}>
                        <h4>Watch out</h4>
                        <Lines items={topic.pitfalls} sign="warning" />
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>

      {knowledge.prerequisites.length > 0 && (
        <Section title="Before you start">
          <Lines items={knowledge.prerequisites} />
        </Section>
      )}

      {knowledge.practical && (
        <Section title="Practical work">
          <p>
            <Formula text={knowledge.practical} />
          </p>
        </Section>
      )}

      <Section title="How to study it">
        <Lines items={knowledge.studyAdvice} sign="arrow" />
      </Section>

      <Rests>
        <p>
          <Formula text={knowledge.basis.description} />
        </p>
        {knowledge.basis.caveat && (
          <p>
            <Formula text={knowledge.basis.caveat} />
          </p>
        )}
        <p>
          Written for DelftRate as a study aid. It is not an official TU Delft document: the study guide and your
          lecturers decide what the course covers and what is examined.
        </p>
      </Rests>
    </Sheet>
  );
}
