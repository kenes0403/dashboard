# Linux
Processes, memory, disks, boot and the commands you reach for under pressure.

## What happens when you type a command and press Enter?
Level: mid
> The shell parses the line, expands variables and globs, finds the binary in PATH, then fork()s and the child execve()s it; the parent wait()s for the exit code. Builtins like cd run inside the shell itself.

1. **Parse:** tokenize, handle quotes, redirections (`>`, `2>&1`) and pipes.
2. **Expand:** variables, command substitution `$(...)`, globs (`*.log`), aliases.
3. **Resolve:** alias → function → builtin → search `$PATH` (cached in `hash`).
4. **fork + exec:** the child sets up file descriptors (redirects, pipes), then `execve()` replaces itself with the program. The kernel loads the ELF, the dynamic linker loads shared libraries.
5. **wait:** the parent collects the exit status (`$?`). Without `wait` you get zombies.

Pipes: each side is a separate process connected by a kernel pipe buffer; `set -o pipefail` makes the pipeline fail if any part fails.

### Follow-ups
- **Why is `cd` a builtin?** A child process can't change its parent's working directory.
- **What is a zombie process?** A finished child whose parent hasn't called wait(); it holds only a PID table entry. Fix the parent or kill it so init adopts and reaps.

### Red flags
- Not knowing the difference between a builtin and an external command.

## A server is slow. Walk me through your first 60 seconds.
Level: senior
> Check load and saturation of each resource in order: uptime for load, then CPU (top, mpstat), memory (free, vmstat), disk (iostat, df), network (ss, sar -n DEV), and recent errors (dmesg, journalctl). USE method: utilization, saturation, errors for every resource.

Commands in order (the Netflix "60 seconds" list):
- `uptime`: load average trend (1/5/15 min). Load counts runnable **and** uninterruptible (D state, usually I/O) tasks.
- `dmesg -T | tail`: OOM kills, disk errors, TCP drops.
- `vmstat 1`: `r` (run queue) > CPUs = CPU saturation; `si/so` = swapping; `wa` = I/O wait.
- `mpstat -P ALL 1`: one hot core = single-threaded bottleneck.
- `pidstat 1`: which process.
- `iostat -xz 1`: `%util`, `await`, `aqu-sz` per device.
- `free -m`: look at `available`, not `free`; page cache is reclaimable.
- `sar -n DEV,TCP,ETCP 1`: throughput, retransmits.
- `top` / `htop` to confirm.

Then narrow down: application logs, `strace -p` / `perf top` for a hot process, `ss -s` for connection counts.

### Follow-ups
- **Load is 40 on 8 cores but CPU is idle. What is it?** Tasks in D state, almost always blocked I/O (slow disk, NFS hang). Check `ps -eo state,pid,cmd | grep ^D` and iostat.
- **What does high `%steal` mean?** The hypervisor is giving your vCPU to someone else: noisy neighbour or burstable instance out of credits.

### Red flags
- Jumping straight to restarting the service without collecting evidence.
- Treating low `free` memory as a problem when it's page cache.

## Disk is full but `du` doesn't add up to what `df` shows. Why?
Level: mid
> A process still holds a deleted file open, so the space isn't released until the file descriptor is closed. Find it with `lsof +L1` (or `lsof | grep deleted`), then restart the process or truncate via /proc/PID/fd/N.

Other causes:
- **Inodes exhausted:** `df -i`; millions of tiny files (session files, mail queue). df shows free blocks but writes fail.
- **Mount hiding files:** data written to `/var/log` before a volume was mounted over it. Check with a bind mount of `/` elsewhere.
- **Reserved blocks:** ext4 reserves 5% for root (`tune2fs -m`).
- **Snapshots / overlay layers** (Docker `/var/lib/docker`) not counted where you look.

Safe fix for a huge deleted log: `: > /proc/<pid>/fd/<n>` truncates it without restarting. Long term: logrotate with `copytruncate` or a reload signal, and alert on disk at 80%.

### Follow-ups
- **What is an inode?** The on-disk metadata of a file (owner, mode, timestamps, block pointers); the filename lives in the directory entry, not the inode.

### Red flags
- `rm -rf` in a hurry on a production box without checking what holds the files.

## Explain Linux memory: RSS, page cache, swap and the OOM killer.
Level: mid
> RSS is physical memory a process uses; the page cache holds file data and is freed on demand, so "available" is the real number. When memory and swap run out, the OOM killer kills the process with the highest oom_score; in containers the cgroup limit triggers it per container.

