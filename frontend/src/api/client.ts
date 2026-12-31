import createClient, { type Middleware } from "openapi-fetch";
import { toast } from "sonner";

import type { components, paths } from "./schema";

// Types are generated from the backend's OpenAPI: `npm run gen:api`
export const api = createClient<paths>({ baseUrl: "/api", credentials: "include" });

export class UnauthorizedError extends Error {}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Surface failed mutations as toasts; 401 is handled by the auth gate instead.
const errors: Middleware = {
  async onResponse({ request, response }) {
    // the PIN prompt shows its own errors
    const quiet = request.url.endsWith("/auth/switch");
    if (!response.ok && response.status !== 401 && request.method !== "GET" && !quiet) {
      const body = await response
        .clone()
        .json()
        .catch(() => null);
      const detail = typeof body?.detail === "string" ? body.detail : `Error ${response.status}`;
      toast.error(detail);
    }
  },
};
api.use(errors);

/** Unwrap an openapi-fetch result: throw on error, return data. */
export function unwrap<T>(res: { data?: T; error?: unknown; response: Response }): T {
  if (res.response.status === 401) throw new UnauthorizedError();
  if (res.error !== undefined || !res.response.ok) {
    const detail = (res.error as { detail?: unknown } | undefined)?.detail;
    throw new ApiError(
      res.response.status,
      typeof detail === "string" ? detail : `API ${res.response.status}`,
    );
  }
  return res.data as T;
}

export type S = components["schemas"];
export type Me = S["Me"];
export type Metric = S["MetricOut"];
export type MetricIn = S["MetricIn"];
export type MetricKind = S["MetricKind"];
export type Entry = S["EntryOut"];
export type Habit = S["HabitOut"];
export type HabitIn = S["HabitIn"];
export type HabitCheck = S["HabitCheckOut"];
export type HabitProgress = S["HabitProgress"];
export type Board = S["BoardOut"];
export type Project = S["BoardSummary"];
export type BoardIn = S["BoardIn"];
export type BoardPatch = S["BoardPatch"];
export type Todo = S["TodoOut"];
export type ApiToken = S["TokenOut"];
export type ApiTokenCreated = S["TokenCreated"];
export type BoardDetail = S["BoardDetail"];
export type Column = S["ColumnOut"];
export type Task = S["TaskOut"];
export type TaskPatch = S["TaskPatch"];
export type Today = S["TodayOut"];
export type TodayTask = S["TodayTask"];
export type Sprint = S["SprintDetail"];
export type CurrentSprint = S["CurrentOut"];
export type SprintTarget = S["PlanIn"]["target"];
export type SprintSummary = S["SprintSummary"];
export type SprintTask = S["SprintTask"];
export type GoogleStatus = S["GoogleStatus"];
export type PrepSection = S["SectionOut"];
export type PrepTopic = S["TopicOut"];
export type PrepQuestion = S["QuestionOut"];
export type PrepMark = NonNullable<S["QuestionOut"]["status"]>;
export type PrepLevel = NonNullable<S["QuestionOut"]["level"]>;
export type GCalendar = S["CalendarOut"];
export type GEvent = S["CalEventOut"];
export type GEventIn = S["CalEventIn"];
export type GEventPatch = S["CalEventPatch"];
export type Reminder = S["ReminderOut"];
export type ReminderIn = S["ReminderIn"];
export type AvailabilityPrefs = S["PrefsIO"];
export type Routine = S["RoutineOut"];
export type RoutineIn = S["RoutineIn"];
export type Availability = S["AvailabilityOut"];
export type SyncStatus = S["SyncStatus"];
export type PushConfig = S["PushConfig"];
export type PushPrefs = S["Prefs"];
export type Interview = S["ProcessOut"];
export type InterviewIn = S["ProcessIn"];
export type InterviewPatch = S["ProcessPatch"];
export type InterviewRound = S["RoundOut"];
export type Application = S["ApplicationOut"];
export type ApplicationIn = S["ApplicationIn"];
export type ApplicationPatch = S["ApplicationPatch"];
export type AppStatus = S["ApplicationOut"]["status"];
export type ImportResult = S["ImportOut"];
export type InterviewRoundIn = S["RoundIn"];
export type InterviewRoundPatch = S["RoundPatch"];
export type InterviewStage = S["ProcessOut"]["stage"];
export type InterviewOutcome = S["ProcessOut"]["outcome"];
export type RoundResult = S["RoundOut"]["result"];
export type LearningResource = S["ResourceOut"];
export type LearningResourceIn = S["ResourceIn"];
export type LearningResourcePatch = S["ResourcePatch"];
export type LearningStatus = S["ResourceOut"]["status"];
export type LearningKind = S["ResourceOut"]["kind"];
export type LearningUnit = S["ResourceOut"]["unit"];
export type EducationStats = S["EducationStats"];
export type LearningBulkIn = S["BulkIn"];

// finance
export type Expense = S["ExpenseOut"];
export type ExpenseIn = S["ExpenseIn"];
export type ExpensePatch = S["ExpensePatch"];
export type Recurring = S["RecurringOut"];
export type RecurringIn = S["RecurringIn"];
export type RecurringPatch = S["RecurringPatch"];
export type FinanceSummary = S["Summary"];
export type FxRate = S["RateOut"];
export type Currency = S["ExpenseOut"]["currency"];
export type SpendCategory = S["ExpenseOut"]["category"];
export type EntryKind = S["ExpenseOut"]["kind"];
export type RecurringPeriod = S["RecurringOut"]["period"];
export type CertBoard = S["CertBoard"];
export type Cert = S["CertOut"];
export type CertIn = S["CertIn"];
export type CertPatch = S["CertPatch"];
export type CertPath = S["PathOut"];
export type CertStep = S["StepOut"];
export type CertTemplate = S["TemplateOut"];
