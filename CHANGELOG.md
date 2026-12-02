# Changelog

All notable changes to `dsh-evolution` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-01

### Renamed
- Rename the plugin from `skill-evolution` to **DSH 进化 / `dsh-evolution`** across the package, plugin id, client loader id, locale, docs, tests, and release workflow.
- npm publishes as `@veritaswiki/dsh-evolution` because the unscoped `dsh-evolution` name is owned by an unrelated project. The plugin identity, `/dsh-evolution` routes, and `DSH_EVOLUTION_*` environment variables are unchanged.
- Read the legacy `~/.dsh/state/skill-evolution-settings.json` when the new settings file does not exist, so existing installs keep their configuration.

### Added
- **Tidy groups directly actionable**: drafts are grouped into same-name upgrades, same-domain siblings, and invalid drafts; groups expose one-click actions instead of a separate preview step.
- **Anchor patches**: `POST /api/promote-anchor` and `promoteDraftAsPatch` apply a strict same-name draft to an agent-owned anchor skill, keeping the anchor's name and metadata. Similar names and user-authored anchors stay in review; replacing a user-owned skill requires an explicit second confirmation and is ledgered.
- **Reject is undoable**: rejecting a draft moves it to `.archive/discarded-*`, records `entryId`, and exposes Undo in the toast and "Restore draft" in the ledger via `POST /api/restore-draft`. Tidy cleanup uses the same ledger-backed discard path, so invalid drafts remain restorable.
- **Optional directives**: promoting a draft no longer requires a directive. The directive composer is an optional enhancement; high-risk actions (`mode: apply`, rollback, archive/cleanup) keep explicit confirmation with a cancel action.
- **In-place onboarding**: when disabled, the overview explains what runs, the context budget, and where drafts go, then enables with one click.
- **Mobile PWA**: standalone manifest, service worker (static shell only), installable icons, safe-area layout, light/dark themes, bottom navigation with counts, and reduced-motion support.
- **Scoped `tidy`**: `POST /api/tidy` accepts `only: "auto" | "cleanup"` so the UI can promote upgrades and clean invalid drafts independently.
- **`DSH_EVOLUTION_HOST` / `DSH_EVOLUTION_TOKEN` / `DSH_EVOLUTION_SKILLS_ROOT`** environment overrides.

### Changed
- Five-view workbench load is reduced: draft/skills/ledger tabs appear only when they have content; zero-value stat cards, duplicate actions, and always-visible advanced settings are gone.
- One Apple-grade motion language across the desktop workbench and mobile PWA (`lib/ui-contract.js`): 120/180/280/380ms with unified `ease` / `ease-apple` / `ease-spring` curves, a sliding tab indicator, 1:1 interruptible drag gestures, reveal transitions, toast/toast-action motion, number transitions, and a global `prefers-reduced-motion` fallback.
- Settings are grouped into run / review / phone access, with advanced parameters behind a disclosure.
- Mobile and desktop share the same canonical UI contract and action vocabulary (`lib/ui-contract.js`): 采纳 / 补充批示 / 驳回 / 回滚 / 恢复草稿.
- Modularized backend into a strict acyclic L0–L4 DAG with dedicated SSOT modules (`lib/fs-guard.js`, `lib/config.js`, `lib/status.js`, `lib/review-runner.js`, `lib/commands.js`, `lib/ui-contract.js`), removing `lib/skill-name.js`, cutting `index.js` by 68% and `lib/http-api.js` by 49%, and adding a CI-enforced architecture gate (`npm run audit:arch`, 12 checks).
- Declared `dsh.catalog` / `dsh.compatibility` metadata in `package.json` and adaptive light/dark styling in `icon.svg` for DSH plugin marketplaces.

### Fixed
- Tidy's "same name → upgrade existing skill" path now patches an agent-owned anchor instead of creating a new skill; similar names and user-authored anchors stay in review.
- Tidy cleanup archives invalid drafts through the ledger-backed discard path, so they can be restored.
- Batch promotion preflights the whole group and refuses to overwrite any user-authored target, avoiding partially applied batches.
- Rejected drafts are no longer physically deleted; the ledger can restore them.
- Ledger rollback refuses a `discard` entry and directs the user to restore instead of writing a draft into the formal library, and validates target skill names, reserved directories, and 64-hex blob SHAs fail-closed.
- Single-member Tidy groups no longer swallow a draft that should be reviewed individually.
- Hardened symlink containment (`pathInsideNoSymlink` lexical containment + ancestor walk + TOCTOU re-checks), prototype-pollution guards in `lib/usage.js`, strict numeric/range/boolean config validation with `0o600` settings persistence, collision-safe archive naming, and `SettingsPanel` concurrent-edit save race protection.

### Tests
- 189 tests across `test/*.test.js` and `test/*.test.mjs`, plus 41/41 Hermes parity checks, 2/2 byte-identical prompt checks, 12/12 architecture gate checks, and 0-hit sanitization.

## [0.1.1] - 2026-11-29

### Fixed
- Default the standalone HTTP listener to loopback (`127.0.0.1:18890`), add `httpEnabled` / `httpHost` / `httpPort` / `httpToken`, refuse non-loopback binds without a token, and use `httpToken` with constant-time SHA-256 digest comparison to guard all API and mobile HTML routes on that port; `DSH_EVOLUTION_PORT` still overrides the port. The host-mounted `/dsh-evolution` prefix is guarded by the host Connection fence (`requestRejection`), not `httpToken`, so the desktop workbench keeps working when a token is set.
- Remove the bundled global `tool-skill.catalogDescriptionMaxLength` override; document it as an optional user-side setting that affects every skill.
- Disable automatic evolution by default in the schema and bundle, including curator background work while disabled. Document review model costs, session excerpt limits, and draft storage; keep the workbench available while disabled.

