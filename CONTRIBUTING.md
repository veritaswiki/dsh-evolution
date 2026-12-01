# Contributing to DSH Evolution

Thank you for your interest in contributing to `dsh-evolution` (DSH 进化)!

## Development Workflow

1. Clone the repository and run the verification suite:
   ```bash
   npm test
   npm run audit:parity
   npm run audit:prompts
   npm run sanitize
   ```
2. Keep `lib/synthesizer.js` and `lib/gatekeeper.js` pure and deterministic.
3. Do not paraphrase the core review rules in `lib/prompts.js` without updating `vendor/hermes/PROVENANCE.md` and running `npm run audit:prompts`.
4. Ensure every new feature or bug fix includes a focused test in `test/`. Prefer observable behavior over internal implementation details.
5. UI changes must keep the desktop workbench and the mobile PWA on the same product language: one action vocabulary, one motion language, and a `prefers-reduced-motion` fallback.
