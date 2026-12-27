# Containers & Docker
How containers really work, images, builds and runtime security.

## What is a container under the hood?
Level: mid
> A container is a normal Linux process isolated with namespaces (what it can see: PID, network, mount, UTS, IPC, user) and limited with cgroups (what it can use: CPU, memory, I/O), running on a layered filesystem (overlayfs). It shares the host kernel, unlike a VM.

- **Namespaces:** own PID 1, own network stack and interfaces, own mount table, hostname.
- **cgroups v2:** `memory.max`, `cpu.max`; Kubernetes requests/limits map onto these.
- **overlayfs:** read-only image layers plus a writable top layer; writes are copy-on-write and lost when the container is removed.
- **Security layers:** capabilities dropped, seccomp syscall filter, AppArmor/SELinux, optional user namespaces.
- Runtime stack: Docker/containerd → runc (OCI) creates the process.

### Follow-ups
- **Container vs VM?** VMs virtualize hardware and run their own kernel (stronger isolation, slower start). Containers share the kernel; for untrusted workloads use gVisor, Kata or Firecracker.
- **Can you run a Windows container on a Linux host?** No, the kernel is shared.

### Red flags
- Calling containers "lightweight VMs" without mentioning the shared kernel.

## How do you write a small, fast, secure Dockerfile?
Level: mid
> Multi-stage build so build tools don't ship, a minimal pinned base (distroless, slim or alpine with care), copy dependency manifests before source to use layer caching, run as non-root, no secrets in layers, and one process per container with an exec-form entrypoint.

```dockerfile
FROM golang:1.23 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /app ./cmd/api

FROM gcr.io/distroless/static:nonroot
COPY --from=build /app /app
USER nonroot
ENTRYPOINT ["/app"]
```

- Order layers from least to most frequently changing.
- `.dockerignore` (`.git`, `node_modules`, secrets).
- BuildKit secrets (`--mount=type=secret`) for private package tokens; cache mounts for package managers.
- Pin base images by digest; scan with Trivy/Grype; generate an SBOM.

### Follow-ups
- **Why is my image 1.5 GB?** Build toolchain in the final stage, apt caches not cleaned in the same layer, copying the whole repo. Check with `docker history` or `dive`.

### Red flags
- `ENV API_KEY=...` or `COPY .env` in a Dockerfile.

## CMD vs ENTRYPOINT, and shell form vs exec form.
Level: junior
> ENTRYPOINT is the executable; CMD gives default arguments that `docker run` can override. Exec form (`["app","--flag"]`) runs the binary as PID 1 and receives signals; shell form (`app --flag`) wraps it in `/bin/sh -c`, which doesn't forward SIGTERM.

- Pattern: `ENTRYPOINT ["/entrypoint.sh"]` + `CMD ["serve"]`; the script ends with `exec "$@"`.
- Kubernetes `command` overrides ENTRYPOINT, `args` overrides CMD.

## How do you handle persistent data and configuration for containers?
Level: mid
> Containers are ephemeral, so state goes to volumes (named volumes, bind mounts, or PersistentVolumes in Kubernetes) or better to managed services. Configuration comes from environment variables or mounted files, and secrets from a secret manager, never baked into the image.

- Same image across environments (build once, promote); only config differs.
- 12-factor config; mounted config files can reload without restart.
- Databases in containers are fine with proper storage, but for production prefer managed (RDS) unless you have operators and expertise.

## What are the main container security risks and how do you mitigate them?
Level: senior
> Vulnerable images, running as root or privileged, leaked secrets, overly broad host access, and untrusted images in the supply chain. Mitigate with minimal scanned images, non-root with dropped capabilities and read-only root filesystem, no privileged or host mounts, signed images and admission policies, and runtime detection.

- Pod `securityContext`: `runAsNonRoot`, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, `capabilities: drop: [ALL]`, seccomp `RuntimeDefault`.
- Never mount `/var/run/docker.sock` into workloads: it's root on the host.
- Supply chain: pinned digests, Cosign signatures, SBOMs, admission control (Kyverno/Gatekeeper) to block unsigned or `:latest` images.
- Runtime: Falco/eBPF tools to detect shells spawned in containers.

### Follow-ups
- **How do you handle CVEs found in a base image?** Triage by severity and reachability, rebuild on patched bases automatically (Renovate/Dependabot), and set SLAs per severity.

### Red flags
- `privileged: true` as the fix for a permission error.

## Your container works locally but fails in production. What do you check?
Level: mid
> Differences in environment: config and secrets, CPU architecture (arm64 vs amd64), resource limits causing OOM or throttling, file permissions under a non-root user, read-only filesystem, network access and DNS, and the image tag actually deployed.

- `docker inspect` / `kubectl describe` for the real image digest, env and limits.
- Logs and exit code (`kubectl logs --previous`).
- Multi-arch builds with `docker buildx --platform linux/amd64,linux/arm64`.
- Reproduce with the same limits locally: `docker run --memory 512m --cpus 0.5 --read-only --user 1000`.
