"""Nothing of the bottom bar paints over the page above it.

The active icon grows to 1.12 and its Material 3 indicator is drawn 4px above
the icon, which put the indicator's top edge above the top of the bar and a row
of its colour showed on the page. Half a pixel of layout is nothing and a
visible hairline on a phone, which is what the person saw.

Geometry cannot catch this: clipping the bar leaves the box exactly where it
was, it just stops the painting. So this looks at pixels by comparing the strip
just above the bar with the bar visible and with the bar temporarily hidden, so
page content of a similar apricot tone cannot cause a false positive.
"""

import asyncio
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "e2e"))
from common import BASE, check, login, new_page, summary  # noqa: E402
from PIL import Image  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

ROWS_ABOVE = 4  # the bar was over by under two pixels


async def main() -> int:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for width in (390, 360, 320):
            ctx, pg = await new_page(browser, width=width, height=844)
            await login(pg, "demo", "Рекс")
            await pg.goto(BASE + "/")
            await pg.wait_for_selector(".bottom-tab-bar-container", timeout=20000)
            await pg.wait_for_selector(".app-tab-bar__item--active", timeout=20000)
            await pg.wait_for_timeout(800)

            bar_top = await pg.evaluate(
                "() => Math.round(document.querySelector('.bottom-tab-bar-container').getBoundingClientRect().top)"
            )
            clip = {"x": 0, "y": bar_top - ROWS_ABOVE, "width": width, "height": ROWS_ABOVE}

            above_with_bar = Image.open(io.BytesIO(await pg.screenshot(clip=clip))).convert("RGB")
            await pg.evaluate(
                "() => { document.querySelector('.bottom-tab-bar-container').style.visibility = 'hidden'; }"
            )
            above_without_bar = Image.open(io.BytesIO(await pg.screenshot(clip=clip))).convert("RGB")
            await pg.evaluate("() => { document.querySelector('.bottom-tab-bar-container').style.visibility = ''; }")

            found = [
                (x, bar_top - ROWS_ABOVE + y, above_with_bar.getpixel((x, y)), above_without_bar.getpixel((x, y)))
                for y in range(above_with_bar.height)
                for x in range(above_with_bar.width)
                if any(
                    abs(a - b) > 2 for a, b in zip(above_with_bar.getpixel((x, y)), above_without_bar.getpixel((x, y)))
                )
            ]
            check(
                f"{width}px: над навбаром нет краски от самой панели",
                not found,
                f"панель нарисовала поверх страницы в {len(found)} пикселях над строкой {bar_top},"
                f" первый в {found[0] if found else None}",
            )
            await ctx.close()
        await browser.close()
    summary("the bottom bar paints nothing over the page")


asyncio.run(main())
