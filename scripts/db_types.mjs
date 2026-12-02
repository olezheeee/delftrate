// Regenerates lib/supabase/database.types.ts from the linked (development) Supabase project.
// Run it with `npm run db:types`. The file is only replaced when the generator succeeds, so
// a failed run (not signed in, not linked, no network) leaves the old types in place.
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const target = join(root, "lib", "supabase", "database.types.ts");
const header = `// The shape of the database, for the Supabase clients.
//
// This file is replaced, not edited: after a migration is applied to the development
// project, run \`npm run db:types\` (see "The database" in SETUP.md) and commit the result.

`;

// The averages of these functions are null until a block has enough votes, and so are the
// ranks worked out from them. The generator cannot know that and types them as plain numbers
// (or a plain string, for an id), so they are corrected here.
const NULLABLE = {
  calendar_scores: ["score", "load", "teach"],
  course_ranks: ["professor_id", "score_rank", "score_of", "teach_rank", "teach_of", "lighter_load"],
  // The subject's rows have no professor.
  course_vote_distribution: ["professor_id"],
  course_subject_stats: ["difficulty", "exam_level", "interest"],
  course_professor_stats: ["engagement", "understanding", "approachability"],
  // The same rule per part of a course: null until the part has enough votes.
  course_part_stats: ["difficulty", "exam_level", "interest"],
  calendar_part_scores: ["score", "load", "teach"],
  // The rows of whole courses have no part.
  calendar_without_professor: ["part"],
  // Null on every row while the course has too few best lecturer votes in total.
  best_professor_counts: ["votes"],
  // One list of two logs: each kind leaves the other's columns empty, and the admin, course
  // or professor of a line may have been removed since.
  admin_change_log: [
    "changed_by_email",
    "course_id",
    "course_code",
    "professor_id",
    "professor_name",
    "criterion",
    "value",
    "old_count",
    "new_count",
    "hidden",
    "part_id",
    "part_name",
  ],
};

function fail(message) {
  console.error(`\n${message} lib/supabase/database.types.ts is unchanged.`);
  process.exit(1);
}

let types;
try {
  types = execSync("npx supabase gen types --remote --schema public", {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
} catch {
  fail("The types were not generated.");
}
if (!types.includes("export type Database")) fail("The generator returned no types.");

for (const [fn, columns] of Object.entries(NULLABLE)) {
  const block = new RegExp(`\\n {6}${fn}: \\{[\\s\\S]*?\\n {6}\\}`).exec(types);
  if (!block) fail(`The function ${fn} is missing from the generated types.`);
  let fixed = block[0];
  for (const column of columns) {
    // A plain type, or an enum such as Database["public"]["Enums"]["criterion"]. The whole
    // type must end the line, so " | null" is never put inside the enum's brackets.
    const line = new RegExp(`(\\n\\s+${column}: (?:number|string|boolean|Database(?:\\["\\w+"\\])+))(?=\\r?\\n)`);
    if (!line.test(fixed)) fail(`The column ${column} of ${fn} is not where it was expected.`);
    fixed = fixed.replace(line, "$1 | null");
  }
  types = types.replace(block[0], fixed);
}

writeFileSync(target, header + types);
console.log("Wrote lib/supabase/database.types.ts");
