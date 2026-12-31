# Agent guide

`.cursor/rules/` is the source of truth. This file only points there. Do not add product rules here.

Current roadmap: [`docs/plans/`](docs/plans/). Product rules stay in `.cursor/rules/`.

**Always on** (`alwaysApply: true`): `cloud-quality-gates.mdc` (ordinary feature flow includes the two app audits from `implement-clean.mdc`), `implement-clean.mdc` (every build that touches app screens runs `app-audit-protocol.mdc` before code and again before the PR), `mainnet-golive.mdc`, `pre-push-checks.mdc` (ordinary feature work includes those two audits).

**Scoped** (globs, not always on): `app-audit-protocol.mdc` (explicit audits stay on-demand and audit-only until go — `@app-audit-protocol: [screen]` is a complete audit; do not skip the investigation or report sections; `Output: short` = shorter sentences, not fewer findings; after a fix, re-run the same investigation; `go` runs the Build list, then the backlog, in the written order, then re-audits in the same chat; `build only` skips the backlog; on an explicit audit, no commit unless asked. A build-time audit follows ordinary commit and PR work. Builds still read this file because `implement-clean.mdc` requires it), `app-button-toast-contract.mdc`, `app-chrome-spacing.mdc`, `app-dao-face.mdc`, `app-empty-copy.mdc` (globs only), `app-gesture-opens-surface.mdc`, `app-indexer-first-paint.mdc`, `app-loading-contract.mdc`, `app-mage-icons.mdc`, `app-portfolio-face.mdc`, `app-ux-contract.mdc`, `hug-drawer-actions.mdc`, `portal-transaction-toast.mdc`, `wsl-shell.mdc` (Green's Windows laptop only).
