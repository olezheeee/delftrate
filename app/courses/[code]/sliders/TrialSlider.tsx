"use client";

// A design trial (Pack 21) on AE2111-I: the letter says which style is which (A bar, B face,
// C meter, D knob, E tape, F stepper). The chosen one replaces the dial later for all six criteria.
import type { PROFESSOR_CRITERIA, SUBJECT_CRITERIA } from "@/lib/course-sheet";
import { BarSlider } from "./BarSlider";
import { FaceSlider } from "./FaceSlider";
import { KnobSlider } from "./KnobSlider";
import { MeterSlider } from "./MeterSlider";
import { StepperSlider } from "./StepperSlider";
import { TapeSlider } from "./TapeSlider";
import type { SliderProps } from "./useRatingGesture";

export type CriterionKey =
  | (typeof SUBJECT_CRITERIA)[number]["key"]
  | (typeof PROFESSOR_CRITERIA)[number]["key"];

export function TrialSlider({ criterion, ...props }: SliderProps & { criterion: CriterionKey }) {
  switch (criterion) {
    case "difficulty":
      return <BarSlider {...props} />;
    case "exam_level":
      return <FaceSlider {...props} />;
    case "interest":
      return <MeterSlider {...props} />;
    case "engagement":
      return <KnobSlider {...props} />;
    case "understanding":
      return <TapeSlider {...props} />;
    case "approachability":
      return <StepperSlider {...props} />;
    default: {
      const unreachable: never = criterion;
      return unreachable;
    }
  }
}
