// Draws both booklets of every course in content/resources, as the page does, and checks
// what comes out. To check one course only:  npx vitest run sketch/render -t CSE21C
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  crossCheckPart,
  markedParts,
  parseBookletParts,
  parseExamBooklet,
  parseKnowledgeBooklet,
} from "@/lib/resources";
import { pencil } from "./colours";
import { Pie } from "./figures";
import { SketchExam } from "./SketchExam";
import { SketchKnowledge } from "./SketchKnowledge";

// Outside Next.js there is no font loader and no router: a class name and a plain link do.
vi.mock("./font", () => ({ hand: { variable: "hand" } }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const ROOT = join(import.meta.dirname, "../../../../../../content/resources");
// A page needs the knowledge booklet. A folder with exams.json but no knowledge.json is
// refused by the test in content/resources, in words; here it is left out. A course with
// only knowledge.json (no past papers were summarised) is drawn without an exam booklet.
const withKnowledge = readdirSync(ROOT).filter(
  (name) => statSync(join(ROOT, name)).isDirectory() && existsSync(join(ROOT, name, "knowledge.json")),
);
// The courses that have both booklets, and those that have no exam booklet.
const courses = withKnowledge.filter((name) => existsSync(join(ROOT, name, "exams.json")));
const without = withKnowledge.filter((name) => !existsSync(join(ROOT, name, "exams.json")));

function load(code: string) {
  const read = (file: string) => JSON.parse(readFileSync(join(ROOT, code, file), "utf8"));
  return { knowledge: parseKnowledgeBooklet(read("knowledge.json")), exams: parseExamBooklet(read("exams.json")) };
}

// The pairs of booklets per part: one for every part a parts.json lists, save those without booklets.
const partPairs = readdirSync(ROOT).flatMap((code) => {
  const manifest = join(ROOT, code, "parts.json");
  if (!existsSync(manifest)) return [];
  return parseBookletParts(JSON.parse(readFileSync(manifest, "utf8")))
    .parts.filter((part) => existsSync(join(ROOT, code, part.slug)))
    .map((part) => ({ code, part }));
});

function count(html: string, piece: string): number {
  return html.split(piece).length - 1;
}

function marksIn(lines: string[]): number {
  return lines.flatMap((line) => markedParts(line)).filter((part) => part.marked).length;
}

// A number that could not be worked out is drawn as one of these words. The booklet whose
// texts the page shows may use such a word itself (a lecture called "Limits at Infinity"),
// and then finding it proves nothing.
function strays(html: string, booklet: unknown): string[] {
  const written = JSON.stringify(booklet);
  return ["NaN", "undefined", "Infinity"].filter((word) => !written.includes(word) && html.includes(word));
}

it("finds the courses with booklets", () => {
  expect(courses.length).toBeGreaterThan(0);
});

it("parts a circle by lines from the centre only where there is more than one slice", () => {
  const slice = (sign: string, value: number) => ({ title: sign, sign, value, pencil: pencil(0) });
  // Two slices: two hatchings, the ring, and a line where each slice starts.
  expect(count(renderToStaticMarkup(<Pie label="Halves" slices={[slice("1", 5), slice("2", 5)]} />), "<path")).toBe(5);
  // All of it in one slice, beside one of nothing: its hatching and the ring.
  expect(count(renderToStaticMarkup(<Pie label="Whole" slices={[slice("1", 5), slice("2", 0)]} />), "<path")).toBe(2);
});

describe.each(courses)("%s", (code) => {
  const { knowledge, exams } = load(code);

  it(`${code}: draws the booklet of what to know`, () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} />);
    expect(strays(html, knowledge)).toEqual([]);
    expect(html).not.toMatch(/\[\[|\]\]/);
    // One circle diagram; a bar of lecture time per topic, and one of exam points with papers.
    expect(count(html, 'aria-label="Circle diagram')).toBe(1);
    const time = knowledge.basis.lectures > 0 ? "lecture time" : "course material";
    expect(count(html, `of the ${time}&quot;`) + count(html, `of the ${time}"`)).toBeGreaterThanOrEqual(
      knowledge.topics.length,
    );
    expect(count(html, "% of the exam points\"")).toBe(exams.available ? knowledge.topics.length : 0);
    // Every topic is there under its number, and the list of the diagram links to it.
    knowledge.topics.forEach((_, index) => {
      expect(html).toContain(`id="topic-${index + 1}"`);
      expect(html).toContain(`href="#topic-${index + 1}"`);
    });
    // What the file marks is what the page highlights: no more, no less.
    const lines = [
      ...knowledge.topics.flatMap((topic) => [...topic.know, ...topic.do, ...topic.pitfalls]),
      ...knowledge.prerequisites,
      ...knowledge.studyAdvice,
    ];
    expect(count(html, "<mark>")).toBe(marksIn(lines));
  });

  it(`${code}: draws the booklet of the exam`, () => {
    const html = renderToStaticMarkup(<SketchExam exams={exams} knowledge={knowledge} />);
    expect(strays(html, exams)).toEqual([]);
    expect(html).not.toMatch(/\[\[|\]\]/);
    // With past papers: the points per topic and per kind of question, each as a circle
    // and as bars, and the table of papers. Without: none of them.
    expect(count(html, 'aria-label="Circle diagram')).toBe(exams.available ? 2 : 0);
    expect(count(html, "% of the exam points\"")).toBe(exams.topicWeights.length + exams.questionTypes.length);
    expect(count(html, "<table")).toBe(exams.available ? 1 : 0);
    expect(count(html, 'role="rowheader"')).toBe(exams.basis.papers.length);
    expect(html).toContain(exams.available ? "the exam" : "the assessment");
    expect(count(html, "<mark>")).toBe(
      marksIn([...exams.recurring, ...exams.trends, ...exams.strategy, ...exams.pitfalls]),
    );
  });
});