### Changed
- Declare Node `>=20.11` and DSH `>=0.2.2-rc.1 <0.3.0` compatibility.

## [0.1.0] - 2026-11-11

First public release.

> Version note: earlier iterations used internal sequence numbers (the sections below). The public series restarts here at 0.1.0; internal numbers are not carried over.


## [0.3.1] - 2026-11-10

### Added
- **Native Web UI (`client.js` rewrite)**: the workbench now follows the host settings page design language instead of a self-made layout — 720px container, 20/14/12 type scale, `.5px` row separators, and colors taken only from host `--dsw-alias-*` tokens so light and dark themes are followed automatically.
- **Native switch control**: `NativeSwitch` renders a 36×20 button with `role="switch"` and `aria-checked`, replacing the previous custom toggle.
- **Split renderers**: `settings.section` now renders engine parameters and status only, while the full five-view workbench (overview / drafts / skills / ledger / settings) mounts in `main` and `sidebar.panellist`.
- **`settings.section.icon` registration**: the settings section now has its own icon entry.
- **`client.inject` expands to six UI packages**: `@deepseek-ai/dsh-client-ui-sidebar` and `@deepseek-ai/dsh-client-ui-layout` are now injected so `sidebar.panellist` and `main` resolve.
- **Auxiliary LLM review channel**: `runAuxiliaryReview` calls an OpenAI-compatible endpoint directly (`DSH_EVOLUTION_BASE_URL` / `DSH_EVOLUTION_API_KEY` / `DSH_EVOLUTION_MODEL`), so a review can run outside the session lock during short-lived or headless exits.
- **`scripts/sanitize-check.mjs`**: sanitization gate with 11 needles (home paths, private package scope, loopback address and hostname, private key marker, internal IP segment, internal gateway and cloud vendor names, API key and GitHub token prefixes) plus checks for `.bak-*` files and `node_modules/`. Vendored Hermes sources are excluded from content scanning and the skip count is printed.
- **CI sanitization step**, and `npm run sanitize` for local use.

### Changed
- **`reviewModel` now inherits by default**: `provider` and `model` default to empty strings, meaning the review uses the current session model; set them (or the env vars) to use a cheaper auxiliary model.
- **Review channel selection**: when no auxiliary endpoint is configured, reviews go through the host subagent fork instead of assuming a local endpoint exists.
- **Throttle defaults**: `minTurnsBetween` 3 → 1, `minMinutesBetween` 5 → 2 (both in `index.js` and `cordis.patch.yml`).
- **`consolidate` / `consolidateDryRun` documented in the bundle patch**: umbrella consolidation stays off by default and previews only.
- **`package.json`**: version 0.3.1, `private` removed, `publishConfig` (`access: public`, `provenance: true`), `@deepseek-ai/schemastery` declared as a peer dependency (`>=3.0.0-0`), `engines` set to Node `>=20.11`, and `assets/icon-180.png` / `README.en.md` / `CHANGELOG.md` added to `files`.
- **README.md / README.en.md restructured to one shared outline** (what it does / how it works / install / config / limitations / development / license) and all numbers checked against the code and test output: 70 tests, 41/41 capability audit, 2 prompt blocks byte-identical.

### Fixed
- The HTTP request parser no longer embeds a loopback literal: relative URLs are parsed against a reserved placeholder origin. `pathname` and `searchParams` behavior is unchanged.
- Removed the private package scope from the client module id, test header and bundles patch, so the published package carries no private scope.

## [0.3.0] - 2026-11-08

### Added
- **Chinese Briefing & Mandatory User Directive Fusion**:
  - Added `.briefing.json` generation and `ReviewBrief` UI card displaying plain-language summaries (`whatItIs`, `keyRules`, `ifApprove`, `ifReject`).
  - Added mandatory user directive (`comment`) input with quick-directive chips and AI-powered draft refinement (`POST /dsh-evolution/api/refine-draft` and `evolveWithComment` in `POST /dsh-evolution/api/promote`).
- **Full Desktop, Mobile PWA & Remote App Support**:
  - Mounted the workbench into `main`, `sidebar.panellist` (order 15) and `settings.section` (order 30).
  - Added standalone Mobile PWA workbench (`GET /dsh-evolution/mobile` and fixed port `18890`) with bottom tab bar and iOS `16px` zoom prevention.
  - Added `evolution_review_center` tool (with native `ask_user_question` interactive cards for Remote/Mobile apps) and `/evolution brief|refine|approve|reject` slash commands.
- **LLM Umbrella Consolidation Workbench**:
  - Ported `CURATOR_REVIEW_PROMPT` and implemented `lib/consolidation.js` for prefix-cluster umbrella merging (`create`, `patch`, `write_file`, `archive` with mandatory `absorbedInto`).
- **Short-Lived Process Flush Barrier**:
  - Subscribed to `session/flush` with `inflightPromises` barrier so one-shot/headless runs never truncate in-flight reviews before exit.

### Fixed
- Fixed DSH `session/event` nested `ev.data` envelope parsing and filtered system-injected `<system-reminder>` / runtime-context blocks.
- Fixed `SettingsPanel` child component focus loss by hoisting field components to module scope.
- Refined `NEGATIVE_CLAIM_PATTERNS` in `lib/gatekeeper.js` to avoid false positives on cautionary prose.
