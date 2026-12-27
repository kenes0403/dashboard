# AWS
IAM, networking, compute, storage, multi-account setup and cost.

## Explain IAM: users, roles, policies and how access is evaluated.
Level: mid
> Principals (roles, users) get permissions from identity policies; resources can have their own resource policies. Evaluation: an explicit Deny anywhere wins, then you need an Allow, and everything is also bounded by SCPs, permission boundaries and session policies. Humans and workloads should use roles with temporary credentials, not IAM users with keys.

- Humans: IAM Identity Center (SSO) into roles per account.
- Workloads: instance profiles, IRSA / EKS Pod Identity, Lambda execution roles; CI via OIDC federation.
- Least privilege: start narrow, use IAM Access Analyzer to generate policies from activity, conditions (`aws:SourceVpc`, tags).
- Cross-account: trust policy on the target role + `sts:AssumeRole` permission on the caller.

### Follow-ups
- **A role has an Allow but still gets AccessDenied. Why?** An SCP, permission boundary, resource policy deny, KMS key policy, or a condition not met. CloudTrail shows the denied call.

### Red flags
- Long-lived access keys in CI or on laptops.

## How would you design a multi-account AWS organization?
Level: senior
> AWS Organizations with Control Tower or a landing zone: separate accounts for security/log archive, shared networking, and workloads per environment (and often per team), grouped in OUs with SCP guardrails, SSO for access, centralized CloudTrail, Config and GuardDuty, and networking via Transit Gateway.

- Accounts are the strongest blast-radius and billing boundary.
- SCPs: deny leaving the org, disabling CloudTrail, unapproved regions, root user actions.
- Account vending automated (Account Factory for Terraform).
- Tagging policy for cost allocation.

## Design a highly available web application on AWS.
Level: mid
> Route 53 → CloudFront (static assets, WAF) → ALB across at least 2–3 AZs → stateless compute (ECS/EKS or an Auto Scaling group) in private subnets → RDS Multi-AZ or Aurora, ElastiCache, S3 for files. Health checks, autoscaling, backups and infrastructure as code. Add multi-region only if the business needs that RTO/RPO.

- Stateless app tier so any instance can die; sessions in Redis or tokens.
- Aurora: storage across 3 AZs, fast failover, read replicas; RDS Multi-AZ standby for failover.
- Secrets Manager for credentials; KMS encryption everywhere.
- Observability: CloudWatch/Prometheus, alarms on SLOs.

### Follow-ups
- **What changes for multi-region?** Data replication (Aurora Global Database, DynamoDB global tables), routing (Route 53 latency/failover), and the hard part: write conflicts and failover runbooks.

## EC2 vs ECS vs EKS vs Lambda: how do you choose?
Level: mid
> Lambda for event-driven, spiky, short tasks with no servers to manage; ECS (often Fargate) for simple container services with low ops overhead; EKS when you need the Kubernetes ecosystem, portability or many teams on a shared platform; EC2 for special needs (GPUs, licensing, full control). Weigh team skills and operational cost, not just features.

- Lambda limits: 15 min, cold starts, concurrency limits, cost at high steady load.
- EKS costs an engineering team to run well (upgrades, add-ons).

## How do you reduce an AWS bill?
Level: senior
> Get visibility first (Cost Explorer, CUR, tags per team), then hit the big levers: right-size and turn off idle resources, commit with Savings Plans for the steady baseline, spot for fault-tolerant workloads, storage lifecycle (S3 tiers, gp3, snapshot cleanup), and network costs (NAT gateway, cross-AZ, egress). Make it continuous with budgets and owner accountability.

- Typical quick wins: unattached EBS, old snapshots, idle load balancers, oversized RDS, dev environments running at night.
- gp2 → gp3 saves ~20% with better baseline performance.
- VPC endpoints for S3/ECR instead of NAT data processing.
- Graviton instances for better price/performance.
- Kubernetes: bin-packing, Karpenter consolidation, Kubecost per namespace.

### Follow-ups
- **Give a number.** Interviewers love "cut monthly spend by X% ($Y) in Z months": have yours ready.

## S3: storage classes, consistency and security.
Level: junior
> S3 is strongly consistent for reads after writes. Classes trade cost for access: Standard, Intelligent-Tiering, Standard-IA, Glacier tiers; lifecycle rules move or expire objects. Secure it with Block Public Access, bucket policies, encryption (SSE-S3 or KMS), versioning and access logs.

- Presigned URLs for temporary access.
- Replication (CRR/SRR) for DR or compliance; Object Lock for immutable backups.

## How do VPC peering, Transit Gateway and PrivateLink differ?
Level: senior
> Peering connects two VPCs directly and isn't transitive, so it doesn't scale beyond a few. Transit Gateway is a hub that routes between many VPCs and on-prem with route tables. PrivateLink exposes one service privately through an endpoint without full network connectivity, and works with overlapping CIDRs.

- TGW charges per attachment and per GB.
- PrivateLink is great for SaaS and shared internal services across accounts.

## How do you back up and restore critical data on AWS?
Level: mid
> Define RPO and RTO per system, use AWS Backup or native snapshots with retention policies, copy to another account and region, protect with Vault Lock against deletion, and test restores regularly; a backup you never restored is a hope, not a backup.

- RDS automated backups with point-in-time recovery; Aurora backtrack.
- Cross-account copies protect against compromised credentials.
- Restore drills on a schedule with measured RTO.