// A course with no exams.json: the booklet of what to know behaves as without past papers,
// links to no other booklet, and says why there is none.
describe("a course with no exam booklet", () => {
  const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  const other = courses.map(load)[0];

  it("finds the courses without an exam booklet", () => {
    expect(without.length).toBeGreaterThan(0);
  });

  describe.each(without)("%s", (code) => {
    const knowledge = parseKnowledgeBooklet(JSON.parse(readFileSync(join(ROOT, code, "knowledge.json"), "utf8")));
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={null} />);

    it(`${code}: draws shares only, with no hours and no exam points`, () => {
      expect(strays(html, knowledge)).toEqual([]);
      expect(count(html, 'aria-label="Circle diagram')).toBe(1);
      expect(count(html, "% of the exam points\"")).toBe(0);
      expect(html).not.toMatch(/<span>about \d+ h<\/span>|, about \d+ hours? of study/);
      expect(text(html)).not.toContain("counts exam points");
    });

    it(`${code}: links to no other booklet and says why there is none`, () => {
      expect(html).not.toContain("/booklet/exams");
      expect(html).not.toMatch(/The (exam|assessment) booklet/);
      expect(text(html)).toContain(
        "There is no exam booklet for this course because no past papers were summarised",
      );
    });
  });

  it("keeps the link across and the old note where there is an exam booklet", () => {
    const { knowledge, exams } = other;
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} />);
    expect(html).toContain("/booklet/exams");
    expect(text(html)).not.toContain("no past papers were summarised");
  });
});

// The wording follows basis.lectures: a booklet counted from lectures talks of lectures, one
// counted from something else (tutorial sets, reader chapters) of course material.
describe("wording of the booklet of what to know", () => {
  const withLectures = courses.map(load).find((course) => course.knowledge.basis.lectures > 0 && course.exams.available);
  const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

  it("keeps the lecture wording where lectures were counted", () => {
    expect(withLectures).toBeDefined();
    const { knowledge, exams } = withLectures!;
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} />);
    const flat = text(html);
    expect(flat).toContain(`This booklet covers ${knowledge.basis.lectures} lecture`);
    expect(flat).toContain("of the lecture time");
    expect(flat).toContain("Lecture time");
    expect(html).toContain("<dt>Lectures</dt>");
    expect(flat).not.toContain("course material");
    expect(html).not.toContain("<dt>Material</dt>");
  });

  // The same booklet as if its shares had been counted from something else. Its own text
  // (summary, topics, basis) still names lectures; the page's words, in the text and in the
  // labels of the figures, must not.
  const withoutLectures = () => {
    const { knowledge } = withLectures!;
    return { ...knowledge, basis: { ...knowledge.basis, lectures: 0 } };
  };
  const lecture = /lecture (time|material)|taught sessions|covers \d+ lectures?|<dt>Lectures/i;

  it("says course material where basis.lectures is 0", () => {
    const { knowledge, exams } = withLectures!;
    const changed = withoutLectures();
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={changed} exams={exams} />);
    const flat = text(html);
    expect(flat).toContain(`This booklet covers ${knowledge.topics.length} topics`);
    expect(flat).not.toMatch(/covers \d+ lectures? in/);
    expect(flat).toContain("of the course material");
    expect(flat).toContain("Course material");
    expect(flat).toContain("its share of the course material");
    expect(html).toContain("<dt>Material</dt>");
    expect(html).not.toContain("<dt>Lectures</dt>");
    expect(flat).toContain(`, and counts exam points from`);
    expect(html).not.toMatch(lecture);
  });

  it("says course material without past papers too", () => {
    const { knowledge, exams } = withLectures!;
    const none = { ...exams, available: false };
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={withoutLectures()} exams={none} />);
    const flat = text(html);
    expect(flat).toContain(`This booklet covers ${knowledge.topics.length} topics.`);
    expect(flat).toContain("Where the course material goes");
    expect(flat).toContain("The circle shows each topic&#x27;s share of the course material.");
    expect(flat).toContain("the shares say how the material is divided");
    expect(html).not.toMatch(lecture);
  });
});

