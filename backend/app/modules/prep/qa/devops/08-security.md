# Security
Identity, secrets, network security, compliance and incident handling.

## How do you manage secrets across the company?
Level: senior
> One source of truth (Vault or a cloud secret manager), workloads authenticate with their identity (IAM roles, Kubernetes service accounts) to fetch secrets at runtime, short-lived or dynamic credentials where possible, automatic rotation, audit logging, and secret scanning to catch leaks in code.

- Dynamic DB credentials from Vault expire automatically.
- Kubernetes: External Secrets Operator or CSI driver; encryption at rest for etcd.
- CI: OIDC to cloud, no static keys.
- Leak response: revoke and rotate first, then investigate access logs.

### Follow-ups
- **A developer pushed an AWS key to a public repo. What do you do?** Deactivate the key immediately, check CloudTrail for its use, rotate anything it could reach, remove it from history, add push protection. Assume it was scraped within minutes.

### Red flags
- "We delete the commit" as the fix for a leaked key.

## What does least privilege mean in practice?
Level: mid
> Every human and workload gets only the permissions needed for its job, for the time needed: role-based access via SSO, just-in-time elevation for production, scoped IAM policies, namespace-level RBAC, network policies, and regular access reviews removing unused permissions.

- Use access analyzers and "last accessed" data to trim policies.
- Break-glass accounts with alerts when used.

## How do you secure network traffic inside a cluster or VPC?
Level: mid
> Default-deny network policies with explicit allows between services, private subnets for workloads, security groups scoped by source groups instead of wide CIDRs, mTLS between services (service mesh), WAF at the edge, and egress control so compromised pods can't reach anywhere.

- Zero trust: authenticate every request, don't trust the network location.
- VPC flow logs and DNS logs for detection.

## How do you approach vulnerability management for containers and hosts?
Level: mid
> Scan continuously (images in CI and in the registry, running workloads, hosts), prioritize by severity, exploitability and exposure rather than raw counts, patch base images automatically, set remediation SLAs, and track the metric over time.

- Immutable infrastructure: rebuild and redeploy instead of patching in place.
- Use minimal base images to reduce the CVE surface.
- KEV (known exploited) list first.

## What would you do in the first hour of a suspected security breach?
Level: senior
> Follow the incident process: declare, bring in security, preserve evidence (snapshots, logs) before changing things, contain (isolate instances, revoke credentials, block IPs), assess scope with CloudTrail and logs, communicate through the right channels, then eradicate and recover. Don't tip off an attacker by noisy actions before scope is known if security advises.

- Keep forensic copies; don't just terminate the instance.
- Legal/compliance timelines for notification.
- Postmortem with systemic fixes.

## How do you prepare infrastructure for a SOC 2 audit?
Level: senior
> Map controls to evidence and automate collection: SSO and MFA everywhere, access reviews, change management via PRs and CI, encryption at rest and in transit, logging and monitoring, backups with restore tests, vulnerability management, and incident response procedures. Tools like Vanta or Drata pull evidence from cloud APIs.

- Policies must match what you actually do.
- Infrastructure as code makes change evidence easy.
