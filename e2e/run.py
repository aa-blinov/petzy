"""Run the browser checks and say which failed, and how long each took.

    .venv/bin/python e2e/run.py            # all of them
    .venv/bin/python e2e/run.py share      # the ones with «share» in the name

They need the local stack up with the demo data (see e2e/README.md). Each check signs in once.
A sign-in is allowed five times a minute per address, and every check comes from the same one,
so between them the runner asks the stand to put the counters back to zero
(POST /api/dev/reset-limits, local stand only) instead of waiting. An older stand without that
endpoint still needs the pause.

With two stands (PETZY_E2E_BASES=http://localhost:3000,http://localhost:3001) there is one line of
checks per stand, and each check takes whichever line is free next. A check runs on one stand only,
and the stands share nothing (their own database, files and counters), so the lines cannot get in
each other's way.
"""

import json
import os
import queue
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from seed_demo import DEMO_PASSWORD  # noqa: E402

_CHROME_PATH = Path("/usr/bin/google-chrome")

here = Path(__file__).resolve().parent
DEFAULT_BASE = os.environ.get("PETZY_E2E_BASE", "http://localhost:3000")
BASES = [base.strip() for base in os.environ.get("PETZY_E2E_BASES", DEFAULT_BASE).split(",") if base.strip()]
multi = len(BASES) > 1
only = sys.argv[1] if len(sys.argv) > 1 else ""

# The names the checks make their throwaway pets under (check_weight, check_record_save and the
# rest). Anything else on the stand was put there by a person and is none of the runner's business.
SCRATCH = ("Тест-М", "Тест-М-2", "Тест-К")


def _reset_limits(base: str) -> bool:
    """The stand's request counters back to zero. False when it has no such endpoint."""
    request = urllib.request.Request(base + "/api/dev/reset-limits", method="POST")
    try:
        with urllib.request.urlopen(request, timeout=10) as answer:
            return answer.status == 200
    except (urllib.error.URLError, OSError):
        return False


def _clean_scratch(base: str) -> tuple[list[str], bool]:
    """The throwaway pets a check left behind, removed before anything runs.

    Most checks make their own «Тест-М» and then take the first pet of that name off the server,
    so one leftover is enough: every run after it measures a pet from an earlier run and leaves
    its own behind instead. That stale pet has already failed a run of check_card_gaps twice,
    for a reason that had nothing to do with the check. Returns what it removed, for the log, and
    whether the stand has its demo owner at all: a stand that answers without one was never seeded.

    The sign-in is over HTTP with the returned token rather than through the browser: the runner
    is already outside one, and the stand's five sign-ins a minute are the checks' to spend."""
    token = None

    def call(method: str, path: str, body=None):
        nonlocal token
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Content-Type": "application/json"} if data else {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(base + "/api" + path, data=data, headers=headers, method=method)
        with urllib.request.urlopen(request, timeout=15) as answer:
            got = json.loads(answer.read() or b"{}")
            if isinstance(got, dict) and got.get("access_token"):
                token = got["access_token"]
            return got

    try:
        call("POST", "/auth/login", {"username": "demo", "password": DEMO_PASSWORD})
        pets = call("GET", "/pets").get("pets", [])
    except urllib.error.HTTPError as answer:
        # Answered, but the demo sign-in is refused. Five sign-ins a minute refused with 429 say
        # nothing about the data, so those go on to the checks as they are.
        return [], answer.code == 429
    except (urllib.error.URLError, OSError, ValueError):
        return [], True  # the stand is not up yet: the checks will say so themselves, with a better message
    removed = []
    for pet in pets:
        if pet.get("name") in SCRATCH:
            call("DELETE", f"/pets/{pet['_id']}")
            removed.append(pet["name"])
    return removed, True


# Verified pure read-only checks: safe to run two at a time per stand without DB or scratch-pet conflicts.
READ_ONLY_CHECKS = frozenset(
    {
        "check_dividers.py",
        "check_choice_marks.py",
        "check_form_rhythm.py",
        "check_bar_chrome_toolbar.py",
        "check_swipe_back.py",
        "check_pull_to_refresh.py",
        "check_bar_stays.py",
        "check_records_sheet_scroll.py",
        "check_tab_bar.py",
        "check_pet_look.py",
        "check_medcard_tiles.py",
        "check_accent_contrast.py",
        "check_medcard_summary.py",
        "check_help_labels.py",
        "check_nginx_headers.py",
    }
)

