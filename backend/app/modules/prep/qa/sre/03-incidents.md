# Incidents & on-call
Running incidents, postmortems and a healthy on-call rotation.

## Walk me through how you run a major incident.
Level: senior
> Declare it early and set a severity, assign roles (incident commander, ops/tech lead, communications), open a channel and status updates on a fixed cadence, focus first on mitigation (rollback, failover, scale, feature flag off) rather than root cause, keep a timeline, and after recovery run a blameless postmortem with tracked action items.

1. **Detect & declare:** alert or report → on-call acknowledges → SEV level by user impact.
2. **Roles:** IC coordinates and decides, doesn't debug; tech lead drives investigation; comms updates stakeholders and status page every 15–30 min.
3. **Mitigate:** what changed recently? Roll back first, debug later.
4. **Stabilize & verify** with SLI dashboards.
5. **Resolve, then postmortem** within a few days.

### Follow-ups
- **The fix is unclear and leadership keeps asking for ETAs. What do you do?** Give honest, time-boxed updates ("next update at 14:30; we're testing a rollback"), shield responders, and keep one voice for communication.

### Red flags
- Debugging root cause for an hour while users are down and a rollback was available.

## What makes a good postmortem?
Level: senior
> Blameless and focused on systems: clear impact (users, duration, money), a timeline, contributing factors rather than a single root cause, what went well and badly in the response, and a small set of prioritized action items with owners and dates that are actually tracked to completion. Share it widely.

- Ask "how did the system allow this?" not "who did this?".
- Five whys can help but avoid stopping at "human error".
- Track repeat incidents to verify the fixes worked.

## How do you design a healthy on-call rotation?
Level: mid
> Enough people (at least 6–8 for a weekly primary/secondary rotation), clear escalation, runbooks for every alert, low page volume (aim for under 2 incidents per shift), handoffs with notes, compensation or time off after bad nights, and regular review of alerts to cut noise. On-call should feel sustainable.

- Follow-the-sun if teams span time zones.
- Shadow shifts for onboarding.
- Track pages per shift and sleep interruptions as health metrics.

## How do you reduce MTTR?
Level: senior
> Detect faster with SLO alerts and synthetic checks, diagnose faster with good dashboards, traces and runbooks, mitigate faster with one-click rollback, feature flags and automated failover, and practice through game days. Also reduce change risk with canaries so incidents are smaller.

- Correlate deploys and config changes on dashboards (annotations).
- Chaos engineering to find weak spots before customers do.

## Tell me about chaos engineering. How would you start?
Level: mid
> Chaos engineering tests resilience by injecting controlled failures and checking a hypothesis about steady state. Start small in staging with a clear hypothesis (losing one AZ keeps checkout SLO), limit blast radius, have an abort button, then graduate to production game days.

- Tools: AWS FIS, Chaos Mesh, Litmus, Gremlin.
- Start with known weak points: dependency timeouts, node loss, DNS failure.
