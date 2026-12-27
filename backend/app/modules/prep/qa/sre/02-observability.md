# Observability
Metrics, logs, traces, Prometheus and alerting that people trust.

## Monitoring vs observability, and the three pillars.
Level: mid
> Monitoring checks known failure conditions with dashboards and alerts; observability is being able to ask new questions about unknown failures from the telemetry you emit. Metrics show what and how much, logs show detailed events, traces show where time goes across services; correlate them with shared IDs.

- Metrics: cheap, aggregated, good for alerting and trends.
- Logs: structured JSON with request and trace IDs; sample or drop noisy debug logs.
- Traces: OpenTelemetry instrumentation, sampling (head or tail).
- Profiles are often called the fourth pillar (continuous profiling).

## RED and USE methods.
Level: mid
> RED for services: Rate, Errors, Duration of requests. USE for resources: Utilization, Saturation, Errors for CPU, memory, disks, network. RED tells you users are hurting; USE helps find which resource is the cause. Google's four golden signals add saturation to RED.

- Dashboards: one per service with RED on top, dependencies below, then resources.

## How does Prometheus work, and what are its limits?
Level: mid
> Prometheus scrapes metrics over HTTP from targets found via service discovery, stores them as time series in a local TSDB, evaluates recording and alerting rules, and sends alerts to Alertmanager, which deduplicates, groups, silences and routes them. Limits: single-node storage and retention, and high cardinality; scale with Thanos, Mimir or VictoriaMetrics.

- Types: counter (use `rate()`), gauge, histogram (`histogram_quantile`), summary.
- Cardinality explodes with labels like user ID or full URL: never label by unbounded values.
- Pull model; Pushgateway only for batch jobs.

```promql
sum(rate(http_requests_total{status=~"5.."}[5m]))
  / sum(rate(http_requests_total[5m]))
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

### Follow-ups
- **Why can't you average p99s across instances?** Percentiles don't aggregate; aggregate the histogram buckets first, then compute the quantile.

### Red flags
- Adding `user_id` as a metric label.

## What makes a good alert?
Level: senior
> Every page must be urgent, actionable and tied to user impact, with a runbook link and enough context to start. Alert on symptoms (SLO burn, error rate) rather than causes (CPU high); send non-urgent signals to tickets or dashboards. Review alerts regularly and delete ones nobody acts on.

- Measure: pages per week, % actionable, time to acknowledge.
- Group and deduplicate in Alertmanager; inhibit downstream alerts during upstream outages.
- Every alert has an owner.

### Follow-ups
- **On-call gets 50 pages a week. What do you do?** Categorize them, remove or downgrade non-actionable ones, fix the top recurring causes, move to SLO-based alerts; track the trend and report it.

## How would you design logging for a fleet of services?
Level: mid
> Structured JSON logs to stdout, collected by an agent (Fluent Bit, Vector, OpenTelemetry Collector), enriched with Kubernetes metadata, shipped to a backend (Loki, Elasticsearch/OpenSearch, CloudWatch, Datadog) with retention tiers, correlation via trace IDs, PII scrubbing, and cost controls like sampling and dropping debug logs in production.

- Loki indexes only labels: cheap, but keep labels low-cardinality.
- Hot vs cold retention (S3) for compliance.

## How do you implement distributed tracing?
Level: mid
> Instrument services with OpenTelemetry SDKs (auto-instrumentation where possible), propagate context through W3C traceparent headers across HTTP, gRPC and queues, send spans to an OTel Collector, sample sensibly (tail sampling keeps errors and slow traces), and store in Tempo, Jaeger or a vendor. Link traces from logs and metrics exemplars.

- Context propagation through async queues is the common gap.
- Trace-based SLIs per endpoint.
