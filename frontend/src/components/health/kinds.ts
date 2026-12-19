import { FlaskConical, Frown, NotebookPen, Stethoscope, Thermometer } from "lucide-react";

import type { HealthRecordKind } from "@/api/client";

/** `ends`: complaints and illnesses go on until marked as resolved. */
export const RECORD_KINDS: {
  value: HealthRecordKind;
  label: string;
  icon: typeof Frown;
  ends: boolean;
  placeholder: string;
}[] = [
  { value: "complaint", label: "Complaint", icon: Frown, ends: true, placeholder: "Headache" },
  { value: "illness", label: "Illness", icon: Thermometer, ends: true, placeholder: "Flu" },
  {
    value: "test",
    label: "Test result",
    icon: FlaskConical,
    ends: false,
    placeholder: "Blood test",
  },
  {
    value: "visit",
    label: "Doctor visit",
    icon: Stethoscope,
    ends: false,
    placeholder: "Dentist",
  },
  { value: "other", label: "Other", icon: NotebookPen, ends: false, placeholder: "Vaccination" },
];

export const recordKind = (k: HealthRecordKind) => RECORD_KINDS.find((x) => x.value === k)!;

export const ACTIVITIES = ["Gym", "Running", "Walking", "Football", "Swimming", "Cycling", "Yoga"];