checks = [path for path in sorted(here.glob("check_*.py")) if only in path.name]
ro_work: queue.Queue = queue.Queue()
rw_work: queue.Queue = queue.Queue()
for path in checks:
    (ro_work if path.name in READ_ONLY_CHECKS else rw_work).put(path)

can_reset: dict[str, bool] = {}
for base in BASES:
    can_reset[base] = _reset_limits(base)
    removed, seeded = _clean_scratch(base)
    if not seeded:
        sys.exit(f"== стенд {base} отвечает, но демо-входа на нём нет: засейте его scripts/seed_demo.py --base {base}")
    if removed:
        where = f" ({base})" if multi else ""
        print(f"== убраны питомцы, оставшиеся от прошлого прогона{where}: " + ", ".join(removed), flush=True)

results_lock = threading.Lock()
failed: list[str] = []
skips: list[str] = []
took: list[tuple[float, str]] = []


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _launch_shared_browser(pw, port: int):
    channel = "chrome" if _CHROME_PATH.exists() else None
    return pw.chromium.launch(channel=channel, args=[f"--remote-debugging-port={port}"])


def _run_one(base: str, cdp_url: str, path: Path) -> None:
    started = time.monotonic()
    env = {**os.environ, "PETZY_E2E_BASE": base, "PETZY_E2E_CDP_URL": cdp_url}
    result = subprocess.run([sys.executable, str(path)], capture_output=True, text=True, env=env)
    seconds = time.monotonic() - started
    lines = [line for line in result.stdout.splitlines() if line.startswith(("PASS", "FAIL", "==", "SKIP", "NOTE"))]
    # A check that says it skipped is not a failure: it refuses by design and says why (the
    # medications check will not run at a day's edge). Counted as a failure it stopped the push
    # hook every night between 23:55 and 00:05.
    skipped = any(line.startswith("SKIP") for line in lines)
    bad = (
        result.returncode != 0
        or any(line.startswith("FAIL") for line in lines)
        or not (skipped or any("ALL PASS" in line for line in lines))
    )
    with results_lock:
        took.append((seconds, path.name))
        if skipped:
            skips.append(path.name)
        print(f"## {path.name}  ({seconds:.1f}s)" + (f"  [{base}]" if multi else ""), flush=True)
        print("\n".join(lines) or result.stdout[-400:], flush=True)
        if bad:
            failed.append(path.name)
            if result.returncode != 0:
                print(result.stderr[-600:], flush=True)


def lane(base: str) -> None:
    """Runs pure read-only checks with 2 gentle workers first, then mutating checks sequentially on one shared Chrome."""
    port = _free_port()
    cdp_url = f"http://127.0.0.1:{port}"
    with sync_playwright() as pw:
        browser = _launch_shared_browser(pw, port)
        browser_lock = threading.Lock()
        try:

            def _ensure_browser():
                with browser_lock:
                    nonlocal browser
                    if not browser.is_connected():
                        try:
                            browser.close()
                        except Exception:
                            pass
                        browser = _launch_shared_browser(pw, port)

            def _ro_worker(first_worker: bool) -> None:
                first = first_worker
                while True:
                    try:
                        path = ro_work.get_nowait()
                    except queue.Empty:
                        return
                    if not first and not (can_reset[base] and _reset_limits(base)):
                        time.sleep(15)
                    first = False
                    _ensure_browser()
                    _run_one(base, cdp_url, path)

            ro_threads = [threading.Thread(target=_ro_worker, args=(i == 0,), daemon=True) for i in range(2)]
            for t in ro_threads:
                t.start()
            for t in ro_threads:
                t.join()

            first = not checks or ro_work.qsize() == 0
            while True:
                try:
                    path = rw_work.get_nowait()
                except queue.Empty:
                    return
                if not first and not (can_reset[base] and _reset_limits(base)):
                    time.sleep(15)
                first = False
                _ensure_browser()
                _run_one(base, cdp_url, path)
        finally:
            try:
                browser.close()
            except Exception:
                pass


started_all = time.monotonic()
threads = [threading.Thread(target=lane, args=(base,), daemon=True) for base in BASES]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
elapsed = time.monotonic() - started_all
print(f"\n== {len(checks)} checks in {elapsed:.0f}s" + (f" on {len(BASES)} stands" if multi else ""))
print("== slowest: " + ", ".join(f"{name} {seconds:.0f}s" for seconds, name in sorted(took, reverse=True)[:5]))
if failed:
    print("FAILED: " + ", ".join(failed))
elif skips:
    print("ALL PASS, skipped: " + ", ".join(sorted(skips)))
else:
    print("ALL PASS")
sys.exit(1 if failed else 0)
