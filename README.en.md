# 🧬 DSH Evolution (`dsh-evolution`)

[![CI](https://github.com/veritaswiki/dsh-evolution/actions/workflows/ci.yml/badge.svg)](https://github.com/veritaswiki/dsh-evolution/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20.11-informational.svg)](#development)
[![Tests](https://img.shields.io/badge/tests-189%20passed-34d399.svg)](#development)
[![Hermes parity](https://img.shields.io/badge/Hermes%20parity-41%2F41-8b7cf6.svg)](#capability-parity)
[![Arch gate](https://img.shields.io/badge/arch%20gate-12%2F12-6366f1.svg)](#development)

> DSH's `skill` tool can load skills, but it cannot write them back. DSH Evolution adds the write-back half: after a turn, it reviews the session, distills reusable experience into skill drafts, runs four code-level gates, and waits for your decision — with a ledger and single-entry rollback.

[中文文档 (README.md)](./README.md) · [Changelog (CHANGELOG.md)](./CHANGELOG.md)

---

## Interface

![DSH Evolution workbench: Tidy-grouped drafts and recent ledger](assets/screenshots/workbench.png)

The desktop workbench and the mobile PWA share one product language: groups and actions the system can decide are shown directly; approval is one click; directives are an optional enhancement.

The mobile side is a standalone PWA at `/dsh-evolution/mobile`, installable to the home screen, with light/dark themes, safe areas, and bottom navigation.

![DSH Evolution mobile PWA](assets/screenshots/mobile.png)

---

## What it does

1. **Post-turn review** — listens to `turn/end` and `session/flush`, detects `user-correction`, `new-technique`, and `skill-was-wrong` signals, and applies dual throttling (`minTurnsBetween` turns / `minMinutesBetween` minutes, persisted in `.throttle.json`). Snapshots are bounded (`maxMessages` messages, `maxChars` characters).
2. **Review is read-only** — it runs in a host subagent fork (`subagents.startActivation`, allowlisted `skill` / `glob` / `grep` / `read`) or through an OpenAI-compatible auxiliary endpoint. Neither channel writes files; the plugin writes only after the gates, a new turn interrupts the previous review, and each review has a timeout.
3. **Drafts by default** — in `mode: draft`, output goes only to `<skillsRoot>/.staging/`; the formal library is untouched. After approval, `promote` writes to the formal skill directory and DSH's skill filesystem hot-reloads it.
4. **Four code-level gates + ownership protection** — see the gate table below. Only skills with `metadata.createdBy: agent` are eligible for automatic rewriting; hand-written skills are never touched.
5. **Ledger and single-entry rollback** — every create / patch / directive refinement / promotion / consolidation / archive appends to `.evolution_ledger.jsonl`; file contents are deduplicated by SHA-256 under `.evolution_backups/blobs/`. Rollback captures the current state first and refuses to proceed if capture fails (fail-closed).
6. **Lifecycle and umbrella consolidation** — `.usage.json` sidecar telemetry drives `active → stale(14d) → archived(30d)` (zero-use skills are not archived, `pinned` skills are exempt, built-ins are protected, and skills are moved, never deleted). LLM umbrella consolidation merges narrow skills into class-level umbrellas; it previews by default.
7. **Tidy groups, directly actionable** — drafts are grouped automatically into same-name upgrades, same-domain siblings, and invalid drafts. Groups expose actions directly instead of asking you to run "tidy" first. Only a strict same-name draft whose anchor was created by the agent upgrades automatically; similar names and user-authored anchors stay for your confirmation.
8. **Rejection is undoable** — rejecting a draft moves it to `.archive/discarded-*` and records a ledger entry. The toast's Undo, or "Restore draft" in the ledger, brings it back.
9. **In-place onboarding while disabled** — no trip to a settings page. The overview explains what it does, how much context it sends, and where drafts go, then enables it in one click.

---

## How it works

### Pipeline modules

| Stage | File | Responsibility |
|---|---|---|
| Guards & Contracts (L0) | `lib/fs-guard.js` + `lib/provenance.js` + `lib/ui-contract.js` | Path/symlink containment, atomic writes, ownership rules, shared desktop/mobile copy & motion tokens SSOT |
| Config & Storage (L1) | `lib/config.js` + `lib/ledger.js` + `lib/usage.js` | Canonical config validation (`0o600` atomic persistence), JSONL ledger + SHA-256 blob rollback, `.usage.json` lifecycle |
| Collect & Review (L1–L2) | `lib/collector.js` + `lib/reflector.js` + `lib/prompts.js` + `lib/review-runner.js` | Strip injected blocks, throttle & bounded digest, read-only fork / auxiliary review, orchestration; verbatim Hermes prompts (`vendor/hermes/`) |
| Distill & Gate (L0–L1) | `lib/synthesizer.js` + `lib/gatekeeper.js` | Pure JSON → `SKILL.md` synthesis and four static checks (below) |
| Apply & Triage (L2) | `lib/applier.js` + `lib/tidy.js` + `lib/consolidation.js` + `lib/status.js` | draft/apply writes, anchor patches, directive refinement, undoable discard/restore, Tidy grouping, umbrella consolidation & read snapshot |
| UI & Adapters (L3–L4) | `index.js` + `lib/commands.js` + `lib/http-api.js` + `lib/mobile-page.js` + `client.js` | Cordis wiring, `/evolution` command & tool, `/dsh-evolution/api/*`, mobile PWA & desktop workbench |

### Four gates (`lib/gatekeeper.js`)

| # | Check | Rejects |
|---|---|---|
| 1 | Naming | Non-kebab-case, > 64 chars, one-off artifacts such as `fix-X` / `debug-Y` / PR numbers / date stamps, bare library names |
| 2 | Frontmatter | Missing `description`; `description` > 80 chars; `frontmatter.name` mismatch |
| 3 | Forbidden content | Negative claims (`X tool does not work`), environment failures (`command not found`), one-off narratives |
| 4 | Size and paths | Body > 24000 chars; `add_reference` path not `references/<topic>.md` or date-stamped |

### UI mounts (`client.js`)

| Slot | order | Content |
|---|---|---|
| `main` | — | Full workbench: overview / drafts / skills / ledger / settings; drafts, skills, and ledger appear only when that view has content |
| `sidebar.panellist` | 15 | Sidebar entry |
| `settings.section` | 30 | Engine parameters and phone access only, no review workbench |
| `settings.section.icon` | — | Settings section icon |

Styles use only host `--dsw-alias-*` tokens, so light and dark follow the host. Motion uses one language: 120 / 180 / 280 / 380ms with two curves (`ease` / `ease-spring`), and respects `prefers-reduced-motion`.

### HTTP API (`lib/http-api.js`)

Prefix `/dsh-evolution`; `GET /dsh-evolution/mobile` serves the standalone PWA.

| Method | Path | Purpose |
|---|---|---|
| GET | `/dsh-evolution/api/status` | Full state (skills, drafts with bodies and briefings, ledger, last review, throttle, config) |
| GET | `/dsh-evolution/api/skills` | Skill list (lifecycle, usage, agent-created) |
| GET | `/dsh-evolution/api/drafts` | Pending drafts (full `SKILL.md` + briefing) |
| GET | `/dsh-evolution/api/skill/:name` | Skill detail |
| GET | `/dsh-evolution/api/ledger` | Ledger entries (`?limit=`) |
| GET | `/dsh-evolution/api/ledger/:id` | One entry with before/after SHA inventories |
| GET | `/dsh-evolution/api/candidates` | Consolidation candidates |
| POST | `/dsh-evolution/api/refine-draft` | Rewrite a draft from a directive and update its briefing |
| POST | `/dsh-evolution/api/promote` | Promote a draft; `comment` is optional; `evolveWithComment: true` fuses a directive first |
| POST | `/dsh-evolution/api/promote-anchor` | Apply a draft as a patch to an existing anchor skill (keeps the anchor name) |
| POST | `/dsh-evolution/api/promote-batch` | Batch promotion after preflight; a failed preflight refuses the whole batch, while unexpected write failures return `partial` plus per-item errors (`entryIds`) |
| POST | `/dsh-evolution/api/discard` | Reject a draft (moves to `.archive`, returns `entryId` for undo) |
| POST | `/dsh-evolution/api/restore-draft` | Restore a rejected draft by ledger `id` |
| POST | `/dsh-evolution/api/tidy` | Tidy triage; `only: "auto" \| "cleanup"` scopes it to upgrades or cleanup |
| POST | `/dsh-evolution/api/rollback` | Roll back a ledger entry (fail-closed) |
| POST | `/dsh-evolution/api/pin` | Pin / unpin |
| POST | `/dsh-evolution/api/adopt` · `/disown` | Adopt / disown |
| POST | `/dsh-evolution/api/consolidate` | Umbrella consolidation (`dryRun: true` preview) |
| POST | `/dsh-evolution/api/config` | Save config |
| POST | `/dsh-evolution/api/review` | Trigger a review manually |
| GET | `/dsh-evolution/manifest.webmanifest` | PWA manifest (writes the token into `start_url` when present) |
| GET | `/dsh-evolution/sw.js` | PWA service worker (static shell only; API always network) |
| GET | `/dsh-evolution/icon.svg` · `/icon-180.png` | PWA icons |

---

## Install

**A. Plugin manager (npm, recommended)**

```bash
dsh plugin --profile web add @veritaswiki/dsh-evolution
```

Pin a version with `@veritaswiki/dsh-evolution@0.2.0`. The package is scoped because the unscoped npm name `dsh-evolution` is owned by another project; the plugin identity is still `dsh-evolution` (`export const name`, `/dsh-evolution` routes, `DSH_EVOLUTION_*` environment variables).

**B. GitHub**

```bash
dsh plugin --profile web add github:veritaswiki/dsh-evolution
```

Then add the package to the profile's `dsh.profile.bundles` and restart DSH. The bundled `cordis.patch.yml` inserts only this plugin's config, leaves automatic evolution off by default, and no longer changes global skill catalog settings.

**C. Config file**

```yaml
- insert:
    - id: dsh-evolution
      name: '@veritaswiki/dsh-evolution'
      config:
        enabled: false
        mode: draft
```

**D. Source**

```bash
git clone https://github.com/veritaswiki/dsh-evolution.git
dsh plugin --profile web add ./dsh-evolution
```

After installation, `/evolution status` should show the skills root, mode, skill count, pending drafts, and ledger entries.

### Migrating from `skill-evolution`

0.2.0 renames the plugin to `dsh-evolution`:

- Change config `id` / `name` to `dsh-evolution` / `@veritaswiki/dsh-evolution`.
- The old `~/.dsh/state/skill-evolution-settings.json` is still read; the next save writes `dsh-evolution-settings.json`.
- The skills root, drafts, ledger, and `.usage.json` filenames are unchanged; existing data needs no migration.
- The old npm package `skill-evolution@0.1.1` will not receive updates; switch to `@veritaswiki/dsh-evolution` or GitHub.

### Before you enable it

Automatic evolution is off by default (`enabled: false`). Each reviewed turn adds a model call; a host review fork may make further calls when it uses read-only tools. The review model receives a session excerpt, bounded by default to the last `maxMessages: 24` messages (plus a digest of earlier messages) and `maxChars: 24000` characters. Check your provider's privacy and billing terms first. In `mode: draft`, generated skills go only to `~/.dsh/skills/.staging/` (or `<skillsRoot>/.staging/`); ledger and telemetry sidecars also live in the skills root. Promotion to the formal library is explicit.

Enable it from the overview in one click, or set `enabled: true` in config. When disabled, background collection, review, and curator maintenance do not run; the UI and explicit manual actions still work.

### Optional global catalog description cap

If you want shorter catalog descriptions, add the explicit, **globally effective** snippet below to `~/.dsh/cordis.patch.yml`. It changes the catalog description display cap for **every skill in that profile**, not just skills produced by this plugin. The bundle no longer applies it automatically; the plugin's own 80-character gate on draft descriptions is a separate rule.

```yaml
- id: tool-skill
  config:
    catalogDescriptionMaxLength: 80
```

---

## Configuration

The defaults in `cordis.patch.yml` match the Schemastery definition in `index.js`:

| Key | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `false` | Enable collection, post-turn review, and curator maintenance |
| `httpEnabled` | boolean | `true` | Start the standalone HTTP service; host-mounted routes are unaffected |
| `httpHost` | string | `"127.0.0.1"` | Standalone listen address; a non-loopback address requires `httpToken` |
| `httpPort` | number | `18890` | Standalone port; `DSH_EVOLUTION_PORT` overrides |
| `httpToken` | string | `""` | When set, every HTTP API and mobile HTML request must authenticate; static PWA assets are exempt |
| `skillsRoot` | string | `""` (→ `~/.dsh/skills`) | Skills root; drafts, ledger, and telemetry live here |
| `mode` | `"draft" \| "apply"` | `"draft"` | `draft` writes only `.staging/`; `apply` writes after the gates |
| `minTurnsBetween` | number | `1` | Minimum reviewable turns between reviews |
| `minMinutesBetween` | number | `2` | Minimum minutes between reviews |
| `maxMessages` | number | `24` | Recent messages kept in a snapshot |
| `maxChars` | number | `24000` | Snapshot character budget |
| `reviewTimeoutSeconds` | number | `180` | Per-review timeout |
| `reviewModel.provider` | string | `""` | Review model provider; empty inherits the session model |
| `reviewModel.model` | string | `""` | Review model name; empty inherits the session model |
| `reviewModel.reasoningEffort` | string | `""` | Passed through to the host |
| `curatorEnabled` | boolean | `true` | Enable lifecycle maintenance |
| `consolidate` | boolean | `false` | Let the scheduled curator run umbrella consolidation |
| `consolidateDryRun` | boolean | `true` | Consolidation previews only |
| `staleAfterDays` | number | `14` | Days before a skill is marked `stale` |
| `archiveAfterDays` | number | `30` | Days before a skill moves to `.archive/` (never deleted) |

Environment variables (all optional):

| Variable | Purpose |
|---|---|
| `DSH_EVOLUTION_BASE_URL` | OpenAI-compatible auxiliary endpoint (e.g. `https://host/v1`); without it, review uses a host subagent fork |
| `DSH_EVOLUTION_API_KEY` | Bearer token for the auxiliary endpoint |
| `DSH_EVOLUTION_MODEL` | Model name for the auxiliary endpoint |
| `DSH_EVOLUTION_PORT` | Override the standalone `httpPort` |
| `DSH_EVOLUTION_HOST` | Override `httpHost` |
| `DSH_EVOLUTION_TOKEN` | Override `httpToken` |
| `DSH_EVOLUTION_SKILLS_ROOT` | Override `skillsRoot` |
| `DSH_HOME` | DSH home, default `~/.dsh` |

### Phone HTTP access and PWA

The standalone service listens on `127.0.0.1:18890` by default and is local-only. Set `httpEnabled: false` to disable it. Restart the plugin after changing `httpEnabled`, `httpHost`, or `httpPort`; token changes apply on the next request. The host-mounted `/dsh-evolution` route is authenticated by the host Connection fence; `httpToken` protects only the standalone listener. On older hosts without a Connection service, the mounted route performs no plugin token check, so enable it only in a trusted host.

For LAN or Tailscale access, generate a strong token (for example `openssl rand -hex 32`), set `httpToken`, and bind to the machine's LAN/Tailscale IP (or explicitly `0.0.0.0`). A non-loopback bind without a token refuses to start and logs a warning. Example config:

```yaml
- id: dsh-evolution
  config:
    httpEnabled: true
    httpHost: '0.0.0.0'
    httpPort: 18890
    httpToken: '<your generated token>'
```

After restart, open `http://<LAN-or-Tailscale-IP>:18890/dsh-evolution/mobile?token=<url-encoded-token>` on the phone. The page forwards the token as a Bearer header on subsequent API calls. With a token set, every request (including `/`, `/dsh-evolution`, and `/dsh-evolution/mobile`) must carry `Authorization: Bearer <token>` or `?token=<token>`; `manifest.webmanifest`, `sw.js`, and icons contain no session data and are intentionally public so the PWA can install. The desktop UI also accepts `?token=<url-encoded-token>`. The token is SHA-256 hashed on both sides and compared with `crypto.timingSafeEqual`; missing or wrong tokens return 401. Status and config responses never include the token.

Add the mobile page to the home screen to open it standalone. The service worker caches only the static shell, never API responses; offline opens show a connection error rather than stale drafts.

Treat the token URL as sensitive; it may remain in browser history. Plain HTTP does not encrypt the token or session-derived data; use Tailscale or an HTTPS reverse proxy for remote access. The host-mounted route relies on host login; the plugin token protects only the standalone listener and is not layered onto the host route.

### Commands and tools

`/evolution` subcommands: `brief [name]` / `drafts`, `refine <name> <directive>`, `approve <name> [directive]` (`promote` alias; the directive is optional and omitted means direct approval), `reject <name> [directive]` (`discard` alias), `ledger`, `skills`, `adopt <name>`, `disown <name>`, `rollback <id>`, `review`, `consolidate [--apply]`, `status` (default).

The `evolution_review_center` tool serves chat and mobile: `action` is `brief`, `interactive_review` (default), `refine`, `approve`, or `reject`.

---

## Known limitations

- **npm name conflict**: the unscoped npm name `dsh-evolution` is owned by `wycto/dsh-evolution`; this project publishes as `@veritaswiki/dsh-evolution`. The plugin identity, routes, and environment variables remain `dsh-evolution`.
- **The GitHub repository is now `veritaswiki/dsh-evolution`**: old links redirect. External directories (dsh-plugins.org / dshall.one / awesome-dsh-plugin) need their own refresh or re-crawl.
- **The auxiliary channel is yours to configure**: no gateway URL or credentials are bundled. Without `DSH_EVOLUTION_BASE_URL`, review uses the host subagent fork and cannot use a low-latency auxiliary model.
- **Gates cannot judge "worth keeping"**: they check naming, frontmatter, forbidden content, and size. Whether a lesson is worth recording is still a model judgment; drafts need human review.
- **Chinese UI only**: `locale/en.json` covers the plugin name and description; the workbench itself is Chinese.
- **Interactive cards depend on the host**: `evolution_review_center` uses the host `userQuestions` service; without it, it falls back to a Chinese briefing and asks the user to reply with a directive.
- **Remote HTTP must be explicit**: loopback by default; LAN/Tailscale exposure requires a token. See the phone access section for transport and host-auth requirements.
- **`mode: apply` writes the formal library**: only for `metadata.createdBy: agent` skills; the UI confirms the switch, and the default remains `draft`.
- **Archives do not free disk**: they move to `.archive/`; delete them yourself to reclaim space.
- **Body limit is 24000 characters**: split longer content into `references/`.

---

## Development

```bash
npm test                # 189 tests covering architecture, HTTP security, reject/restore, anchor patches, and PWA regressions
npm run audit:parity    # 41 capability checks (37 Hermes + 4 DSH-only)
npm run audit:prompts   # byte-for-byte prompt fidelity (LESSON_LAYER_BLOCK / _DO_NOT_CAPTURE_BLOCK)
npm run audit:arch      # 12 architecture governance checks (flat lib/, zero cycles, L0–L4 DAG, SSOT & UI contract sync)
npm run sanitize        # sanitization gate; passes only at 0 hits
```

Requires Node ≥ 20.11 (`tools/*.mjs` uses `import.meta.dirname`) and DSH `>=0.2.2-rc.1 <0.3.0`. CI runs syntax checks, all 189 tests, all three audits (parity, prompts, architecture), and the sanitization gate.

### Capability parity

`npm run audit:parity` checks every Hermes capability and lists the four DSH-only capabilities. `npm run audit:prompts` compares the two prompt blocks in `lib/prompts.js` byte-for-byte with `vendor/hermes/background_review.py` (currently 2098 / 1690 characters, identical).

`vendor/hermes/` is a verbatim copy of Nous Research's `hermes-agent` (MIT); see [`vendor/hermes/PROVENANCE.md`](./vendor/hermes/PROVENANCE.md).

---
