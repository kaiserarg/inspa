# Who owned what

The lanes are gone: work now comes from the fleet's board, and any task may change any file (see `CLAUDE.md`). Only `tools/ci_metrics.py` and `tools/flake_ledger.py` still read this table. It goes when they go.

| Lane | Owns |
| --- | --- |
| **platform** | `package.json`, `package-lock.json`, root configs (`tsconfig.base.json`, `eslint.config.js`, `vitest.config.ts`, `playwright.config.ts`), `.github/`, `scripts/`, `tools/`, `apps/desktop/`, `e2e/` helpers and fixtures (feature specs belong to the feature's lane) |
| **engine** | `packages/core/` (except the drafts files below), `packages/cli/` (except the drafts files below), `packages/vite-plugin/`, `packages/next/`, new `packages/protocol/`, `packages/engine/`, `packages/agents/`, `packages/daemon/`, `packages/overlay/` |
| **editor** | `packages/ui/src/` TypeScript and TSX, except what kit and drafts own; new `packages/editor/` |
| **kit** | every `*.css` file in `packages/ui/src/`, `packages/ui/src/kit/`, `packages/ui/src/assets/`, `brand/`, new `packages/kit/`, the master doc's POL-Motion and POL-Feel pages follow-ups |
| **drafts** | `packages/core/src/{prototypes,proposals,scratch,scratch-images}.ts` and their tests, `packages/cli/src/{prototypes,proposals-api}.ts`, `packages/ui/src/{CanvasScratch,CanvasProposals,scratchModel}.*`, new `packages/ui/src/modes/`, the `inspa/` workspace format |
| **product** (role) | the master doc (only writer; `docs/company.md` › Master doc rules), tickets in every lane |
| **research** (role) | `docs/research/` |
| **ops** (role) | `docs/CHANGELOG.md`, the digest at the top of #1 |
| **audit, tech-lead, security** (roles) | tickets only, no files |
