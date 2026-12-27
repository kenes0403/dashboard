# Scenarios
Common infrastructure design prompts with a solid answer outline.

## Design a CI/CD platform for 200 engineers and 100 microservices.
Level: senior
> Golden-path templates so every service gets the same pipeline (build, test, scan, sign, push), autoscaling runners, a shared artifact registry, GitOps deployment with Argo CD to multiple clusters, progressive delivery with automated rollback, and self-service onboarding. Measure DORA metrics and treat the platform as a product.

- Reusable workflows/templates versioned centrally; teams opt into upgrades.
- Runners: Kubernetes-based autoscaling (actions-runner-controller), spot, caches near the registry.
- Promotion: dev → staging → prod by PR; prod gated by tests and SLO checks.
- Security: OIDC, signed images, policy admission.
- Developer portal (Backstage) for scaffolding and ownership.

### Follow-ups
- **How do you roll out a breaking change to the shared pipeline?** Version it, announce, migrate early adopters, provide automation (PRs via Renovate), set a deprecation date.

## Design a multi-tenant Kubernetes platform for many teams.
Level: senior
> Namespace per team or app with RBAC, ResourceQuotas and LimitRanges, default-deny network policies, policy enforcement (Kyverno/Gatekeeper) for security baselines, shared ingress and observability, GitOps-managed tenancy, cost allocation per namespace, and separate clusters where isolation requirements (compliance, noisy workloads) demand it.

- Soft multi-tenancy (namespaces) vs hard (clusters or vClusters).
- Self-service namespace creation through a portal or PR.
- Platform upgrades decoupled from teams with clear support windows.

## Design monitoring and alerting for a fleet of 500 services.
Level: senior
> OpenTelemetry for instrumentation, Prometheus-compatible metrics scaled with Mimir/Thanos or a vendor, Loki/OpenSearch for logs, Tempo/Jaeger for traces, Grafana for dashboards, SLO-based alerts routed by ownership metadata, standard dashboards generated per service, and cost controls on cardinality and log volume.

- Service catalog drives alert routing (team, escalation).
- Recording rules to keep queries fast.
- Meta-monitoring: who watches the watchers (dead man's switch).

## Design a highly available, disaster-recoverable setup for a critical service.
Level: senior
> Start from RTO and RPO. Multi-AZ for everyday failures; for regional disasters choose backup-and-restore, pilot light, warm standby or active-active based on the RTO/RPO and budget. Replicate data across regions, keep infrastructure as code to rebuild, automate failover where safe, and run DR drills.

- Backup & restore: hours RTO, cheapest.
- Pilot light / warm standby: minutes to an hour.
- Active-active: seconds, but needs conflict handling and is expensive.
- DNS failover with health checks; watch DNS TTLs and client caching.

## Design a URL shortener (or any simple service) and run it in production.
Level: mid
> Clarify scale (writes vs reads, ~100:1 read-heavy), generate short codes with base62 IDs or hashing with collision checks, store mappings in a key-value store (DynamoDB) or Postgres with an index, cache hot codes in Redis/CDN, serve redirects from stateless services behind a load balancer, and add rate limiting, analytics via async events, and monitoring.

- 301 vs 302 affects caching and analytics.
- Analytics through a queue (Kinesis/Kafka) so redirects stay fast.

## Design a system to run scheduled jobs reliably across many machines.
Level: mid
> A central scheduler storing job definitions and run state in a durable database, a queue to dispatch work to workers, leader election so only one scheduler fires each job, idempotent jobs with retries and timeouts, visibility (history, alerts on failures and missed runs), and concurrency limits.

- Kubernetes CronJobs for simple cases: `concurrencyPolicy: Forbid`, `startingDeadlineSeconds`.
- Workflow engines (Argo Workflows, Temporal, Airflow) for dependencies.
