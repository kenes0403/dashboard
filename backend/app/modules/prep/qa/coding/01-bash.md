# Bash & shell
Small tasks you may be asked to write live, and the habits that make scripts safe.

## How do you make a Bash script safe and robust?
Level: mid
> Start with `set -euo pipefail`, quote every variable, use `[[ ]]` for tests, `local` in functions, `trap` for cleanup, `mktemp` for temp files, check required commands and arguments up front, and run ShellCheck. If it grows past ~100 lines or needs data structures, switch to Python.

```bash
#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
command -v jq >/dev/null || { echo "jq required" >&2; exit 1; }
[[ $# -eq 1 ]] || { echo "usage: $0 <file>" >&2; exit 2; }
```

### Follow-ups
- **What does `pipefail` change?** The pipeline's exit status is the last non-zero one, so `curl ... | jq` fails if curl fails.

## Find the top 10 IP addresses in an access log.
Level: junior
> `awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -10`. Explain each stage, and mention that for huge files awk with an associative array avoids the first sort.

```bash
awk '{c[$1]++} END {for (ip in c) print c[ip], ip}' access.log | sort -rn | head -10
```

- Variants: count 5xx per endpoint: `awk '$9 ~ /^5/ {print $7}' access.log | sort | uniq -c | sort -rn | head`.
- Last hour only: filter by timestamp, or `journalctl --since "1 hour ago"`.

## Find and delete files older than 7 days, safely.
Level: junior
> `find /var/log/app -type f -name '*.log' -mtime +7 -print` first to check, then `-delete`. Scope the path and pattern tightly, and use `-print0 | xargs -0` if passing to another command so spaces in names don't break it.

## Write a script that checks a list of URLs and reports which are down.
Level: mid
> Loop over the URLs with curl using a timeout, capture the status code, report non-2xx/3xx, run checks in parallel with xargs -P for speed, and exit non-zero if anything failed so it works in cron or CI.

```bash
check() {
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1" || echo 000)
  [[ $code =~ ^[23] ]] || echo "DOWN $code $1"
}
export -f check
xargs -P 8 -I{} bash -c 'check "$@"' _ {} < urls.txt | tee down.txt
[[ ! -s down.txt ]]
```

## Useful one-liners interviewers like.
Level: junior
> Know `grep -rn`, `awk` field extraction, `sed -i` substitution, `xargs`, `jq` for JSON, `ss -ltnp` for listening ports, `lsof -i :8080`, `tail -F`, `watch`, and `journalctl -u`. Explain flags as you type.

```bash
kubectl get pods -A -o json | jq -r '.items[] | select(.status.phase!="Running") | .metadata.namespace+"/"+.metadata.name'
sed -i 's/old/new/g' config.yaml
```
