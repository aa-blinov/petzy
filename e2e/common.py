"""What the e2e checks share: a phone-sized browser, a sign-in as the demo owner, the API from inside the page, and PASS/FAIL lines."""

import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from playwright.async_api import BrowserType, async_playwright  # noqa: F401  (re-exported to the checks)
from seed_demo import DEMO_PASSWORD  # the demo account of the local stack

BASE = os.environ.get("PETZY_E2E_BASE", "http://localhost:3000")
_CHROME_PATH = Path("/usr/bin/google-chrome")
_CUSTOM_LAUNCH_KWARGS = {"proxy", "executable_path", "args", "env", "downloads_path"}
_fails = []


class _SharedBrowser:
    """Proxy over a CDP-connected Browser so close() only disconnects this check and closes its contexts."""

    def __init__(self, browser):
        self._browser = browser
        self._contexts = []

    def __getattr__(self, name):
        return getattr(self._browser, name)

    async def new_context(self, **kwargs):
        ctx = await self._browser.new_context(**kwargs)
        self._contexts.append(ctx)
        return ctx

    async def new_page(self, **kwargs):
        pg = await self._browser.new_page(**kwargs)
        self._contexts.append(pg.context)
        return pg

    async def close(self):
        for ctx in self._contexts:
            try:
                await ctx.close()
            except Exception:
                pass
        self._contexts.clear()
        try:
            await self._browser.close()
        except Exception:
            pass


_orig_browser_launch = BrowserType.launch


async def _patched_browser_launch(self, **kwargs):
    cdp_url = os.environ.get("PETZY_E2E_CDP_URL")
    if self.name == "chromium":
        if cdp_url and not (_CUSTOM_LAUNCH_KWARGS & kwargs.keys()):
            browser = await self.connect_over_cdp(cdp_url)
            return _SharedBrowser(browser)
        if "channel" not in kwargs and "executable_path" not in kwargs and _CHROME_PATH.exists():
            kwargs["channel"] = "chrome"
    return await _orig_browser_launch(self, **kwargs)


BrowserType.launch = _patched_browser_launch


async def new_page(browser, dark=False, width=390, height=844, sw=True, init=None):
    ctx = await browser.new_context(
        viewport={"width": width, "height": height},
        has_touch=True,
        is_mobile=True,
        locale="ru-RU",
        color_scheme="dark" if dark else "light",
        service_workers="allow" if sw else "block",
    )
    # JavaScript to put in place before the app's own code runs, for a browser state the
    # stand cannot be talked into (a permission the headless one refuses to grant, a slow
    # service worker). It also installs anything that has to watch the page from its first
    # frame, which is too early to be done over the protocol afterwards.
    if init:
        await ctx.add_init_script(init)
    pg = await ctx.new_page()
    _track(pg)
    return ctx, pg


_INFLIGHT = {}
_DOM_QUIET_JS = """() => new Promise((resolve) => {
    const quietMs = 100;
    const start = Date.now();
    let last = Date.now();
    const observer = new MutationObserver(() => { last = Date.now(); });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const tick = () => {
        if (Date.now() - last >= quietMs || Date.now() - start > 3000) {
            observer.disconnect();
            resolve(true);
        } else {
            setTimeout(tick, 20);
        }
    };
    tick();
})"""


def _track(pg):
    """Count the requests a page has in flight, so that settle() knows when the page has finished asking the server."""
    count = [0]
    _INFLIGHT[pg] = count
    pg.on("request", lambda _r: count.__setitem__(0, count[0] + 1))
    pg.on("requestfinished", lambda _r: count.__setitem__(0, max(0, count[0] - 1)))
    pg.on("requestfailed", lambda _r: count.__setitem__(0, max(0, count[0] - 1)))


async def login(pg, user="demo", pet_prefix="Рекс"):
    # Origin header asks the backend for browser HttpOnly cookies instead of bare JSON tokens.
    resp = await pg.context.request.post(
        BASE + "/api/auth/login",
        headers={"Origin": BASE},
        data={"username": user, "password": DEMO_PASSWORD},
    )
    if not resp.ok:
        raise RuntimeError(f"Login failed for {user!r}: HTTP {resp.status}")
    pets_resp = await pg.context.request.get(BASE + "/api/pets")
    if not pets_resp.ok:
        raise RuntimeError(f"Failed to load pets for {user!r}: HTTP {pets_resp.status}")
    pets_data = await pets_resp.json()
    pets = [(p["name"], p["_id"]) for p in pets_data["pets"]]
    name, pet_id = next((n, i) for n, i in pets if n.startswith(pet_prefix))
    # Set the signed-in username and chosen pet on the app origin before React reads them, without rendering /login.
    await pg.goto(BASE + "/favicon.svg", wait_until="commit")
    await pg.evaluate(
        "([u, id, n]) => { localStorage.setItem('petzy:auth:username', u); localStorage.setItem('selectedPetId', JSON.stringify(id)); localStorage.setItem('selectedPetName', JSON.stringify(n)); }",
        [user, pet_id, name],
    )
    await pg.goto(BASE + "/", wait_until="domcontentloaded")
    return pet_id


