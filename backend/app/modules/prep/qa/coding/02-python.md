# Python for DevOps
Typical automation tasks and how to write them cleanly under time pressure.

## How do you approach a live coding task in a DevOps interview?
Level: mid
> Restate the task and ask about input format, size and edge cases, write a simple correct version first, talk while you code, test with a small example, then improve (performance, error handling). Readable code with clear names beats clever code.

- Use the standard library: `collections.Counter`, `defaultdict`, `json`, `re`, `pathlib`, `subprocess.run(check=True)`, `concurrent.futures`.
- Mention what you'd add for production: logging, retries, tests, CLI with argparse.

## Parse a log file and return the top N error messages.
Level: junior
> Read the file line by line (don't load it all for big files), match errors with a regex, normalize variable parts (IDs, numbers) so similar errors group together, count with Counter and return `most_common(n)`.

```python
import re
from collections import Counter


def top_errors(path: str, n: int = 5) -> list[tuple[str, int]]:
    pat = re.compile(r"ERROR\s+(.*)")
    counts: Counter[str] = Counter()
    with open(path) as f:
        for line in f:
            if m := pat.search(line):
                msg = re.sub(r"\d+", "<n>", m.group(1).strip())
                counts[msg] += 1
    return counts.most_common(n)
```

## Call an API with retries and exponential backoff.
Level: mid
> Retry only on transient errors (timeouts, 429, 5xx), with exponential backoff and jitter, a cap on attempts, a timeout on each request, and respect Retry-After. Don't retry non-idempotent requests blindly.

```python
import random, time
import requests


def get_with_retry(url: str, attempts: int = 5) -> requests.Response:
    for i in range(attempts):
        try:
            r = requests.get(url, timeout=5)
            if r.status_code < 500 and r.status_code != 429:
                return r
        except requests.RequestException:
            pass
        if i == attempts - 1:
            break
        time.sleep(min(30, 2**i) + random.random())
    raise RuntimeError(f"{url} failed after {attempts} attempts")
```

## Find unused or untagged AWS resources with boto3.
Level: mid
> Use boto3 paginators, loop over regions, filter (e.g. EBS volumes with status `available`, instances missing an `owner` tag), print or export a report, and run in dry-run mode before any deletion. Mention credentials via a role and rate limits.

```python
import boto3


def unattached_volumes(region: str) -> list[str]:
    ec2 = boto3.client("ec2", region_name=region)
    pages = ec2.get_paginator("describe_volumes").paginate(
        Filters=[{"Name": "status", "Values": ["available"]}]
    )
    return [v["VolumeId"] for p in pages for v in p["Volumes"]]
```

## Run commands on many hosts in parallel and collect results.
Level: mid
> Use a thread pool (I/O-bound work) with a limit on concurrency, a timeout per host, capture stdout, stderr and exit codes, and summarize failures. In real life, prefer Ansible or SSM Run Command, but show you can write it.

```python
import subprocess
from concurrent.futures import ThreadPoolExecutor


def run(host: str) -> tuple[str, int, str]:
    p = subprocess.run(["ssh", host, "uptime"], capture_output=True, text=True, timeout=10)
    return host, p.returncode, p.stdout.strip() or p.stderr.strip()


with ThreadPoolExecutor(max_workers=20) as pool:
    for host, code, out in pool.map(run, hosts):
        print(f"{'OK ' if code == 0 else 'ERR'} {host}: {out}")
```
