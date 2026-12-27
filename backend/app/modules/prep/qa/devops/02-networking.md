# Networking
DNS, TCP, TLS, HTTP, load balancing and how to debug connectivity.

## What happens when you open https://example.com in a browser?
Level: mid
> DNS resolves the name, the browser opens a TCP connection (or QUIC for HTTP/3), does a TLS handshake verifying the certificate, sends the HTTP request, and the response goes back through load balancers and proxies. Know each layer well enough to say where things break.

1. **DNS:** browser cache → OS resolver (`/etc/hosts`, nsswitch) → recursive resolver → root → TLD → authoritative server; TTLs cache each step.
2. **TCP:** SYN, SYN-ACK, ACK (1 RTT).
3. **TLS 1.3:** ClientHello with SNI and key share → ServerHello, certificate, Finished (1 RTT); the client validates the chain against trusted CAs, hostname and expiry.
4. **HTTP:** request with Host header; HTTP/2 multiplexes streams over one connection.
5. **Infra path:** CDN → cloud load balancer → ingress/reverse proxy → service → app → database/cache.
6. **Render:** HTML, then more requests for assets.

### Follow-ups
- **Where would you look if it's slow?** Break down timing: `curl -w "%{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer}\n"`; browser devtools waterfall.
- **What is SNI?** The hostname sent in ClientHello so one IP can serve many certificates.

### Red flags
- Skipping DNS or TLS entirely, or mixing up the order.

## A service can't reach another service. How do you debug it layer by layer?
Level: senior
> Go bottom-up and test, don't guess: does the name resolve (dig), is there a route, does TCP connect (nc/curl), is TLS valid, does the app answer? Then check firewalls, security groups, NACLs, network policies and the target's listening address.

- **DNS:** `dig +short svc.example.internal`, check `/etc/resolv.conf`, search domains, `ndots` in Kubernetes.
- **Routing:** `ip route get <ip>`, `traceroute -T -p 443`, `mtr`.
- **TCP:** `nc -vz host 443` or `curl -v`. *Connection refused* = host reachable, nothing listening (or REJECT rule). *Timeout* = packet dropped: firewall, SG, NACL, wrong route.
- **Listening:** on the target `ss -ltnp`: bound to `127.0.0.1` instead of `0.0.0.0` is a classic.
- **TLS:** `openssl s_client -connect host:443 -servername host`.
- **Capture:** `tcpdump -ni any host <ip> and port 443` on both ends to see where packets stop.
- **Cloud/K8s:** security groups (stateful), NACLs (stateless, need ephemeral ports back), NetworkPolicies, service selectors with no endpoints.

### Follow-ups
- **Refused vs timeout: what does each tell you?** Refused means a RST came back, so the network path works. Timeout means silence, usually a drop.

### Red flags
- Changing firewall rules randomly before finding which layer fails.

## Explain the TCP handshake, TIME_WAIT and CLOSE_WAIT.
Level: mid
> Three-way handshake SYN, SYN-ACK, ACK opens a connection; FIN/ACK from both sides closes it. TIME_WAIT is held by the side that closed first for 2×MSL so late packets don't corrupt new connections; many CLOSE_WAIT sockets mean your app received FIN but never closed its socket, which is a bug.

- Lots of **TIME_WAIT** on a client making many short connections → ephemeral port exhaustion. Fix with connection pooling/keep-alive; `net.ipv4.tcp_tw_reuse` helps outbound.
- **SYN backlog** full under load → drops; `somaxconn`, `tcp_max_syn_backlog`.
- **Retransmits** (`ss -ti`, `netstat -s`) indicate loss or congestion.
- Flow control (window) vs congestion control (cwnd; BBR, CUBIC).

### Follow-ups
- **UDP vs TCP?** UDP has no handshake, ordering or retransmission: used for DNS, video, QUIC (which builds reliability on top).

## How does DNS work and what are common record types?
Level: junior
> Resolvers walk root → TLD → authoritative servers and cache answers for the TTL. A/AAAA map names to IPv4/IPv6, CNAME aliases one name to another, MX for mail, TXT for verification and SPF, NS delegates a zone, SRV for service discovery, and cloud ALIAS records allow apex aliases.

- **TTL strategy:** lower TTL a day before a migration so cutover is fast.
- A CNAME can't exist at the zone apex; Route 53 ALIAS solves this.
- Negative caching: an NXDOMAIN is cached too (SOA minimum).
- Kubernetes: CoreDNS, `svc.namespace.svc.cluster.local`; `ndots:5` causes extra lookups for external names (add a trailing dot or lower ndots).

### Follow-ups
- **"It's always DNS": give a real example.** Stale cache after a migration, split-horizon returning private IPs, CoreDNS overloaded or conntrack races causing 5 s delays.

## L4 vs L7 load balancing. When do you use each?
Level: mid
> L4 balances TCP/UDP connections by IP and port: fast, protocol-agnostic, can preserve client IP (AWS NLB). L7 understands HTTP: routing by host/path, header rewrites, TLS termination, retries, auth, WAF (AWS ALB, Envoy, NGINX). Use L7 for HTTP apps, L4 for non-HTTP or extreme throughput.

- Algorithms: round robin, least connections, consistent hashing (sticky by key), EWMA latency.
- Health checks remove bad targets; set thresholds to avoid flapping.
- gRPC and HTTP/2 need L7 balancing per request, otherwise one long connection pins a backend.
- Connection draining / deregistration delay for zero-downtime deploys.

### Follow-ups
- **How do you keep the client IP behind a load balancer?** `X-Forwarded-For` at L7, Proxy Protocol or IP preservation at L4.

## Explain subnets, CIDR and NAT in a cloud VPC.
Level: mid
> CIDR like 10.0.0.0/16 defines the address range; subnets carve it per AZ. Public subnets route 0.0.0.0/0 to an internet gateway; private subnets reach the internet via a NAT gateway, which translates many private IPs to one public IP for outbound traffic only.

- /16 = 65,536 addresses, /24 = 256 (AWS reserves 5 per subnet).
- Plan non-overlapping ranges early: peering and Transit Gateway can't connect overlapping CIDRs.
- EKS with the VPC CNI gives each pod a VPC IP, so subnets run out fast: use larger subnets, prefix delegation or secondary CIDRs.
- NAT gateway costs per GB: use VPC endpoints for S3/DynamoDB/ECR to avoid NAT data charges.

### Follow-ups
- **Security group vs NACL?** SG is stateful and attached to ENIs (allow rules only); NACL is stateless per subnet with allow and deny, evaluated by rule number.

### Red flags
- Choosing 10.0.0.0/16 for every VPC "because it's the default".

## How does TLS certificate validation work, and how do you handle certificates at scale?
Level: mid
> The server sends its certificate and intermediates; the client builds a chain to a trusted root, checks signatures, hostname (SAN), validity dates and revocation. At scale, automate issuance and renewal (ACM, cert-manager with Let's Encrypt), monitor expiry, and use mTLS via a service mesh for internal traffic.

- Common failures: missing intermediate, expired cert, hostname not in SAN, clock skew, internal CA not in the trust store.
- `openssl s_client -connect host:443 -servername host -showcerts`, `openssl x509 -noout -dates -subject -ext subjectAltName`.
- Alert on certificates expiring in under 21 days (blackbox exporter `probe_ssl_earliest_cert_expiry`).

### Follow-ups
- **What is mTLS?** Both sides present certificates: the server authenticates the client too. Meshes (Istio, Linkerd) rotate these certs automatically.