async def api(pg, method, path, body=None):
    """The API from inside the page, with a retry on a dropped connection and on a page
    that is changing under the question.

    Two things used to end a check for a reason that had nothing to do with it. The stand
    runs a single gunicorn worker; when it was recycled mid-request the answer came back
    as an nginx 502 with no body, and the check fell over its own data. And a page that is
    still changing (a route that redirects right away) takes the question away with it.
    Both answer themselves on a second try; a real failure still fails.
    """
    for attempt in (1, 2, 3):
        try:
            answer = await pg.evaluate(
                """async ([m, p, b]) => { const r = await fetch('/api' + p, {method: m, credentials: 'include', headers: b ? {'Content-Type': 'application/json'} : {}, body: b ? JSON.stringify(b) : undefined});
                let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, json: j}; }""",
                [method, path, body],
            )
        except Exception:
            await pg.wait_for_timeout(500)
            continue
        if answer["json"] is not None or attempt == 3:
            return answer
        await pg.wait_for_timeout(500)
    return {"status": 0, "json": None}


async def wait_until(pg, done, timeout=15_000):
    """The page text once `done(text)` holds, or after the wait is up.

    A flat pause is a guess: too short and a slow answer is read as a refusal,
    too long and the whole suite pays for the slowest screen on every check.
    Waiting for the word the check is about is both faster and steadier.
    """
    deadline = time.monotonic() + timeout / 1000
    body = await pg.inner_text("body")
    while time.monotonic() < deadline:
        if done(body):
            return body
        await pg.wait_for_timeout(50)
        body = await pg.inner_text("body")
    return body


async def settle(pg, lead_ms=0):
    """Wait until the page has done what it started: no request in flight, and no change to the page for 150 ms.

    Five seconds at most. `lead_ms` lets a click start its request before the wait looks at the requests in flight.
    A page this helper did not open falls back to Playwright's own network-quiet wait.
    """
    if lead_ms:
        await pg.wait_for_timeout(lead_ms)
    count = _INFLIGHT.get(pg)
    if count is None:
        try:
            await pg.wait_for_load_state("networkidle", timeout=5000)
        except Exception:
            pass
        return
    deadline = time.monotonic() + 5
    while count[0] > 0 and time.monotonic() < deadline:
        await pg.wait_for_timeout(25)
    try:
        await pg.wait_for_function(_DOM_QUIET_JS, timeout=4000)
    except Exception:
        pass


async def animations_done(pg, timeout_ms=3000):
    """Wait until the page's running transitions and one-off animations have ended (a sheet or a wheel has slid into place).

    A spinner that turns forever is not waited for: it never ends, and it is no reason to keep the check waiting.
    """
    try:
        await pg.wait_for_function(
            "() => document.getAnimations().every((a) => a.playState !== 'running' "
            "|| a.effect.getTiming().iterations === Infinity)",
            timeout=timeout_ms,
        )
    except Exception:
        pass


async def wheel_settled(pg, timeout_ms=4000):
    """Wait until a picker's wheel has its chosen item and that item has stopped moving: the wheel has put itself in place."""
    chosen = pg.locator(".md-picker__item--active").first
    await chosen.wait_for(timeout=timeout_ms)
    last = None
    for _ in range(40):
        box = await chosen.bounding_box()
        if box and last and abs(box["y"] - last["y"]) < 0.5:
            return
        last = box
        await pg.wait_for_timeout(50)


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))
    if not ok:
        _fails.append(name)


def summary(title):
    print(f"== {title}: " + ("ALL PASS" if not _fails else f"{len(_fails)} FAILED"))


async def swipe_wheel(pg, ctx, column, items, up=True):
    """Turn a wheel of MdPicker by touch, as a finger does: `items` items up (or down)."""
    cdp = await ctx.new_cdp_session(pg)
    view = pg.locator(".md-picker__view").first
    band = await view.bounding_box()
    column_box = await pg.locator(".md-picker__column").nth(column).bounding_box()
    chosen = pg.locator(".md-picker__column").nth(column).locator(".md-picker__item--active").first
    h = (await chosen.bounding_box())["height"]
    x, y = column_box["x"] + column_box["width"] / 2, band["y"] + band["height"] / 2
    sign = -1 if up else 1
    drag = items * h + 10
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    steps = 10
    for i in range(1, steps + 1):
        await cdp.send(
            "Input.dispatchTouchEvent",
            {"type": "touchMove", "touchPoints": [{"x": x, "y": y + sign * i * drag / steps}]},
        )
        await pg.wait_for_timeout(16)
    await pg.wait_for_timeout(250)
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    await pg.wait_for_timeout(500)
