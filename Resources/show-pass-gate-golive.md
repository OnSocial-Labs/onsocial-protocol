# Show pass door — production checklist

Use this when shipping **holder Show pass** (`os4` QR) and **staff Door admit**. Testnet product network first; same steps apply when the app and gateway you use in prod are updated together.

## Required (all three)

| Piece | What | If missing |
| ----- | ---- | ---------- |
| **App** | `@onsocial/app` build with `/api/onapi` proxy for `ticket-pass/register`, `ticket-pass/resolve/*`, `ticket-pass/revoke` | Register fails; guests see save errors; no short door QR |
| **Gateway** | `onsocial-gateway` with `/ticket-pass/*` routes on the host the app proxies to | Same |
| **`REDIS_URL`** | Set on **every** gateway replica (same Redis used for rate limits) | Presentations are memory-only; deploy / another instance invalidates `os4` codes until guests reopen **Show pass** online |

Docker testnet stacks already set `REDIS_URL: redis://redis:6379` on the gateway service (`deployment/docker-compose.yml`). App blue/green deploys must roll **gateway** with the same image tag as the ticket-pass routes.

## Guest path (verify on staging)

1. Sign in as the **ticket owner** (App social session — Ed25519 or PQ; no extra pass key).
2. Open **Show pass** with **internet** — QR plate shows “Saving door code…” then a small **`os4|…`** code (not the multi-kilobyte signed blob).
3. Optional: copy **full pass** for staff paste fallback.

## Staff path (verify on staging)

1. Door device online for lookup (brief connectivity is enough).
2. Scan guest QR or paste `os4|…` — resolve runs, then signature + owner key + ticket status checks as before.
3. **Admit** with connected staff wallet; pending/settle UI on chain.
4. Paste **full `os2`/`os3`** still works when resolve is unavailable (register failed at home or offline gate).

## Ops smoke after deploy

- [ ] Gateway health OK; Redis reachable from gateway containers.
- [ ] From a logged-in browser: register succeeds (network tab → `ticket-pass/register` 2xx).
- [ ] Resolve returns the signed payload for a fresh `os4` id (`ticket-pass/resolve/…` 2xx).
- [ ] Restart one gateway replica **with Redis** — existing `os4` still resolves (no cold miss).
- [ ] Staging door paste/scan once through to lookup (E2E or manual).

## Expected limitations (not bugs)

- **Screenshots / old PNGs** stop working after a new register or gateway restart without Redis.
- **Reopen Show pass** issues a new `os4` and retires the previous presentation.
- **`os4` scan only** needs internet at the gate; full pass paste does not need resolve.
- Saved passes are **per device** (local storage, capped); not synced across phones.

## Related

- Gateway env note: `packages/onsocial-gateway/README.md` (Production / `REDIS_URL`).
- Contracts / indexer unchanged for presentation storage — ticket truth stays on chain + indexer.