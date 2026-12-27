/** Curated productivity notes shown on the Productivity page (markdown). */
export const PRODUCTIVITY_NOTES: { title: string; tag: string; body: string }[] = [
  {
    title: "How to use the focus timer",
    tag: "Focus",
    body: `- **30 min / 5 break**: admin, email, applications, small tasks. Good default when energy is low.
- **60 min / 10 break**: normal deep work: coding, studying, writing a resume.
- **90 min / 20 break**: one full ultradian cycle for hard problems (system design, labs). Do at most 2–3 per day.

Before you start, write **one concrete outcome** for the block ("finish the Terraform module for VPC"), not a topic. During the break, stand up and look away from screens; don't check messages.`,
  },
  {
    title: "Deep work blocks",
    tag: "Focus",
    body: `Protect 2–4 hours a day for work that needs full concentration.

- Same time every day (mornings are best for most people).
- Phone in another room, notifications off, one browser window.
- Keep a **distraction list** next to you: when an idea pops up, write it down and get back to work.
- Shallow work (messages, email) is batched into 1–2 fixed slots.`,
  },
  {
    title: "Time blocking",
    tag: "Planning",
    body: `Give every hour of the workday a job on the calendar the evening before.

1. Put fixed things in first (calls, interviews).
2. Add focus blocks for your top 1–3 tasks.
3. Leave 20–30% buffer: things always take longer.
4. When the plan breaks, don't abandon it: re-block the rest of the day in 2 minutes.`,
  },
  {
    title: "Eat the frog (MIT first)",
    tag: "Planning",
    body: `Pick the **Most Important Task** of the day: the one that moves your goal the most, often the one you want to avoid. Do it first, before email and chat. Everything after that is a bonus.

Rule of three: at most **3 MITs** per day. If everything is a priority, nothing is.`,
  },
  {
    title: "Eisenhower matrix",
    tag: "Priorities",
    body: `| | Urgent | Not urgent |
|---|---|---|
| **Important** | Do now | **Schedule** (where growth happens) |
| **Not important** | Delegate / batch | Drop |

Most valuable work (learning, networking, health, portfolio projects) sits in *important, not urgent*. Put it on the calendar or it never happens.`,
  },
  {
    title: "Two-minute rule",
    tag: "Habits",
    body: `- If a task takes **less than two minutes**, do it right away instead of writing it down.
- To start a new habit, scale it down to a two-minute version ("open the Kubernetes book and read one page"). Starting is the hard part; once you start you usually continue.`,
  },
  {
    title: "Weekly review (30 minutes, Sunday)",
    tag: "Planning",
    body: `1. Empty inboxes: notes, emails, browser tabs into tasks.
2. Look back: what got done, what didn't, why.
3. Check habits and metrics: what's slipping?
4. Look ahead: calendar for the next two weeks, deadlines, interviews.
5. Choose 3 outcomes for the week and block time for them.`,
  },
  {
    title: "Manage energy, not just time",
    tag: "Health",
    body: `- **Sleep** 7–9 hours at consistent times: the biggest single lever on focus.
- Move every 60–90 minutes; a 10-minute walk resets attention.
- Hardest work in your peak hours; admin in the afternoon dip.
- Water and daylight in the morning; caffeine not later than ~8 hours before bed.
- Track it: add *Sleep, h* and *Energy 1–5* on the Metrics page.`,
  },
  {
    title: "Beating procrastination",
    tag: "Habits",
    body: `- Make the first step absurdly small and specific ("open the job posting and read requirements").
- Set a timer for one 30-minute block; permission to stop after it.
- Remove friction for good habits (laptop open on the task) and add friction to bad ones (log out of social apps).
- Procrastination is often unclear next step or fear of the result: write the next physical action.`,
  },
  {
    title: "Job search daily routine",
    tag: "Career",
    body: `A sustainable rhythm beats bursts:

- **Morning (60 min):** find and apply to 3–5 strong matches with a tailored resume.
- **Outreach (30 min):** 2–3 messages to recruiters or hiring managers (see Interview prep → Recruiter & HM).
- **Prep (60–90 min):** one Interview prep topic (practice mode), or a hands-on lab.
- **Follow-ups (10 min):** put next steps and follow-up dates in the calendar.

Quality over volume: 5 targeted applications beat 30 generic ones.`,
  },
];
