# SLOs & error budgets
How reliability is defined, measured and traded against speed.

## SLI vs SLO vs SLA.
Level: junior
> An SLI is a measured indicator of user experience (e.g. share of requests under 300 ms). An SLO is the internal target for it over a window (99.9% over 28 days). An SLA is the external contract with penalties, set looser than the SLO so you have margin.

- Good SLIs are ratios of good events to valid events: availability, latency, freshness, correctness.
- Measure as close to the user as possible (load balancer or synthetic), not CPU.

### Follow-ups
- **How much downtime is 99.9% per month?** About 43 minutes; 99.99% is about 4.3 minutes; 99.95% about 22 minutes.

### Red flags
- Using CPU or memory usage as an SLI.

## How do you choose SLOs for a new service?
Level: senior
> Start from user journeys and what users actually notice, pick a few SLIs per journey (availability and latency first), look at historical performance to set an achievable target, agree it with product and stakeholders, and iterate. A target that's never at risk or always breached is wrong.

- Don't promise more than dependencies provide: a service can't be more available than a critical dependency without redundancy.
- Different SLOs per tier (checkout vs reporting).
- Document SLOs, owners and what happens when the budget is spent.

## What is an error budget and how do you use it?
Level: senior
> The error budget is 100% minus the SLO: the amount of unreliability you're allowed. While budget remains, teams ship fast; when it's burning or spent, the policy shifts work to reliability (freeze risky launches, fix top causes). It turns reliability vs velocity into a shared, data-driven decision.

- Error budget policy agreed in advance with product leadership.
- Budget spent by planned work (migrations) is fine if intentional.
- Review budgets in weekly ops reviews.

### Follow-ups
- **What if product refuses to freeze features?** Escalate with data: incidents, customer impact, cost; the policy needs executive sponsorship to work.

## How do you alert on SLOs? Explain burn-rate alerts.
Level: senior
> Alert on how fast the error budget is being consumed, not on every error spike. Multi-window, multi-burn-rate alerts page when burn is high over both a long and short window (e.g. 14.4× over 1 h and 5 min, which spends 2% of a 30-day budget in an hour) and open a ticket for slow burns (e.g. 1× over 3 days).

- Fewer, more meaningful pages; alerts tied to user impact.
- The short window makes the alert reset quickly once fixed.
- Tools: Sloth, Pyrra, OpenSLO, Grafana SLO, Datadog SLOs.

### Red flags
- Paging on "error rate > 1% for 1 minute".

## What is toil and how do you reduce it?
Level: mid
> Toil is manual, repetitive, automatable work that scales with load and has no lasting value: manual deploys, restarting services, handling routine tickets. Measure it, cap it (Google aims for under 50% of SRE time), and remove the biggest sources with automation, self-service and fixing root causes.

- Track interrupt tickets by category to find the top sources.
- Self-service platforms (templates, golden paths) remove request toil.
