#!/usr/bin/env python3
"""Restart the indexer when its block height and cursor both stop moving.

A catch-up is left alone: the height climbs while the cursor waits for the
node to finish syncing. Once the node is synced, a cursor that stops moving
needs a person: restarting the same binary repeats a poison block. A lag that
stays large and does not shrink after the node is synced is the same stop.
A failed unit is the same kind of stop. Three restarts in an hour stop further
restarts so a poison block cannot boot-loop the database.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

UNIT = "onsocial-indexer.service"
GRACE_SEC = 180
STALL_SEC = 180
LAG_BEHIND_BLOCKS = 100
LAG_STALL_SEC = 300
RESTART_WINDOW_SEC = 3600
MAX_RESTARTS = 3
RPC_URL = "http://127.0.0.1:3030"
PUBLIC_RPC_URL = "https://test.rpc.fastnear.com"
DB_URL_FILE = Path("/etc/onsocial/credentials/onsocial-indexer/db_url")
STATE_PATH = Path("/var/lib/onsocial/indexer-freshness.state")
HEALTH_PATH = Path("/var/lib/onsocial/indexer-freshness.json")
ALERT_URL_FILE = Path("/etc/onsocial/indexer-alert-url")
NEARCORE_STATE = Path("/var/lib/onsocial/nearcore.json")
UPGRADE_BIN = Path("/usr/local/sbin/nearcore-upgrade")


def decide(
    now: float,
    uptime_sec: float | None,
    rpc_ok: bool,
    height: int | None,
    cursor: int | None,
    state: dict,
    protocol_behind: bool = False,
    unit_down: bool = False,
    node_synced: bool = False,
    public_tip: int | None = None,
) -> dict:
    """Choose hold, ok, restart, needs_upgrade, or needs_human. Pure: no I/O."""
    restarts = [
        t for t in state.get("restarts", []) if now - t < RESTART_WINDOW_SEC
    ]
    lag_flat_since = state.get("lag_flat_since")
    # Restarting the binary we already have cannot follow a newer protocol.
    if protocol_behind:
        return {
            "action": "needs_upgrade",
            "flat_since": None,
            "restarts": restarts,
            "reason": "protocol",
            "lag_flat_since": None,
        }
    # A crash loop ends with systemd refusing another start. Holding here
    # left the last outage as no_sample with needs_human false.
    if unit_down:
        return {
            "action": "needs_human",
            "flat_since": None,
            "restarts": restarts,
            "reason": "unit_down",
            "lag_flat_since": None,
        }
    if (
        uptime_sec is None
        or uptime_sec < GRACE_SEC
        or not rpc_ok
        or height is None
        or cursor is None
    ):
        reason = "starting" if uptime_sec is not None and uptime_sec < GRACE_SEC else "no_sample"
        return {
            "action": "hold",
            "flat_since": None,
            "restarts": restarts,
            "reason": reason,
            "lag_flat_since": None,
        }

    prev_height = state.get("prev_height")
    prev_cursor = state.get("prev_cursor")
    cursor_moved = prev_cursor is None or cursor != prev_cursor
    height_moved = prev_height is None or height != prev_height
    # After the node is synced, a climbing height with a stuck cursor is a
    # writer stall. While the node is still catching up, that pattern is normal.
    if node_synced:
        moved = cursor_moved
    else:
        moved = prev_height is None or prev_cursor is None or height_moved or cursor_moved
    # Catch-up shrinks lag. After sync, a lag that stays large and does not
    # shrink means the writer is falling behind even if the cursor still ticks.
    lag = None
    if public_tip is not None and cursor is not None:
        lag = max(0, public_tip - cursor)
    prev_lag = state.get("prev_lag")
    lag_behind = (
        node_synced
        and lag is not None
        and lag > LAG_BEHIND_BLOCKS
        and prev_lag is not None
        and lag >= prev_lag
    )
    if lag_behind:
        if lag_flat_since is None:
            lag_flat_since = now
        if now - lag_flat_since >= LAG_STALL_SEC:
            return {
                "action": "needs_human",
                "flat_since": None,
                "restarts": restarts,
                "reason": "lag",
                "lag_flat_since": lag_flat_since,
            }
    else:
        lag_flat_since = None
    if moved:
        return {
            "action": "ok",
            "flat_since": None,
            "restarts": restarts,
            "reason": "moving",
            "lag_flat_since": lag_flat_since,
        }

    flat_since = state.get("flat_since")
    if flat_since is None:
        flat_since = now
    flat_for = now - flat_since
    if flat_for < STALL_SEC:
        return {
            "action": "ok",
            "flat_since": flat_since,
            "restarts": restarts,
            "reason": "flat_short",
            "lag_flat_since": lag_flat_since,
        }
    if node_synced:
        return {
            "action": "needs_human",
            "flat_since": flat_since,
            "restarts": restarts,
            "reason": "cursor_stalled",
            "lag_flat_since": lag_flat_since,
        }
    if len(restarts) >= MAX_RESTARTS:
        return {
            "action": "needs_human",
            "flat_since": flat_since,
            "restarts": restarts,
            "reason": "restart_budget",
            "lag_flat_since": lag_flat_since,
        }
    return {
        "action": "restart",
        "flat_since": None,
        "restarts": restarts + [now],
        "reason": "stalled",
        "lag_flat_since": lag_flat_since,
    }


def _self_test() -> None:
    now = 1_000_000.0
    base = {"restarts": [], "prev_height": 10, "prev_cursor": 10, "flat_since": None}
    assert decide(now, 10, True, 10, 10, base)["action"] == "hold"
    assert decide(now, 500, False, None, 10, base)["action"] == "hold"
    first = decide(now, 500, True, 10, 10, {"restarts": []})
    assert first["action"] == "ok" and first["reason"] == "moving"
    moving = decide(now, 500, True, 11, 10, base)
    assert moving["action"] == "ok" and moving["reason"] == "moving"
    short = decide(now, 500, True, 10, 10, {**base, "flat_since": now - 30})
    assert short["action"] == "ok" and short["reason"] == "flat_short"
    stalled = decide(now, 500, True, 10, 10, {**base, "flat_since": now - STALL_SEC})
    assert stalled["action"] == "restart" and len(stalled["restarts"]) == 1
    budget = decide(
        now,
        500,
        True,
        10,
        10,
        {
            **base,
            "flat_since": now - STALL_SEC,
            "restarts": [now - 10, now - 20, now - 30],
        },
    )
    assert budget["action"] == "needs_human"
    old = decide(
        now,
        500,
        True,
        10,
        10,
        {
            **base,
            "flat_since": now - STALL_SEC,
            "restarts": [now - RESTART_WINDOW_SEC - 5] * 3,
        },
    )
    assert old["action"] == "restart"
    behind = decide(
        now, 500, True, 10, 10, {**base, "flat_since": now - STALL_SEC}, True
    )
    assert behind["action"] == "needs_upgrade" and behind["restarts"] == []
    down = decide(now, None, False, None, 10, base, False, True, False)
    assert down["action"] == "needs_human" and down["reason"] == "unit_down"
    # Node synced, chain still producing blocks, cursor stuck: not a catch-up.
    synced_stall = decide(
        now,
        500,
        True,
        12,
        10,
        {**base, "prev_height": 11, "prev_cursor": 10, "flat_since": now - STALL_SEC},
        False,
        False,
        True,
    )
    assert synced_stall["action"] == "needs_human"
    assert synced_stall["reason"] == "cursor_stalled"
    synced_moving = decide(
        now,
        500,
        True,
        12,
        11,
        {**base, "prev_height": 11, "prev_cursor": 10},
        False,
        False,
        True,
    )
    assert synced_moving["action"] == "ok" and synced_moving["reason"] == "moving"
    catching_up = decide(
        now,
        500,
        True,
        12,
        10,
        {**base, "prev_height": 11, "prev_cursor": 10},
        False,
        False,
        False,
    )
    assert catching_up["action"] == "ok" and catching_up["reason"] == "moving"
    shrinking = decide(
        now,
        500,
        True,
        12,
        11,
        {**base, "prev_height": 11, "prev_cursor": 10, "prev_lag": 5100},
        False,
        False,
        True,
        5011,
    )
    assert shrinking["action"] == "ok" and shrinking["reason"] == "moving"
    assert shrinking["lag_flat_since"] is None
    lag_stuck = decide(
        now,
        500,
        True,
        20,
        11,
        {
            **base,
            "prev_height": 12,
            "prev_cursor": 10,
            "prev_lag": 4000,
            "lag_flat_since": now - LAG_STALL_SEC,
        },
        False,
        False,
        True,
        4020,
    )
    assert lag_stuck["action"] == "needs_human" and lag_stuck["reason"] == "lag"
    print("self-test ok")


def _rpc_header(url: str) -> tuple[int | None, int | None]:
    body = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": "freshness",
            "method": "block",
            "params": {"finality": "final"},
        }
    ).encode()
    req = urllib.request.Request(
        url, data=body, headers={"content-type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.load(resp)
    except Exception:
        return None, None
    header = payload.get("result", {}).get("header", {})
    try:
        height = int(header["height"])
    except (KeyError, TypeError, ValueError):
        height = None
    try:
        protocol = int(header["latest_protocol_version"])
    except (KeyError, TypeError, ValueError):
        protocol = None
    return height, protocol


def _cursor() -> int | None:
    try:
        db_url = DB_URL_FILE.read_text().strip()
    except OSError:
        return None
    if not db_url:
        return None
    try:
        out = subprocess.check_output(
            [
                "psql",
                db_url,
                "-tAc",
                "SELECT block_num FROM cursors WHERE id = 'indexer'",
            ],
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    text = out.strip()
    if not text:
        return None
    try:
        return int(text)
    except ValueError:
        return None


def _uptime_sec(now: float) -> float | None:
    try:
        out = subprocess.check_output(
            [
                "systemctl",
                "show",
                UNIT,
                "-p",
                "ActiveState",
                "-p",
                "ActiveEnterTimestamp",
                "--timestamp=unix",
            ],
            text=True,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    fields = {}
    for line in out.splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            fields[key] = value
    if fields.get("ActiveState") not in ("active", "activating"):
        return None
    raw = (fields.get("ActiveEnterTimestamp") or "").strip().lstrip("@")
    try:
        entered = float(raw)
    except ValueError:
        return None
    if entered <= 0:
        return None
    return max(0.0, now - entered)


def _unit_down() -> bool:
    try:
        out = subprocess.check_output(
            ["systemctl", "show", UNIT, "-p", "ActiveState"],
            text=True,
        )
    except (OSError, subprocess.CalledProcessError):
        return True
    state = ""
    for line in out.splitlines():
        if line.startswith("ActiveState="):
            state = line.split("=", 1)[1].strip()
    return state not in ("active", "activating")


def _rpc_synced(url: str) -> bool:
    body = json.dumps(
        {"jsonrpc": "2.0", "id": "freshness", "method": "status", "params": []}
    ).encode()
    req = urllib.request.Request(
        url, data=body, headers={"content-type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            payload = json.load(resp)
    except Exception:
        return False
    syncing = payload.get("result", {}).get("sync_info", {}).get("syncing")
    return syncing is False


def _load_state() -> dict:
    try:
        return json.loads(STATE_PATH.read_text())
    except (OSError, json.JSONDecodeError):
        return {}


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    os.chmod(tmp, 0o644)
    tmp.replace(path)


def _alert(health: dict) -> None:
    message = (
        f"indexer freshness {health['action']} "
        f"cursor={health.get('cursor')} height={health.get('height')} "
        f"reason={health.get('reason')}"
    )
    subprocess.run(
        ["logger", "-t", "indexer-freshness", "-p", "user.err", message],
        check=False,
    )
    try:
        url = ALERT_URL_FILE.read_text().strip()
    except OSError:
        return
    if not url:
        return
    req = urllib.request.Request(
        url,
        data=json.dumps(health).encode(),
        headers={"content-type": "application/json"},
    )
    try:
        urllib.request.urlopen(req, timeout=8).close()
    except Exception:
        return


def run(now: float | None = None) -> dict:
    now = time.time() if now is None else now
    state = _load_state()
    uptime = _uptime_sec(now)
    height, local_protocol = _rpc_header(RPC_URL)
    cursor = _cursor()
    public, public_protocol = _rpc_header(PUBLIC_RPC_URL)
    if local_protocol is None:
        local_protocol = _recorded_protocol()
    protocol_behind = (
        local_protocol is not None
        and public_protocol is not None
        and public_protocol > local_protocol
    )
    choice = decide(
        now,
        uptime,
        height is not None,
        height,
        cursor,
        state,
        protocol_behind,
        _unit_down(),
        _rpc_synced(RPC_URL),
        public,
    )
    state.update(
        {
            "prev_height": height if height is not None else state.get("prev_height"),
            "prev_cursor": cursor if cursor is not None else state.get("prev_cursor"),
            "flat_since": choice["flat_since"],
            "restarts": choice["restarts"],
            "lag_flat_since": choice["lag_flat_since"],
            "prev_lag": (
                max(0, public - cursor)
                if public is not None and cursor is not None
                else state.get("prev_lag")
            ),
        }
    )
    _write_json(STATE_PATH, state)
    if local_protocol is not None:
        _remember_protocol(local_protocol)
    lag = None
    if public is not None and cursor is not None:
        lag = max(0, public - cursor)
    flat_for = None
    if choice["flat_since"] is not None:
        flat_for = round(now - choice["flat_since"], 1)
    health = {
        "action": choice["action"],
        "reason": choice["reason"],
        "cursor": cursor,
        "height": height,
        "public_tip": public,
        "protocol": local_protocol,
        "public_protocol": public_protocol,
        "lag_blocks": lag,
        "flat_for_seconds": flat_for,
        "needs_human": choice["action"] in ("needs_human", "needs_upgrade"),
        "restarts_in_window": len(choice["restarts"]),
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
    }
    _write_json(HEALTH_PATH, health)
    if choice["action"] in ("restart", "needs_human", "needs_upgrade"):
        _alert(health)
    if choice["action"] == "restart":
        subprocess.run(
            ["systemctl", "restart", "--no-block", UNIT],
            check=False,
        )
    if choice["action"] == "needs_upgrade" and UPGRADE_BIN.exists():
        subprocess.run(
            [str(UPGRADE_BIN), "--protocol-check"],
            check=False,
        )
    return health


def _recorded_protocol() -> int | None:
    try:
        payload = json.loads(NEARCORE_STATE.read_text())
    except (OSError, json.JSONDecodeError):
        return None
    try:
        return int(payload.get("protocol"))
    except (TypeError, ValueError):
        return None


def _remember_protocol(protocol: int) -> None:
    try:
        payload = json.loads(NEARCORE_STATE.read_text())
    except (OSError, json.JSONDecodeError):
        payload = {}
    if payload.get("protocol") == protocol:
        return
    payload["protocol"] = protocol
    _write_json(NEARCORE_STATE, payload)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        _self_test()
        return
    health = run()
    print(
        f"{health['action']} reason={health['reason']} "
        f"cursor={health['cursor']} height={health['height']} "
        f"lag={health['lag_blocks']}"
    )


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