- **Virtual vs resident:** VSZ is address space (can be huge, e.g. JVM); RSS is what's in RAM; PSS splits shared pages fairly.
- **Page cache:** reads and writes go through it; dirty pages are flushed by writeback. `free -m` "buff/cache" is mostly reclaimable.
- **Swap:** lets cold anonymous pages leave RAM. `vm.swappiness` controls preference. Kubernetes nodes historically disable swap.
- **Overcommit:** malloc succeeds lazily; memory is really allocated on first touch.
- **OOM:** `dmesg` shows "Out of memory: Killed process". Tune with `oom_score_adj`. In Kubernetes, exceeding the container memory limit means `OOMKilled` (exit 137).

### Follow-ups
- **Exit code 137?** 128 + 9: killed by SIGKILL, typically the OOM killer or a forced kill after the grace period.
- **How do you find a memory leak?** Track RSS over time (metrics), heap profiling for the runtime (pprof, jmap, tracemalloc), compare snapshots.

### Red flags
- Saying "Linux is using all my RAM, we need more" because of page cache.

## SIGTERM vs SIGKILL, and why it matters for graceful shutdown.
Level: mid
> SIGTERM (15) asks the process to exit and can be handled to finish in-flight work; SIGKILL (9) can't be caught and kills immediately. Orchestrators send SIGTERM, wait a grace period, then SIGKILL, so apps must handle SIGTERM to drain connections.

- Other signals: SIGHUP (reload config by convention), SIGINT (Ctrl-C), SIGCHLD, SIGSTOP/SIGCONT.
- **PID 1 problem in containers:** PID 1 ignores signals without an explicit handler, and a shell wrapper (`sh -c app`) doesn't forward them. Use the exec form `CMD ["app"]`, `exec` in entrypoint scripts, or `tini` / `--init`.
- Kubernetes: pod removed from endpoints and SIGTERM sent roughly in parallel, so add a short `preStop` sleep to avoid dropping requests, and set `terminationGracePeriodSeconds` above your drain time.

### Follow-ups
- **Why do some containers take exactly 30 s to stop?** They ignore SIGTERM (PID 1 issue), so Docker/Kubernetes waits the full grace period and SIGKILLs.

### Red flags
- Using `kill -9` as the default way to stop services.

## How does systemd manage a service? Show a unit file you'd write.
Level: mid
> systemd starts units in dependency order, supervises them, restarts on failure and captures logs in the journal. A unit defines ExecStart, user, restart policy, dependencies and resource limits.

```ini
[Unit]
Description=My API
After=network-online.target
Wants=network-online.target

[Service]
User=api
EnvironmentFile=/etc/api/env
ExecStart=/usr/local/bin/api --port 8080
Restart=on-failure
RestartSec=5
LimitNOFILE=65536
MemoryMax=1G
NoNewPrivileges=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
```

Useful commands: `systemctl status|restart|enable`, `systemctl daemon-reload` after editing, `journalctl -u api -f --since "10 min ago"`, `systemd-analyze blame` for boot time. Timers replace cron with logging and dependencies.

### Follow-ups
- **What does `Type=notify` change?** systemd waits for the service to signal readiness (sd_notify) before starting dependants.

### Red flags
- Running services as root without hardening options.

## Explain file permissions, setuid and capabilities.
Level: junior
> rwx bits for user, group and others (e.g. 750); directories need x to enter. setuid runs a binary as its owner (passwd), setgid on a directory makes new files inherit the group, the sticky bit on /tmp stops users deleting others' files. Capabilities split root's powers so a process can, say, bind port 80 without full root.

- `chmod 640 file`, `chown app:app`, `umask 027` for defaults.
- ACLs (`setfacl`) for finer control.
- Capabilities: `setcap cap_net_bind_service=+ep ./server`; in containers drop all and add only what's needed.
- SELinux/AppArmor add mandatory access control on top.

### Follow-ups
- **Why is setuid on a script dangerous?** Race conditions and environment manipulation; Linux ignores setuid on scripts for that reason.

## How do you troubleshoot "Too many open files"?
Level: mid
> The process hit its file descriptor limit (sockets count too). Check current usage in /proc/PID/fd and the limit in /proc/PID/limits, find whether it's a leak or real load, then raise LimitNOFILE in systemd (or ulimit) and fix leaked connections.

- `ls /proc/<pid>/fd | wc -l` vs `grep 'open files' /proc/<pid>/limits`.
- `lsof -p <pid>` to see what's open: thousands of sockets in CLOSE_WAIT means the app doesn't close connections.
- System-wide: `fs.file-max`, `/proc/sys/fs/file-nr`.
- `ulimit -n` only affects the shell; services need `LimitNOFILE=` or container `ulimits`.

### Red flags
- Raising the limit to a million without checking for a leak.
