# Security Policy

## Safety Invariants

`dsh-evolution` enforces strict security boundaries by design:

- **Read-Only Review Fork**: the review fork cannot write files or execute shell commands directly; it emits structured JSON validated by `lib/gatekeeper.js`.
- **Provenance Isolation**: skills without `metadata.createdBy: "agent"` are treated as user-owned and are never auto-modified.
- **No Destructive Deletes**: archiving and rejecting move skills/drafts into `.archive/`; every mutation is recorded in `.evolution_ledger.jsonl` with content-addressed SHA-256 blobs and fail-closed rollback.
- **No bundled endpoint or credentials**: the package ships no gateway address and no keys. The optional auxiliary review channel is only used when `DSH_EVOLUTION_BASE_URL` (plus `DSH_EVOLUTION_API_KEY` / `DSH_EVOLUTION_MODEL`) is set by the user.
- **HTTP access is explicit**: the standalone listener defaults to `127.0.0.1:18890`. A non-loopback bind requires a non-empty `httpToken`; the token is SHA-256 hashed and compared with `timingSafeEqual` on every request. Static PWA assets (`manifest.webmanifest`, `sw.js`, icons) are public by design and contain no session data. The host-mounted `/dsh-evolution` route runs the host Connection trust fence first.

## Reporting a Vulnerability

Please open a security advisory on GitHub at `https://github.com/veritaswiki/dsh-evolution/security/advisories`.
