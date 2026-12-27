# Troubleshooting scenarios
Live debugging rounds: think out loud, form hypotheses, test them.

## How should you approach a live troubleshooting round?
Level: mid
> Clarify the symptom and scope first (who, since when, what changed), state hypotheses out loud, check the cheapest and most likely ones first, use real commands and say what each result would tell you, and mitigate before you chase root cause. Interviewers grade the method as much as the answer.

1. **Clarify:** all users or some? one region? errors or slowness? when did it start? any deploy?
2. **Observe:** dashboards (RED), logs, recent changes.
3. **Hypothesize** and rank by likelihood and cost to check.
4. **Test** each with a specific command; narrate expected vs actual.
5. **Mitigate** (rollback, scale, failover), then root cause, then prevention.

### Red flags
- Silence while typing, or guessing fixes without evidence.

## Users report intermittent 502/504 errors from the load balancer. What do you check?
Level: senior
> 502 means the load balancer got a bad or no response from a target; 504 means the target didn't answer in time. Check which targets fail, target health and recent deploys, app logs for crashes or restarts, keep-alive timeouts mismatched between LB and app, pods terminating without graceful shutdown, and slow dependencies causing timeouts.

- **Classic cause:** app keep-alive timeout shorter than the LB idle timeout, so the app closes a connection the LB reuses → 502. Set app keep-alive longer than the LB's (ALB idle 60 s).
- Rolling deploys without preStop/readiness → 502 bursts during deploys.
- OOMKilled pods restarting.
- 504: upstream latency (DB locks, slow external API), LB timeout too short.
- Use LB access logs (target status code, response time) to correlate.

## Latency of an API jumped from 100 ms to 2 s at p99. Walk through it.
Level: senior
> Confirm with metrics which endpoints, instances and time it started, correlate with deploys, config or traffic changes, then follow the request path with traces to find the slow span: commonly the database (slow queries, locks, connection pool exhaustion), a downstream dependency, CPU throttling, GC pauses or noisy neighbours.

- Traces show where time goes; compare a slow and a fast trace.
- DB: slow query log, `pg_stat_activity` for locks, missing index after a data growth.
- App: thread/connection pool saturation (requests waiting for a connection).
- Kubernetes: CPU throttling from limits; node pressure.
- Mitigate: roll back, scale, shed load, add caching; then fix.

## A Kubernetes node is NotReady. What do you do?
Level: mid
> Check `kubectl describe node` conditions (MemoryPressure, DiskPressure, PIDPressure, network) and events, then on the node: kubelet and containerd status and logs, disk space, memory, and connectivity to the API server. Cordon and drain if it's unhealthy and let the autoscaler replace it; investigate the cause afterwards.

- `journalctl -u kubelet`, `systemctl status containerd`, `df -h`, `free -m`.
- Expired kubelet certificates, CNI plugin crash, IP exhaustion.
- With managed node groups, replacing is often faster than fixing.

## DNS resolution in the cluster is slow or failing randomly.
Level: senior
> Check CoreDNS health and resource usage, its logs and metrics (errors, latency), scale it or add NodeLocal DNSCache, look at `ndots:5` causing several lookups per external name, and the conntrack race on UDP that causes 5-second timeouts. Test from a debug pod with dig against CoreDNS directly.

- `kubectl -n kube-system logs deploy/coredns`, `coredns_dns_request_duration_seconds`.
- Fix ndots: FQDN with trailing dot or `dnsConfig.options ndots: 2`.
- Upstream resolver limits (AWS VPC resolver 1024 packets/s per ENI).

## The database CPU is at 100%. How do you handle it?
Level: mid
> Find what's running: top queries by total time (pg_stat_statements, Performance Insights), recent deploys introducing a bad query or missing index, connection spikes, or a batch job. Mitigate by killing runaway queries, scaling reads to replicas or pausing the job; fix with indexes, query changes, connection pooling, caching.

- `SELECT pid, now()-query_start, query FROM pg_stat_activity WHERE state='active' ORDER BY 2 DESC;`
- `EXPLAIN (ANALYZE, BUFFERS)` the top query.
- PgBouncer to stop connection storms.

## A deploy went out and error rate is rising. What do you do first?
Level: junior
> Roll back immediately to the last known good version (or turn off the feature flag), confirm the error rate recovers, then investigate the diff, logs and traces calmly. Mitigation before root cause.

- Know your rollback path before every deploy.
- If rollback isn't possible (DB migration), fix forward with a minimal change.
