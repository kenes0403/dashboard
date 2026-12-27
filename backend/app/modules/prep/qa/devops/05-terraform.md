# Terraform & IaC
State, modules, workflows and running Terraform safely in a team.

## What is Terraform state, and how do you manage it in a team?
Level: mid
> State maps your configuration to real resource IDs and stores attributes so Terraform can compute a diff. In a team it lives in a remote backend (S3 with locking, Terraform Cloud), encrypted, versioned, with restricted access, because it contains secrets and losing or corrupting it is painful.

- S3 backend with native lockfile (`use_lockfile = true`) or DynamoDB locking in older setups; bucket versioning for recovery.
- Split state by blast radius: per environment and per component (network, cluster, apps), not one giant state.
- Read other stacks via `terraform_remote_state` or better, data sources / SSM parameters to reduce coupling.
- State commands: `state mv`, `state rm`, `import` blocks, `moved` blocks for refactors.

### Follow-ups
- **Two engineers run apply at the same time. What happens?** With locking, the second waits or fails. Without it, state can be corrupted: that's why locking is mandatory.
- **State contains a secret. What do you do?** Treat state as sensitive: encrypt, restrict, avoid writing secrets via Terraform when possible (let the secret manager generate them).

### Red flags
- Local state or state committed to Git for shared infrastructure.

## How do you structure Terraform for multiple environments and teams?
Level: senior
> Reusable, versioned modules for building blocks, thin root configurations per environment and component that call them, separate state per root, and environment differences expressed as variables, not copy-paste. Promote module versions from dev to prod through CI.

```
modules/          # vpc, eks, rds... versioned (git tags or registry)
live/
  dev/network  dev/eks  dev/apps
  prod/network prod/eks prod/apps
```

- Workspaces suit identical copies; separate directories (or Terragrunt/Terramate) are clearer for real environments with different accounts.
- Pin provider and module versions; upgrade deliberately.
- Keep modules opinionated with safe defaults (encryption, tagging) and few required inputs.

### Follow-ups
- **Workspaces or directories?** Directories when environments live in different accounts with different backends and permissions; workspaces for ephemeral or truly identical stacks.

## What does a safe Terraform workflow in CI/CD look like?
Level: senior
> On pull request: fmt, validate, tflint, security scan (Checkov, tfsec/Trivy), and a plan posted to the PR. A human reviews the plan, merge triggers apply of exactly that plan with short-lived OIDC credentials, per environment with approvals for prod. Detect drift on a schedule.

- Tools: Atlantis, Terraform Cloud, Spacelift, or GitHub Actions with saved plan artifacts.
- Policy as code: OPA/Conftest or Sentinel (no public S3, required tags, allowed instance types).
- Cost estimate on PR with Infracost.
- Least-privilege apply roles per environment; no long-lived keys in CI.

### Red flags
- Engineers applying from laptops to production.

## What is drift and how do you handle it?
Level: mid
> Drift is when real infrastructure differs from code, usually from console changes or other tools. Detect it with scheduled `terraform plan` runs that alert on changes, then either codify the change or revert it, and prevent it with read-only console access and SCPs.

- `terraform plan -refresh-only` shows drift without proposing changes to resources.
- `lifecycle { ignore_changes = [...] }` for fields managed elsewhere (e.g. autoscaling desired count).

## How do you import existing resources or refactor without destroying them?
Level: mid
> Use `import` blocks (Terraform 1.5+) to bring existing resources under management, generating config with `-generate-config-out`, and `moved` blocks to rename or move resources into modules so the plan shows a move instead of destroy and create. Always read the plan for any replacement.

```hcl
import { to = aws_s3_bucket.logs  id = "company-logs" }
moved  { from = aws_instance.web  to = module.web.aws_instance.this }
```

- `prevent_destroy` on critical resources (databases, state buckets).
- `create_before_destroy` for resources that must not have downtime.

### Red flags
- Applying a plan that says "must be replaced" on a database without noticing.

## count vs for_each, and dynamic blocks.
Level: junior
> `count` creates N indexed copies, so removing one from the middle shifts indexes and recreates others; `for_each` keys resources by a map or set, so changes are stable. Prefer `for_each` for collections. `dynamic` blocks generate repeated nested blocks like ingress rules.

```hcl
resource "aws_iam_user" "u" {
  for_each = toset(var.users)
  name     = each.key
}
```

## Terraform vs CloudFormation vs Pulumi vs Crossplane.
Level: mid
> Terraform is multi-cloud with a huge provider ecosystem and explicit state; CloudFormation is AWS-native with managed state and drift detection but AWS-only; Pulumi uses general-purpose languages; Crossplane manages cloud resources as Kubernetes objects with continuous reconciliation. Pick based on team skills, multi-cloud needs and whether you want GitOps-style reconciliation.

- OpenTofu is the open-source Terraform fork with compatible syntax.
- CDK/CDKTF generate CloudFormation/Terraform from code.

### Follow-ups
- **What would you choose for a new platform team?** A reasoned answer: usually Terraform/OpenTofu for cloud foundations plus GitOps (Argo CD) for in-cluster resources, and why.
