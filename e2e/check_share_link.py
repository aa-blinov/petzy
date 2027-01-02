"""A link to the card for a vet: made, opened with no sign-in in a clean browser, the PDF, taken back."""

import asyncio

from common import BASE, api, async_playwright, check, login, new_page, summary, settle


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        ctx, pg = await new_page(b, width=390, height=844, sw=False)
        rex = await login(pg, "demo", "Рекс")
        card = f"/pets/{rex}/medical-card"
        await pg.goto(BASE + card)
        await settle(pg)
        check(
            "the reading view offers «Показать врачу»",
            await pg.get_by_role("button", name="Показать врачу").count() == 1,
        )
        await pg.get_by_role("button", name="Показать врачу").click()
        await settle(pg, 150)
        t = await pg.inner_text("body")
        check(
            "the sheet says what it is and warns",
            "без входа" in t and "любой по ссылке" in t and "без вложенных файлов и страховки" in t,
        )
        await pg.get_by_role("button", name="1 день").click()
        await pg.get_by_role("button", name="Создать ссылку").click()
        await settle(pg, 150)
        url = await pg.get_by_test_id("share-url").inner_text()
        check(
            "the link is shown once as an address of this site",
            url.startswith(BASE + "/share/medical/") and len(url) > 60,
            url[:70],
        )
        check("with its end", "Действует до" in await pg.inner_text("body"))
        check("with an offline QR code svg", await pg.locator(".shsheet__qr svg").count() == 1)
        await pg.screenshot(path="sh_sheet.png")
        # a fresh browser: nobody is signed in
        ctx2, vet = await new_page(b, width=390, height=844, sw=False)
        await vet.goto(url)
        await settle(vet)
        t = await vet.inner_text("body")
        check(
            "a vet with no account sees the card",
            "Рекс" in t and "Нобивак" in t and "Аллергии" in t,
            t[:120].replace(chr(10), " | "),
        )
        check(
            "with no tab bar, no edit buttons and no pet switcher",
            await vet.locator(".app-tab-bar, .bottom-tab-bar-container").count() == 0
            and "Добавить" not in t
            and await vet.locator(".app-fab").count() == 0
            and await vet.locator(".medcard__add").count() == 0,
        )
        check(
            "with a PDF and without the link door",
            await vet.get_by_role("button", name="Скачать PDF").count() >= 1
            and await vet.get_by_role("button", name="Показать врачу").count() == 0,
        )
        check("it says until when", "Ссылка действует до" in t)
        check("the pet's name is the title of the page", (await vet.locator("h1").all_inner_texts()) == ["Рекс"])
        order = await vet.evaluate(
            "(() => { const top = s => document.querySelector(s)?.getBoundingClientRect().top; return [top('.medcard__stamp'), top('.medcard__attention'), top('#medcard-risks')]; })()"
        )
        check(
            "the date and the end of the link and what is overdue come before the allergies",
            all(v is not None for v in order) and order[0] < order[2] and order[1] < order[2],
            str(order),
        )
        check(
            "the full-width PDF button sits at the foot of the card",
            await vet.evaluate(
                "(() => { const b = [...document.querySelectorAll('button')].find(e => e.innerText.includes('Скачать PDF')); return b && b.getBoundingClientRect().top > document.querySelector('#medcard-life').getBoundingClientRect().bottom - 4; })()"
            ),
        )
        check("no search engines", await vet.locator("meta[name=robots]").count() == 1)
        async with vet.expect_download(timeout=20000) as dl:
            await vet.get_by_role("button", name="Скачать PDF").first.click()
        d = await dl.value
        check("the PDF downloads", d.suggested_filename.endswith(".pdf"), d.suggested_filename)
        await vet.screenshot(path="sh_vet.png")
        # take it back
        await pg.get_by_role("button", name="Отозвать").first.click()
        await settle(pg, 150)
        check("it asks before revoking", "Отозвать ссылку?" in await pg.inner_text("body"))
        await pg.locator("md-dialog[open] .md-dialog__action", has_text="Отозвать").last.click()
        await settle(pg, 150)
        await vet.reload()
        await settle(vet)
        check(
            "a revoked link says so and shows nothing",
            "Ссылка не действует" in await vet.inner_text("body") and "Нобивак" not in await vet.inner_text("body"),
        )
        # opt-in attached analysis/conclusion files
        docs = (await api(pg, "GET", f"/documents?pet_id={rex}"))["json"]["documents"]
        lab_doc = next((d for d in docs if d["category"] in ("lab_result", "conclusion")), None)
        ins_doc = next((d for d in docs if d["category"] == "insurance"), None)
        if lab_doc:
            await pg.get_by_text("Файлы анализов и заключений", exact=True).click()
            await settle(pg, 150)
            await pg.get_by_role("button", name="Создать ссылку").click()
            await settle(pg, 150)
            url_docs = await pg.get_by_test_id("share-url").inner_text()
            token_docs = url_docs.rsplit("/", 1)[-1]
            await vet.goto(url_docs)
            await settle(vet)
            doc_link = vet.locator(f'a[href*="/documents/{lab_doc["_id"]}"]')
            check("with the toggle on, analysis rows link to the file", await doc_link.count() == 1)
            lab_res = await vet.request.get(f"{BASE}/api/shared/medical-card/{token_docs}/documents/{lab_doc['_id']}")
            check("and the analysis file opens with no sign-in", lab_res.status == 200, str(lab_res.status))
            if ins_doc:
                ins_res = await vet.request.get(
                    f"{BASE}/api/shared/medical-card/{token_docs}/documents/{ins_doc['_id']}"
                )
                check("while insurance stays closed (404)", ins_res.status == 404, str(ins_res.status))
            await pg.get_by_role("button", name="Отозвать").first.click()
            await settle(pg, 150)
            await pg.locator("md-dialog[open] .md-dialog__action", has_text="Отозвать").last.click()
            await settle(pg, 150)
            gone_res = await vet.request.get(f"{BASE}/api/shared/medical-card/{token_docs}/documents/{lab_doc['_id']}")
            check("and revoking closes the analysis file too", gone_res.status == 404, str(gone_res.status))
        await ctx2.close()
        check("no horizontal scroll", await pg.evaluate("document.documentElement.scrollWidth - innerWidth") == 0)
        await b.close()
    summary("share link")


asyncio.run(main())
