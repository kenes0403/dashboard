# Kubernetes
Architecture, workloads, scheduling, networking, storage and operating clusters.

## Walk me through what happens when you run `kubectl apply -f deployment.yaml`.
Level: mid
> kubectl sends the object to the API server, which authenticates, authorizes, runs admission and stores it in etcd. The Deployment controller creates a ReplicaSet, which creates Pods; the scheduler binds each Pod to a node; the kubelet there starts containers through containerd, CNI wires networking, and once readiness passes the Pod joins the Service endpoints.

1. **API server:** authn → RBAC → mutating admission → schema validation → validating admission (Kyverno, Gatekeeper) → etcd.
2. **Controllers** (controller-manager) reconcile: Deployment → ReplicaSet → Pods.
3. **Scheduler:** filters nodes (resources, taints, affinity, topology spread), scores them, binds.
4. **kubelet:** pulls images, starts containers via CRI, sets up network (CNI) and volumes (CSI), runs probes.
5. **EndpointSlices** update; kube-proxy or eBPF routes Service traffic to ready pods.

Everything is a reconciliation loop driving actual state toward desired state.

### Follow-ups
- **What happens if etcd loses quorum?** The API becomes read-only/unavailable: no new scheduling or changes, but running pods keep running. Restore quorum or restore from snapshot.
- **What if the scheduler is down?** Existing pods are fine; new pods stay Pending.

### Red flags
- Saying kubectl talks to nodes or the kubelet directly.

## A pod is Pending, CrashLoopBackOff or ImagePullBackOff. How do you debug each?
Level: mid
> Start with `kubectl describe pod` and its Events. Pending is a scheduling problem (resources, taints, affinity, unbound PVC). ImagePullBackOff is the image name, tag, registry auth or rate limits. CrashLoopBackOff means the app starts and exits: read `kubectl logs --previous` and the exit code.

