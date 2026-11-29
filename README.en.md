# 🧬 Skill Evolution (`skill-evolution`)

[![CI](https://github.com/veritaswiki/skill-evolution/actions/workflows/ci.yml/badge.svg)](https://github.com/veritaswiki/skill-evolution/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20.11-informational.svg)](#development)
[![Tests](https://img.shields.io/badge/tests-80%20passed-34d399.svg)](#development)
[![Hermes parity](https://img.shields.io/badge/Hermes%20parity-41%2F41-8b7cf6.svg)](#capability-parity-and-audits)

> In DSH the `skill` tool can load skills but cannot write them back. This plugin adds that write-back path: after a turn ends it reviews the session, distills the lesson into a skill draft, runs four code-level gates, and waits for your directive — with a ledger and single-entry rollback.

[中文文档 (README.md)](./README.md) · [Changelog (CHANGELOG.md)](./CHANGELOG.md)

---

## Screenshots

![The workbench overview: pending drafts, promoted skills, ledger snapshots and last heartbeat, with the review entry points](assets/screenshots/workbench.png)

---

## What it does

1. **Post-turn review** — listens on `turn/end` and `session/flush`, detects `user-correction`, `new-technique` and `skill-was-wrong` signals, throttles by `minTurnsBetween` turns / `minMinutesBetween` minutes (`.throttle.json`, cross-process), and bounds the snapshot by `maxMessages` and `maxChars`.
2. **The review is read-only** — it runs either in a host subagent fork (`subagents.startActivation`, tool allowlist `skill` / `glob` / `grep` / `read`) or against an OpenAI-compatible auxiliary endpoint. Neither path writes files: writes happen in the plugin, after the gates. A newer turn aborts the previous review, and every run has a timeout.
3. **Drafts by default** — with `mode: draft` output goes to `<skillsRoot>/.staging/` and the real skill library stays untouched. Promotion moves the draft into the skills directory, where DSH's skill filesystem hot-reloads it.
4. **Four code-level gates plus provenance protection** — see the gate table below. Only skills with `metadata.createdBy: agent` are ever auto-modified; user-authored skills are left alone.
5. **Ledger and single-entry rollback** — every create / patch / directive refinement / promotion / consolidation / archive appends to `.evolution_ledger.jsonl`, and file contents are stored deduplicated by SHA-256 under `.evolution_backups/blobs/`. Rollback takes a safety snapshot first and refuses (fail-closed) when that snapshot fails.
6. **Lifecycle and umbrella consolidation** — sidecar `.usage.json` telemetry drives `active → stale(14d) → archived(30d)` (zero-use immunity, `pinned` exemption, protected built-ins, archive never deletes). An LLM umbrella pass can merge narrow skills into class-level ones; it previews by default and does not touch disk.

---

## How it works

### Pipeline modules

| Stage | File | What it does |
|---|---|---|
| Collect | `lib/collector.js` | Strips system-injected blocks, detects review signals, throttles, digests older turns, trims to `maxChars` |
| Review | `lib/reflector.js` + `lib/prompts.js` | Read-only fork or auxiliary endpoint; prompts are verbatim from Hermes (see `vendor/hermes/`) |
| Synthesize | `lib/synthesizer.js` | Structured JSON → `SKILL.md` content (pure functions) |
| Gate | `lib/gatekeeper.js` | Four static checks, see the table below |
| Apply | `lib/applier.js` | draft/apply destination, provenance protection, draft promotion |
| Record | `lib/ledger.js` | JSONL ledger, SHA-256 blobs, single-entry rollback, rotation and blob GC |
| Lifecycle | `lib/usage.js` | `.usage.json` telemetry, three states, pinned/protected skills, adopt/disown |
| Consolidate | `lib/consolidation.js` | Prefix clustering plus LLM plan validation (atomic: one non-compliant entry rejects the batch) |
| Surface | `client.js` + `lib/http-api.js` | Web workbench and `/dsh-evolution/api/*` |

### The four gates (`lib/gatekeeper.js`)

| # | Check | Rejects |
|---|---|---|
| 1 | Name | Non-kebab-case, over 64 chars, session artifacts such as `fix-X` / `debug-Y` / PR numbers / dates, bare library names |
| 2 | Frontmatter | Missing `description`; `description` over 80 chars; `frontmatter.name` not matching the target |
| 3 | Forbidden content | Negative tool claims (`X tool does not work`), environment failures (`command not found`), one-off narratives |
| 4 | Size and paths | Body over 24000 chars; `add_reference` paths that are not `references/<topic>.md` or that carry date stamps |

### Client mount points (`client.js`)

| Slot | order | Content |
|---|---|---|
| `main` | — | Full workbench: overview / drafts / skills / ledger / settings views |
| `sidebar.panellist` | 15 | Sidebar entry |
| `settings.section` | 30 | Engine settings and status only, not the review workbench |
| `settings.section.icon` | — | Settings section icon |

Styling uses only host `--dsw-alias-*` tokens so it follows light and dark themes (720px container, 20/14/12 type scale, `.5px` row separators, 36×20 native switch).

### HTTP API (`lib/http-api.js`)

Prefix `/dsh-evolution`; `GET /dsh-evolution/mobile` returns the standalone mobile page.

| Method | Path | Purpose |
|---|---|---|
| GET | `/dsh-evolution/api/status` | Full state (skill counts, drafts with bodies and briefings, ledger, last review, throttle, config) |
| GET | `/dsh-evolution/api/skills` | Skill list (lifecycle state, use count, whether created by the agent) |
| GET | `/dsh-evolution/api/drafts` | Pending drafts (full `SKILL.md` plus `briefing`) |
| GET | `/dsh-evolution/api/skill/:name` | One skill in detail |
| GET | `/dsh-evolution/api/ledger` | Ledger entries (`?limit=`) |
| GET | `/dsh-evolution/api/ledger/:id` | One ledger entry with before/after SHA lists |
| GET | `/dsh-evolution/api/candidates` | Skills eligible for consolidation |
| POST | `/dsh-evolution/api/refine-draft` | Rewrite a draft from your directive and refresh the briefing |
| POST | `/dsh-evolution/api/promote` | Promote a draft (optionally fusing the directive first) |
| POST | `/dsh-evolution/api/promote-batch` | Atomic batch promotion |
| POST | `/dsh-evolution/api/discard` | Reject a draft |
| POST | `/dsh-evolution/api/tidy` | One-click triage of a draft backlog |
| POST | `/dsh-evolution/api/rollback` | Roll back by ledger `id` |
| POST | `/dsh-evolution/api/pin` | Pin / unpin |
| POST | `/dsh-evolution/api/adopt` · `/disown` | Take over / release a skill |
| POST | `/dsh-evolution/api/consolidate` | Umbrella consolidation (`dryRun: true` previews) |
| POST | `/dsh-evolution/api/config` | Save config |
| POST | `/dsh-evolution/api/review` | Trigger one review manually |

---

## Install

**Option A: plugin manager**

```bash
# installs into the given profile (a pnpm add inside that profile)
dsh plugin add github:veritaswiki/skill-evolution
```

Then add the package name to that profile's `dsh.profile.bundles` and restart DSH. The plugin's own `cordis.patch.yml` inserts only its own config, with automatic evolution disabled. It does not change the global skill catalog description limit.

**Option B: config file**

Skip the bundle and write into `~/.dsh/cordis.patch.yml`:

```yaml
- insert:
    - id: skill-evolution
      name: 'skill-evolution'
      config:
        enabled: false
        mode: draft
```

**Option C: from source**

```bash
git clone https://github.com/veritaswiki/skill-evolution.git
dsh plugin add ./skill-evolution
```

After installing, `/evolution status` should show the skills root, mode, skill count, draft count and ledger entry count.

### Before you enable it

Automatic evolution is off by default (`enabled: false`). Each reviewed turn adds one extra model call; a host review fork can make further calls while using its read-only tools. The review model receives a session excerpt bounded by `maxMessages: 24` recent messages (plus an older-message digest) and `maxChars: 24000` total characters. Review your provider's privacy and billing terms before enabling it. The default `mode: draft` writes generated skill content only to `~/.dsh/skills/.staging/` (or `<skillsRoot>/.staging/`); ledger and telemetry sidecars also live under the skills root. Promotion requires an explicit action.

Enable it in the Web UI settings or set `enabled: true` in your plugin config after reviewing these costs and privacy implications. Background collection, reviews and curator work stay inactive while disabled; the Web UI and explicit manual actions remain available.

### Optional global catalog limit

If you want shorter catalog descriptions, you can add this **opt-in, global** snippet to your own `~/.dsh/cordis.patch.yml`. It changes the displayed catalog description limit for **every skill in that profile**, not just skills created by this plugin. The bundle no longer applies it automatically. The plugin's own 80-character draft validation is separate.

```yaml
- id: tool-skill
  config:
    catalogDescriptionMaxLength: 80
```

---

## Configuration

Defaults in `cordis.patch.yml` match the Schemastery definition in `index.js`:

| Key | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `false` | Enable automatic collection, post-turn review and curator work |
| `httpEnabled` | boolean | `true` | Start the standalone HTTP listener; the mounted host route remains available |
| `httpHost` | string | `"127.0.0.1"` | Standalone bind address; non-loopback requires `httpToken` |
| `httpPort` | number | `18890` | Standalone port; overridden by `DSH_EVOLUTION_PORT` |
| `httpToken` | string | `""` | When set, required on every HTTP API and mobile HTML request, including mounted host routes |
| `skillsRoot` | string | `""` (→ `~/.dsh/skills`) | Skills root; drafts, ledger and telemetry live here |
| `mode` | `"draft" \| "apply"` | `"draft"` | `draft` writes only to `.staging/`; `apply` writes into the library after the gates |
| `minTurnsBetween` | number | `1` | Minimum reviewable turns between two reviews |
| `minMinutesBetween` | number | `2` | Minimum minutes between two reviews |
| `maxMessages` | number | `24` | Recent messages kept in the snapshot |
| `maxChars` | number | `24000` | Snapshot character budget per review |
| `reviewTimeoutSeconds` | number | `180` | Per-review timeout |
| `reviewModel.provider` | string | `""` | Review-only provider; empty inherits the session model |
| `reviewModel.model` | string | `""` | Review-only model; empty inherits the session model |
| `reviewModel.reasoningEffort` | string | `""` | Passed through to the host |
| `curatorEnabled` | boolean | `true` | Enable lifecycle maintenance |
| `consolidate` | boolean | `false` | Run umbrella consolidation in the curator timer |
| `consolidateDryRun` | boolean | `true` | Consolidation previews only |
| `staleAfterDays` | number | `14` | Days of non-use before `stale` |
| `archiveAfterDays` | number | `30` | Days of non-use before moving to `.archive/` (no delete) |

Environment variables (all optional):

| Variable | Purpose |
|---|---|
| `DSH_EVOLUTION_BASE_URL` | OpenAI-compatible auxiliary endpoint (e.g. `https://host/v1`). Unset means reviews go through the host subagent fork |
| `DSH_EVOLUTION_API_KEY` | Bearer token for that endpoint |
| `DSH_EVOLUTION_MODEL` | Model name used on that endpoint |
| `DSH_EVOLUTION_PORT` | Override `httpPort` for the standalone mobile service |
| `DSH_HOME` | DSH home directory, default `~/.dsh` |

### HTTP access from a phone

The standalone service defaults to `127.0.0.1:18890`, reachable only on the same machine. `httpEnabled: false` disables this listener. Changes to `httpEnabled`, `httpHost` or `httpPort` require a plugin restart; token changes apply to the next request. The mounted `/dsh-evolution` route also runs the host Connection authentication and Host/Origin checks when available; older hosts without that service or method continue with the plugin's token check.

For LAN or Tailscale access, generate a strong token (for example, `openssl rand -hex 32`), set it as `httpToken`, and bind to your computer's LAN/Tailscale IP (or explicitly `0.0.0.0`). A non-loopback listener refuses to start without a token and logs a warning. Example user-side plugin config:

```yaml
- id: skill-evolution
  config:
    httpEnabled: true
    httpHost: '0.0.0.0'
    httpPort: 18890
    httpToken: '<replace-with-your-generated-token>'
```

Restart the plugin, then open `http://<computer-LAN-or-Tailscale-IP>:18890/dsh-evolution/mobile?token=<URL-encoded-token>` on your phone. The page forwards this token as a Bearer header on its API calls. Every request, including `/`, `/dsh-evolution` and `/dsh-evolution/mobile`, requires either `Authorization: Bearer <token>` or `?token=<token>` when a token is configured. The desktop Web UI can likewise use `?token=<URL-encoded-token>` on its URL. Tokens are compared using `crypto.timingSafeEqual` on equal-length SHA-256 digests; missing or incorrect tokens receive 401. The token is never included in status/config responses.

Treat the token URL as a password: it may remain in browser history. Plain HTTP does not encrypt the token or session-derived data; use Tailscale's encrypted network or an HTTPS reverse proxy for remote access. On the host-mounted route, the plugin token supplements the host's own login rather than replacing it.

### Commands and tools

`/evolution` subcommands: `brief [name]` / `drafts`, `refine <name> <directive>`, `approve <name> <directive>` (`promote` is an alias and also requires a directive), `reject <name> <directive>` (`discard` is an alias), `ledger`, `skills`, `adopt <name>`, `disown <name>`, `rollback <id>`, `review`, `consolidate [--apply]`, `status` (default).

The `evolution_review_center` tool targets chat and mobile clients: `action` is one of `brief`, `interactive_review` (default), `refine`, `approve`, `reject`.

---

## Known limitations

- **The auxiliary channel is yours to configure**: the package ships no gateway address and no credentials. Without `DSH_EVOLUTION_BASE_URL`, reviews go through the host subagent fork and you do not get the low-latency auxiliary path.
- **Gates cannot judge value**: the four gates are static checks (name, frontmatter, forbidden content, size). Whether a lesson is worth recording is still the model's call, so drafts need a human read.
- **The UI is Chinese only**: `locale/en.json` covers just the plugin name and description; the workbench has no English UI.
- **Interactive cards need host support**: `evolution_review_center` asks through the host `userQuestions` service. Without it, the tool falls back to Chinese briefing text and the user replies with a directive.
- **Remote HTTP needs explicit setup**: loopback is the default; LAN/Tailscale exposure requires a token. Listener errors are logged. See the phone-access section for encrypted transport and host authentication requirements.
- **`mode: apply` writes the real skill library**: only for skills with `metadata.createdBy: agent`; the default is still `draft`.
- **Archiving does not free disk**: skills move to `.archive/` and you delete them yourself.
- **Body cap is 24000 chars**: beyond that, depth has to go into `references/`.

---

## Development

```bash
npm test                # 80 tests, including HTTP security (node --test test/*.test.mjs)
npm run audit:parity    # 41-item capability audit (37 Hermes capabilities + 4 DSH-only)
npm run audit:prompts   # byte-level prompt fidelity (LESSON_LAYER_BLOCK / _DO_NOT_CAPTURE_BLOCK)
npm run sanitize        # sanitization gate, must report 0 hits
```

Requires Node ≥ 20.11 (`tools/*.mjs` use `import.meta.dirname`) and DSH `>=0.2.2-rc.1 <0.3.0`. CI runs the syntax check, unit tests, both audits and the sanitization gate.

### Capability parity and audits

`npm run audit:parity` checks each ported Hermes capability and lists the 4 DSH-only ones. `npm run audit:prompts` compares the two prompt blocks in `lib/prompts.js` byte for byte against `vendor/hermes/background_review.py` (currently 2098 / 1690 chars, identical).

`vendor/hermes/` is a verbatim copy of Nous Research `hermes-agent` (MIT), see [`vendor/hermes/PROVENANCE.md`](./vendor/hermes/PROVENANCE.md).

---

## License

[MIT](./LICENSE). Reference sources under `vendor/hermes/` come from Nous Research `hermes-agent`, also MIT.