// Formulas in the text of a booklet: _ and ^ are drawn as a subscript and a superscript,
// in a line of a list, inside the highlighter, and in a text under a bar; text without them
// comes out as it did.
describe("formulas in the booklets", () => {
  const { knowledge, exams } = load(courses[0]);
  const topic = knowledge.topics[0];
  const knowing = {
    ...knowledge,
    topics: [
      {
        ...topic,
        know: ["The moment is M_0 and the load q L^2", "Taylor: [[the coefficient of x^n is f^(n)(0)/n!]]", "A plain line"],
      },
      ...knowledge.topics.slice(1),
    ],
  };

  it("draws a subscript and a superscript in a line of a list", () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowing} exams={exams} />);
    expect(html).toContain("The moment is M<sub>0</sub> and the load q L<sup>2</sup>");
    expect(html).not.toContain("M_0");
  });

  it("draws them inside a mark", () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowing} exams={exams} />);
    expect(html).toContain("<mark>the coefficient of x<sup>n</sup> is f<sup>(n)</sup>(0)/n!</mark>");
  });

  it("leaves text without _ or ^ as it was, and the attributes plain", () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowing} exams={exams} />);
    expect(html).toContain("<li>A plain line</li>");
    expect(html).not.toMatch(/(aria-label|title)="[^"]*<su[bp]>/);
  });

  it("draws them in an asks text and a description under a bar", () => {
    const withPapers = courses.map(load).find((course) => course.exams.available)!;
    const changed = {
      ...withPapers.exams,
      topicWeights: withPapers.exams.topicWeights.map((weight, index) =>
        index === 0 ? { ...weight, asks: "Find σ_max and e^{-x^2}" } : weight,
      ),
      questionTypes: withPapers.exams.questionTypes.map((type, index) =>
        index === 0 ? { ...type, description: "Use A^T and F_{A,y}" } : type,
      ),
    };
    const html = renderToStaticMarkup(<SketchExam exams={changed} knowledge={withPapers.knowledge} />);
    expect(html).toContain("Find σ<sub>max</sub> and e<sup>-x<sup>2</sup></sup>");
    expect(html).toContain("Use A<sup>T</sup> and F<sub>A,y</sub>");
  });

  it("draws nothing extra for text without them", () => {
    const plain = { ...knowledge, summary: "No formulas, just words: x and y." };
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={plain} exams={exams} />);
    expect(html).toContain("No formulas, just words: x and y.</p>");
  });
});

describe("booklets per part", () => {
  const pairs = partPairs.map(({ code, part }) => {
    const read = (file: string) => {
      const path = join(ROOT, code, part.slug, file);
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
    };
    const exams = read("exams.json");
    return {
      code,
      part,
      knowledge: parseKnowledgeBooklet(read("knowledge.json")),
      exams: exams && parseExamBooklet(exams),
    };
  });

  for (const { code, part, knowledge, exams } of pairs) {
    it(`${code}/${part.slug}: draws both booklets`, () => {
      expect(crossCheckPart(code, part, knowledge, exams)).toEqual([]);
      const first = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} part={part} />);
      expect(strays(first, knowledge)).toEqual([]);
      expect(first).toContain(part.name);
      if (exams) {
        expect(first).toContain(`href="/courses/${code}/booklet/exams/${part.slug}"`);
        const second = renderToStaticMarkup(<SketchExam exams={exams} knowledge={knowledge} part={part} />);
        expect(strays(second, exams)).toEqual([]);
        expect(second).toContain(`href="/courses/${code}/booklet/knowledge/${part.slug}"`);
      } else {
        expect(first).not.toContain("/booklet/exams");
      }
    });
  }

  // Without this, a parts.json the loop above cannot find would leave the checks empty.
  it("finds the parts of Calculus I", () => {
    expect(partPairs.filter(({ code }) => code === "WI1421LR").map(({ part }) => part.slug)).toEqual(["calculus-1a"]);
  });
});

// Whatever the content holds, the link across carries the part's slug (and none without one).
describe("the link across", () => {
  const { knowledge, exams } = load(courses[0]);
  const part = { slug: "part-a", name: "Part A" };

  it("carries the slug of the part in both booklets", () => {
    expect(renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} part={part} />)).toContain(
      `href="/courses/${knowledge.course}/booklet/exams/part-a"`,
    );
    expect(renderToStaticMarkup(<SketchExam exams={exams} knowledge={knowledge} part={part} />)).toContain(
      `href="/courses/${knowledge.course}/booklet/knowledge/part-a"`,
    );
  });

  it("is the course's own booklet without a part", () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} />);
    expect(html).toContain(`href="/courses/${knowledge.course}/booklet/exams"`);
  });
});

describe("the link back", () => {
  const { knowledge, exams } = load(courses[0]);
  const back = { href: `/courses/${knowledge.course}/part/general`, label: `${knowledge.course} · General` };

  it("leads to the given page, with its label, in both booklets", () => {
    for (const html of [
      renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} back={back} />),
      renderToStaticMarkup(<SketchExam exams={exams} knowledge={knowledge} back={back} />),
    ]) {
      expect(html).toContain(`<a href="${back.href}">← ${back.label}</a>`);
    }
  });

  it("leads to the course without one", () => {
    const html = renderToStaticMarkup(<SketchKnowledge knowledge={knowledge} exams={exams} />);
    expect(html).toContain(`<a href="/courses/${knowledge.course}">← ${knowledge.course}</a>`);
  });
});
