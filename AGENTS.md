# Agent guide

`.cursor/rules/` is the source of truth. This file only points there. Do not add product rules here.

**Always on** (`alwaysApply: true`): `cloud-quality-gates.mdc`, `implement-clean.mdc` (every build that touches app screens runs `app-audit-protocol.mdc` before code and again before the PR), `mainnet-golive.mdc`, `pre-push-checks.mdc`.

**Scoped** (globs, not always on): `app-audit-protocol.mdc` (explicit audits stay on-demand and audit-only until go — `@app-audit-protocol: [screen]` is a complete audit; do not skip rules, cleanup, or report sections; `Output: short` = shorter sentences, not fewer findings; label code vs browser vs measured; always handoff + interaction pass + copy/state table; `go` runs the Build list, then the backlog, in the written order, then re-audits in the same chat; `build only` skips the backlog; no commit unless asked. Builds still read this file because `implement-clean.mdc` requires it), `app-button-toast-contract.mdc`, `app-chrome-spacing.mdc`, `app-dao-face.mdc`, `app-empty-copy.mdc` (globs only), `app-gesture-opens-surface.mdc`, `app-indexer-first-paint.mdc`, `app-loading-contract.mdc`, `app-mage-icons.mdc`, `app-portfolio-face.mdc`, `app-ux-contract.mdc`, `hug-drawer-actions.mdc`, `portal-transaction-toast.mdc`, `wsl-shell.mdc` (Green's Windows laptop only).
