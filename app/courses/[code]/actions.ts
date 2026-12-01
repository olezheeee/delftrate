"use server";

import { refresh, updateTag } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { getViewAs } from "@/lib/auth/view-as";
import { SCORES_TAG } from "@/lib/calendar-scores";
import { bestVoteErrorMessage, parseRating, ratingErrorMessage, type PostResult } from "@/lib/rating";
import { TOTALS_TAG } from "@/lib/site-totals";
import { createClient } from "@/lib/supabase/server";

// Anyone can post to a Server Action, so the input is checked again here. The user comes
// from the session; the database decides the programme and whether each professor teaches
// the course.
export async function submitRating(input: unknown): Promise<PostResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, saved: [], notSaved: [], error: "Sign in to rate a course." };
  // "View as" is display only: nothing is saved for the student being looked at. If the view
  // cannot be read, nothing is saved either, and the action still answers with a result.
  let viewing: boolean;
  try {
    viewing = (await getViewAs()) !== null;
  } catch (error) {
    console.error("rating refused: the view could not be read", error);
    return { ok: false, saved: [], notSaved: [], error: "Your rating could not be saved. Try again in a moment." };
  }
  if (viewing) {
    return {
      ok: false,
      saved: [],
      notSaved: [],
      error: "You are viewing the site as another student. Stop viewing as in the admin panel to rate.",
    };
  }

  const parsed = parseRating(input);
  if (!parsed.ok) return { ok: false, saved: [], notSaved: [], error: parsed.error };
  const { courseId, subject, parts, lecturers, bestProfessorId } = parsed.data;

  const supabase = await createClient();
  const saved: string[] = [];
  let result: PostResult = { ok: true, saved };
  let outOfDate = false;
  let signedOut = false;

  // One call per lecturer, each a complete rating (the subject values, or those of every rated part, and
  // that lecturer's three), so no half vote can exist. The first error stops the rest.
  for (const [index, lecturer] of lecturers.entries()) {
    const lecturerValues = {
      p_engagement: lecturer.values.engagement,
      p_understanding: lecturer.values.understanding,
      p_approachability: lecturer.values.approachability,
    };
    // A course with parts is rated per part; parseRating sends no subject then.
    const { error } =
      parts.length > 0 || !subject
        ? await supabase.rpc("submit_part_rating", {
            p_course_id: courseId,
            p_professor_id: lecturer.professorId,
            p_part_ids: parts.map((part) => part.partId),
            p_difficulty: parts.map((part) => part.values.difficulty),
            p_exam_level: parts.map((part) => part.values.exam_level),
            p_interest: parts.map((part) => part.values.interest),
            ...lecturerValues,
          })
        : await supabase.rpc("submit_rating", {
            p_course_id: courseId,
            p_professor_id: lecturer.professorId,
            p_difficulty: subject.difficulty,
            p_exam_level: subject.exam_level,
            p_interest: subject.interest,
            ...lecturerValues,
          });
    if (error) {
      console.error("rating failed", { code: error.code, message: error.message });
      // The professor or part is gone, the course is now rated per part, or it is not the user's or
      // has not finished for them: the open page is out of date, and rendering it again shows the
      // lock. Not for "sign in" (also 42501): the page would send the user to the login page and
      // lose the sliders.
      // "has finished" also covers a part or lecturer that has not opened yet.
      outOfDate =
        error.code === "23503" ||
        (error.code === "22023" && /per part/i.test(error.message)) ||
        (error.code === "42501" && /own programme|own curriculum|has finished/i.test(error.message));
      signedOut = error.code === "42501" && !outOfDate;
      result = {
        ok: false,
        saved: [...saved],
        notSaved: lecturers.slice(index).map((l) => l.professorId),
        error: ratingErrorMessage(error),
      };
      break;
    }
    saved.push(lecturer.professorId);
    // The best lecturer is first. The vote is saved right after that rating, because the database
    // accepts a vote only for a lecturer the student has rated, and it should not wait on the
    // optional lecturers after it.
    if (index === 0 && bestProfessorId !== null) {
      const { error: voteError } = await supabase.rpc("set_best_professor", {
        p_course_id: courseId,
        p_professor_id: bestProfessorId,
      });
      if (voteError) {
        console.error("best lecturer vote failed", { code: voteError.code, message: voteError.message });
        // Out of date and signed out are judged as for a rating error above.
        outOfDate =
          voteError.code === "23503" ||
          (voteError.code === "22023" && /best lecturer vote/i.test(voteError.message)) ||
          (voteError.code === "42501" && /own programme|own curriculum|has finished/i.test(voteError.message));
        signedOut = voteError.code === "42501" && !outOfDate;
        result = {
          ok: false,
          saved: [...saved],
          notSaved: lecturers.slice(1).map((l) => l.professorId),
          error: bestVoteErrorMessage(voteError),
          bestNotSaved: true,
        };
        break;
      }
    }
  }

  // The calendar and the top bar read cached public numbers: expire them so they show the vote.
  if (saved.length > 0) {
    updateTag(SCORES_TAG);
    updateTag(TOTALS_TAG);
  }
  // The page is rendered per request, so a refresh shows the new vote counts and the saved values
  // in this round trip. Never after the session ran out midway: the page would send the student to
  // the login page and the message about what was saved would be lost with the sliders.
  if ((saved.length > 0 || outOfDate) && !signedOut) refresh();
  return result;
}
