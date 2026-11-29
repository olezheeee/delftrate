"use client";

// A design trial (Pack 21) on AE2111-I: six variations of the face, one per criterion, tagged A to F
// (A Classic, B Blob, C Line, D Row, E Fill, F Gloss). The one Oleg picks replaces the dial later.
import type { PROFESSOR_CRITERIA, SUBJECT_CRITERIA } from "@/lib/course-sheet";
import { BlobFaceSlider } from "./BlobFaceSlider";
import { FaceSlider } from "./FaceSlider";
import { FillFaceSlider } from "./FillFaceSlider";
import { GlossFaceSlider } from "./GlossFaceSlider";
import { LineFaceSlider } from "./LineFaceSlider";
import { RowFaceSlider } from "./RowFaceSlider";
import type { SliderProps } from "./useRatingGesture";

export type CriterionKey =
  | (typeof SUBJECT_CRITERIA)[number]["key"]
  | (typeof PROFESSOR_CRITERIA)[number]["key"];

export function TrialSlider({ criterion, ...props }: SliderProps & { criterion: CriterionKey }) {
  switch (criterion) {
    case "difficulty":
      return <FaceSlider {...props} />;
    case "exam_level":
      return <BlobFaceSlider {...props} />;
    case "interest":
      return <LineFaceSlider {...props} />;
    case "engagement":
      return <RowFaceSlider {...props} />;
    case "understanding":
      return <FillFaceSlider {...props} />;
    case "approachability":
      return <GlossFaceSlider {...props} />;
    default: {
      const unreachable: never = criterion;
      return unreachable;
    }
  }
}
