"""On the feed the actions menu button sits at the card's right edge, and the date sits clear of it.

The round «+» may stand over the end of a date while the list is scrolled: that was the trade-off the owner asked for.
"""

import asyncio

from common import BASE, async_playwright, check, login, new_page, summary


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        ctx, pg = await new_page(browser, sw=False)
        await login(pg)
        await pg.goto(BASE + "/")
        rows = pg.locator(".swipeable-row--menu-visible", has=pg.locator(".swipeable-row__menu"))
        await rows.first.wait_for(timeout=15000)
        menu_gaps, date_gaps, date_tops, overlaps = [], [], [], []
        for i in range(await rows.count()):
            row = rows.nth(i)
            box = await row.bounding_box()
            menu = await row.locator(".swipeable-row__menu").bounding_box()
            menu_gaps.append(round(box["x"] + box["width"] - (menu["x"] + menu["width"]), 1))
            date = await row.locator(".feed-date").first.bounding_box()
            if date:
                date_gaps.append(round(menu["x"] - (date["x"] + date["width"]), 1))
                date_tops.append(round(date["y"] - box["y"], 1))
                overlaps.append(
                    date["y"] < menu["y"] + menu["height"]
                    and date["y"] + date["height"] > menu["y"]
                    and date["x"] < menu["x"] + menu["width"]
                    and date["x"] + date["width"] > menu["x"]
                )
        check(
            "each feed row's actions button sits at its right edge",
            bool(menu_gaps) and max(menu_gaps) <= 16,
            f"gaps {menu_gaps}",
        )
        check(
            "each feed row's date sits at its top right, clear of the actions button",
            bool(date_gaps) and all(g >= -1 for g in date_gaps) and all(t <= 36 for t in date_tops),
            f"menu gaps {date_gaps}, tops {date_tops}",
        )
        check(
            "the date never runs into the actions button", bool(overlaps) and not any(overlaps), f"overlaps {overlaps}"
        )
        await browser.close()
    summary("feed actions button and date")


asyncio.run(main())
