# Framework
How to run any infrastructure or system design round.

## How do you structure a system design interview?
Level: mid
> Spend the first 5–10 minutes on requirements and numbers, then draw a simple end-to-end design, then deep-dive where the interviewer points or where the risk is, and finish with failure modes, scaling, cost and what you'd do next. Narrate trade-offs; there's no single right answer.

1. **Requirements:** functional (what it does) and non-functional (scale, latency, availability, consistency, compliance, budget).
2. **Estimates:** requests per second, data size, growth; they drive the choices.
3. **High-level design:** clients → edge → services → data → async.
4. **Deep dives:** data model, scaling bottleneck, consistency, caching.
5. **Reliability:** single points of failure, multi-AZ/region, backups, degradation.
6. **Operations:** deploys, observability, security, cost.

### Red flags
- Drawing boxes before asking a single question.
- Naming technologies without explaining why.

## What back-of-the-envelope numbers should you know?
Level: mid
> One day is about 86,400 seconds (round to 100k), so 1 million requests a day is roughly 12 per second average with peaks 2–5× higher. Know latency orders of magnitude: memory ~100 ns, SSD read ~100 µs, same-region network round trip ~0.5–1 ms, cross-continent ~70–150 ms.

- Storage: 1 KB × 1 billion = 1 TB.
- A single PostgreSQL instance handles thousands to tens of thousands of simple queries per second; Redis ~100k ops/s per node.
- Always state assumptions.

## How do you think about trade-offs: consistency, availability, latency and cost?
Level: senior
> Under a network partition you choose between consistency and availability (CAP); without partitions you still trade latency against consistency (PACELC). Pick per use case: payments need strong consistency, feeds and counters can be eventually consistent. Every extra nine of availability costs more, so match it to business need.

- Sync replication = consistency + latency; async = speed + potential data loss (RPO > 0).
- Caching trades freshness for speed.
- Queues decouple and absorb spikes at the cost of async complexity.

## What patterns make systems resilient?
Level: senior
> Timeouts on every call, retries with exponential backoff and jitter (only for idempotent operations), circuit breakers, bulkheads to isolate resources, load shedding and rate limiting, graceful degradation (serve cached or partial results), idempotency keys, and redundancy across failure domains.

- Retry storms amplify outages: cap retries and use budgets.
- Health checks shouldn't cascade dependency failures.
- Static stability: keep working during a control-plane outage.
