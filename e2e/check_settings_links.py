"""Settings: «Данные для врача» and «Ссылки на медкарту»: every live link of every pet in one place, taken back with a confirmation.

Reads the page's own count and the section of the pet whose link it takes back, so links left on
the stand by anything else change neither the answer nor the run. The empty state is spoken about
only when the account really has no links left: someone else's link on the stand is data, and a
check does not take it down to reach its own assertion.
"""

import asyncio

from common import BASE, api, async_playwright, check, login, new_page, summary, settle


def count_of(text: str) -> int:
    return int(text.rsplit(":", 1)[-1].strip())


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        ctx, pg = await new_page(b, width=390, height=844, sw=False)
        rex = await login(pg, "demo", "Рекс")
        pets = (await api(pg, "GET", "/pets"))["json"]["pets"]
        murzik = next(q["_id"] for q in pets if q["name"].startswith("Мурзик"))
        made = []
        try:
            for pid in (rex, murzik):
                r = await api(pg, "POST", f"/pets/{pid}/medical-card/shares", {"days": 7})
                made.append((pid, r["json"]["share"]["id"]))
            await pg.goto(BASE + "/settings")
            await settle(pg)
            body = await pg.inner_text("body")
            check(
                "Settings has both rows in the «Питомец» group",
                "Данные для врача" in body and "Ссылки на медкарту" in body and "Питомец" in body,
            )
            await pg.get_by_text("Данные для врача", exact=True).click()
            await settle(pg, 150)
            check(
                "«Данные для врача» opens the profile of the chosen pet",
                "/medical-profile" in pg.url,
                pg.url.replace(BASE, ""),
            )
            await pg.goto(BASE + "/settings")
            await settle(pg)
            await pg.get_by_text("Ссылки на медкарту", exact=True).click()
            await settle(pg, 150)
            check(
                "«Ссылки на медкарту» opens its page",
                pg.url.endswith("/settings/medical-links"),
                pg.url.replace(BASE, ""),
            )
            body = await pg.inner_text("body")
            check(
                "both pets' links are listed under their names",
                "Рекс" in body and "Мурзик" in body and body.count("Отозвать") >= 2,
                body[:200].replace(chr(10), " | "),
            )
            # The maker is named by the name they go by (the demo account is «Анна»), by the login when there is none.
            check(
                "each says until when and who made it", "До " in body and ("Кто: Анна" in body or "Кто: demo" in body)
            )
            revoke_box = await pg.get_by_role("button", name="Отозвать").first.bounding_box()
            check(
                "«Отозвать» is a 44px target",
                revoke_box is not None and revoke_box["height"] >= 44 and revoke_box["width"] >= 44,
                str(revoke_box),
            )
            await pg.screenshot(path="ml_page.png")
            total = count_of(await pg.locator('[data-testid="medlinks-count"]').inner_text())
            rex_row = pg.locator('section[aria-label="Рекс"]').get_by_role("button", name="Отозвать").first
            # taking one back asks first
            await rex_row.click()
            await settle(pg, 150)
            check("it asks before taking a link back", "Отозвать ссылку?" in await pg.inner_text("body"))
            await pg.get_by_role("button", name="Оставить").click()
            await settle(pg, 150)
            check(
                "«Оставить» changes nothing",
                count_of(await pg.locator('[data-testid="medlinks-count"]').inner_text()) == total
                and len((await api(pg, "GET", f"/pets/{rex}/medical-card/shares"))["json"]["shares"]) > 0,
            )
            await rex_row.click()
            await settle(pg, 150)
            await pg.locator("md-dialog[open] .md-dialog__action", has_text="Отозвать").last.click()
            await settle(pg, 150)
            left = [
                len((await api(pg, "GET", f"/pets/{pid}/medical-card/shares"))["json"]["shares"]) for pid, _ in made
            ]
            after = count_of(await pg.locator('[data-testid="medlinks-count"]').inner_text())
            # Rex's side lost exactly one link, the other pet's is where it was: whatever else the
            # stand carried, the count of the page moved by one and not by the list it started with.
            check("the confirmed one is revoked and the other stays", after == total - 1, f"{total} → {after}, {left}")
            check(
                "the other pet's link is untouched",
                left[1] > 0
                and made[1][1]
                in [s["id"] for s in (await api(pg, "GET", f"/pets/{murzik}/medical-card/shares"))["json"]["shares"]],
                str(left),
            )
            check("no horizontal scroll", await pg.evaluate("document.documentElement.scrollWidth - innerWidth") == 0)
            # the empty state, said only where it is true
            for pid, sid in made:
                await api(pg, "DELETE", f"/pets/{pid}/medical-card/shares/{sid}")
            await pg.reload()
            await settle(pg)
            body = await pg.inner_text("body")
            cnt = pg.locator('[data-testid="medlinks-count"]')
            left_total = count_of(await cnt.inner_text()) if await cnt.count() else 0
            if left_total == 0:
                check(
                    "with none left it says so and points to the card",
                    "Здесь будут ссылки на медкарты" in body and "Открыть медкарту" in body,
                )
            else:
                print(f"NOTE someone else's {left_total} links are on the stand, the empty state was not reached for")
        finally:
            for pid, sid in made:
                await api(pg, "DELETE", f"/pets/{pid}/medical-card/shares/{sid}")
        await b.close()
    summary("settings and links")


asyncio.run(main())
