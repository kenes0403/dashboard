# CI/CD & GitOps
Pipelines, release strategies, GitOps and developer experience.

## Design a CI/CD pipeline for a microservice from commit to production.
Level: senior
> On every PR: build, unit tests, lint, security scans (SAST, dependencies, image), and a preview or ephemeral environment if useful. On merge: build the image once, tag it with the commit SHA, sign it, push, deploy to staging automatically, run integration and smoke tests, then promote the same artifact to production progressively (canary) with automated rollback on SLO metrics.

- Build once, deploy many: never rebuild per environment.
- Fast feedback: target under 10 minutes for PR checks; cache dependencies and layers, parallelize tests.
- Config per environment outside the image (Helm values, Kustomize overlays).
- Deployment via GitOps: CI updates the image tag in a config repo, Argo CD syncs.
- Measure DORA: deployment frequency, lead time, change failure rate, time to restore.

### Follow-ups
- **How do you handle database migrations in the pipeline?** Separate, backward-compatible (expand/contract) migrations run before the deploy, never destructive changes in the same release.
- **A flaky test blocks releases. What do you do?** Quarantine with an owner and a ticket, track flake rate, fix root causes; never just retry forever.

### Red flags
- Different artifacts per environment, manual production deploys with SSH.

## What is GitOps and why use it?
Level: mid
> Git is the single source of truth for desired state, and an in-cluster agent (Argo CD, Flux) continuously pulls and reconciles the cluster to match it. You get audit history, review via PRs, easy rollback with git revert, drift correction, and no cluster credentials in CI.

- Pull model: the cluster reaches out to Git; CI never needs kubeconfig.
- App-of-apps or ApplicationSets to manage many clusters and services.
- Secrets via External Secrets or SOPS, not plain in Git.
- Promotion between environments by PR (image tag bump) — tools like Kargo or Renovate automate it.

### Follow-ups
- **Someone runs kubectl edit in prod. What happens?** Argo CD shows OutOfSync and, with self-heal on, reverts it.

## Blue-green vs canary vs rolling vs feature flags.
Level: mid
> Rolling replaces instances gradually; blue-green runs a full new copy and switches traffic at once, with instant rollback; canary shifts a small percentage of traffic and expands while metrics stay healthy; feature flags decouple deploying code from releasing features to users. Canary plus flags gives the safest frequent releases.

- Blue-green doubles capacity temporarily and needs compatible databases.
- Canary needs good metrics and automated analysis (Argo Rollouts, Flagger).
- Flags need hygiene: owners and expiry, or they become tech debt.

## How do you secure a CI/CD pipeline and the software supply chain?
Level: senior
> Short-lived OIDC credentials instead of stored keys, least-privilege per job, protected branches and required reviews, pinned actions and dependencies, isolated runners, scanning (SAST, SCA, secrets, images), signed artifacts with provenance (Cosign, SLSA), and admission policies that only allow signed images in production.

- GitHub Actions: pin third-party actions by SHA, `permissions:` minimal per workflow, never run untrusted PR code with secrets (`pull_request_target` pitfalls).
- Secret scanning with push protection.
- SBOM per image; vulnerability SLAs.

### Red flags
- Admin cloud keys stored as a CI secret used by every job.

## Your builds take 40 minutes. How do you speed them up?
Level: mid
> Measure where time goes first, then cache dependencies and Docker layers, parallelize and shard tests, run only what changed in a monorepo, use bigger or warm runners, and move slow end-to-end suites off the critical path.

- Docker: BuildKit cache to registry (`--cache-to type=registry`), order layers well.
- Test impact analysis, split by timing data.
- Remote build cache (Bazel, Gradle, Turborepo, Nx).
- Self-hosted autoscaling runners (actions-runner-controller) close to the registry.

## How do you manage Helm charts and Kubernetes manifests across environments?
Level: mid
> A base chart or Kustomize base with per-environment values or overlays, versioned charts, linting and template tests in CI, rendering diffs on PRs, and GitOps applying them. Keep environment differences small and explicit.

- `helm template` + kubeconform for schema validation; `helm diff` or Argo CD diff on PRs.
- Avoid huge `values.yaml` with logic; prefer simple, opinionated library charts.