- **Pending:** "Insufficient cpu/memory" (requests too large, autoscaler can't add nodes), taints without tolerations, node affinity, PVC in the wrong AZ, pod IP exhaustion.
- **ImagePullBackOff:** typo, missing tag, private registry without `imagePullSecrets` or node/IRSA permissions to ECR, wrong architecture.
- **CrashLoopBackOff:** exit 137 = OOMKilled (raise limit or fix leak), exit 1 = app error (missing config, can't reach DB), liveness probe killing a slow starter (add `startupProbe`).
- **Running but not Ready:** readiness probe failing → no traffic.
- Distroless images: `kubectl debug -it pod/x --image=busybox --target=app`.

### Follow-ups
- **What's the backoff timing?** Restarts back off exponentially 10 s, 20 s, 40 s… up to 5 minutes.

## Liveness vs readiness vs startup probes.
Level: mid
> Readiness decides if a pod gets traffic; failing removes it from endpoints without restarting. Liveness decides if the container should be restarted; failing kills it. Startup protects slow-starting apps by disabling the other probes until it passes.

- Readiness should check the pod can serve (and maybe critical local dependencies), and fail during shutdown.
- Liveness should be cheap and only detect a stuck process. Never check downstream dependencies in liveness: a database outage would restart every pod and cause a cascading failure.
- Tune `periodSeconds`, `failureThreshold`, `timeoutSeconds`.

### Red flags
- Same endpoint for liveness and readiness that pings the database.

## Requests, limits, QoS classes and CPU throttling.
Level: senior
> Requests are what the scheduler reserves; limits are enforced by cgroups. Exceeding a memory limit gets the container OOMKilled; exceeding a CPU limit throttles it, which shows up as latency. QoS is Guaranteed (requests = limits), Burstable or BestEffort, and decides eviction order under node pressure.

- Common practice: memory requests = limits (memory isn't compressible); CPU requests from real usage, and often no CPU limit for latency-sensitive services, relying on requests for fair share.
- Detect throttling: `container_cpu_cfs_throttled_periods_total / container_cpu_cfs_periods_total`.
- Right-sizing: VPA in recommendation mode, Goldilocks, or Kubecost; review p95 usage over 2+ weeks.
- `LimitRange` and `ResourceQuota` per namespace to stop unbounded requests.

### Follow-ups
- **How would you right-size requests across 100 services?** Collect usage percentiles, generate recommendations, roll out in batches with dashboards for throttling and OOMs, and make it continuous rather than one-off.

## How do Services, Ingress and the Gateway API fit together?
Level: mid
> A Service gives a stable virtual IP and DNS name for pods selected by labels (ClusterIP, NodePort, LoadBalancer, headless). Ingress, or the newer Gateway API, defines L7 routing rules from hosts and paths to Services and is implemented by a controller such as NGINX, Envoy or the AWS Load Balancer Controller.

- kube-proxy (iptables/IPVS) or eBPF (Cilium) implements Service load balancing on each node.
- A Service with no endpoints: selector labels don't match, or pods aren't Ready.
- On EKS, ALB with target-type `ip` sends traffic straight to pod IPs.
- Gateway API separates roles: infra teams own Gateways, app teams own HTTPRoutes.

### Follow-ups
- **What is a headless Service for?** DNS returns individual pod IPs: StatefulSets and client-side load balancing.

## How do you do zero-downtime deployments in Kubernetes?
Level: senior
> RollingUpdate with maxUnavailable 0 and a sensible maxSurge, correct readiness probes, graceful shutdown (handle SIGTERM, preStop sleep for endpoint propagation), PodDisruptionBudgets, multiple replicas spread across zones, and backward-compatible database migrations. For risky changes use canary or blue-green with automated analysis.

- Shutdown order matters: pod marked Terminating → removed from endpoints (eventually) while SIGTERM is sent, so a 5–10 s `preStop` sleep avoids 502s.
- `terminationGracePeriodSeconds` > drain time.
- Topology spread constraints / anti-affinity so one node or AZ loss doesn't take all replicas.
- Progressive delivery: Argo Rollouts or Flagger with metric-based rollback.
- DB changes: expand/contract (add column, deploy, backfill, switch, remove later).

### Red flags
- "We just do rolling updates" without probes or graceful shutdown.

## How do you upgrade a production Kubernetes cluster?
Level: senior
> One minor version at a time: read the changelog and deprecated APIs, upgrade a staging cluster first, upgrade the control plane, then add-ons (CNI, CoreDNS, kube-proxy, CSI, ingress), then node groups by surge or blue-green node pools, respecting PDBs. Monitor and keep a rollback plan for nodes.

- Find deprecated APIs with `kubent` or `pluto`; fix manifests and Helm charts before upgrading.
- Control plane can't be downgraded on EKS: test first.
- Nodes: new node group with the new AMI, cordon and drain old nodes, watch for PDBs blocking drains.
- Many teams prefer blue-green clusters for major changes, shifting traffic with DNS or the load balancer.
- Keep a cadence: EKS versions have ~14 months of standard support.

### Follow-ups
- **A drain is stuck. Why?** A PDB with `minAvailable` equal to replicas, pods without controllers, or local storage. Fix the PDB or scale up first.

## How do you manage secrets in Kubernetes?
Level: mid
> Kubernetes Secrets are only base64 in etcd, so enable encryption at rest with KMS, limit access via RBAC, and keep the source of truth in a secret manager (AWS Secrets Manager, Vault) synced by External Secrets Operator or mounted with the Secrets Store CSI driver. Never commit plain secrets to Git; use SOPS or Sealed Secrets if they must live in Git.

- Pods access cloud APIs with workload identity (IRSA / EKS Pod Identity), not static keys.
- Rotation: secret manager rotates, ESO refreshes, apps reload or roll.
- Audit who read secrets via API audit logs.

### Red flags
- "Secrets are encrypted because they're base64."

## Explain RBAC in Kubernetes.
Level: mid
> Roles (namespaced) and ClusterRoles grant verbs on resources; RoleBindings and ClusterRoleBindings attach them to users, groups or ServiceAccounts. Grant least privilege per namespace and keep cluster-admin for break-glass.

- `kubectl auth can-i create deployments --as system:serviceaccount:app:deployer -n app`.
- Map cloud identities to groups (EKS access entries, aws-auth historically; OIDC for SSO).
- Watch dangerous permissions: `create pods` (can mount any secret in the namespace), `escalate`, `bind`, `impersonate`, wildcard verbs.

## How do you scale workloads and clusters?
Level: mid
> HPA scales pod replicas on CPU, memory or custom metrics; KEDA scales on events like queue length. VPA adjusts requests. Cluster Autoscaler or Karpenter add nodes when pods are Pending and remove underused ones.

- HPA needs requests set (utilization is % of requests) and metrics-server or Prometheus Adapter.
- Karpenter picks instance types per pending pods, supports spot with consolidation; set disruption budgets.
- Scale-up latency: node boot plus image pull, so keep headroom (overprovisioning pause pods) for spiky traffic.
- Don't use HPA and VPA on the same CPU metric.
