"""Small things on the account and help screens that a person notices at once.

Each rule here is one of the little findings of the audit: an error that lived
only in a toast, a screen whose state was not said aloud, a search that closed
what had been opened by hand, a document with no list of its sections. The
check signs in once (the stand allows five sign-ins a minute) and touches
nothing of the demo account's own data: the password and email screens are
only read, never saved.
"""

import asyncio

from common import BASE, async_playwright, check, login, new_page, summary, settle


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        ctx, pg = await new_page(b, width=390, height=844, sw=False)

        # An empty field is said under the field after submit, and stays there: a toast is
        # gone before the eye gets back to the form. While switching focus or typing, the
        # fields themselves must stay completely static (no vertical jump).
        await pg.goto(BASE + "/login")
        await settle(pg)

        measure_login = """() => {
            const fields = [...document.querySelectorAll('.md-form-item__field')].map((el) => {
                const r = el.getBoundingClientRect();
                return { top: r.top, height: r.height };
            });
            const forgot = document.querySelector('a[href="/forgot-password"]');
            return {
                fields,
                forgotTop: forgot ? forgot.getBoundingClientRect().top : null,
            };
        }"""
        base_pos = await pg.evaluate(measure_login)
        username_input = pg.locator("input[autocomplete='username']")
        password_input = pg.locator("input[autocomplete='current-password']")

        def check_static(label: str, pos: dict) -> None:
            deltas = [abs(a["top"] - b["top"]) for a, b in zip(pos["fields"], base_pos["fields"])]
            h_deltas = [abs(a["height"] - b["height"]) for a, b in zip(pos["fields"], base_pos["fields"])]
            f_delta = (
                abs(pos["forgotTop"] - base_pos["forgotTop"])
                if pos["forgotTop"] is not None and base_pos["forgotTop"] is not None
                else 0
            )
            max_top = max(deltas + [f_delta]) if deltas else f_delta
            max_h = max(h_deltas) if h_deltas else 0
            check(
                f"sign-in fields stay static ({label})",
                max_top <= 0.5 and max_h <= 0.5,
                f"max dTop={max_top:.2f}px, max dH={max_h:.2f}px",
            )

        await username_input.click()
        await settle(pg, 150)
        await password_input.click()
        await settle(pg, 150)
        await username_input.click()
        await settle(pg, 150)
        switch_text = await pg.inner_text("body")
        check(
            "switching between empty sign-in fields does not flash errors",
            "Введите логин" not in switch_text and "Введите пароль" not in switch_text,
            switch_text[:200].replace("\n", " | "),
        )
        check_static("after focus switch", await pg.evaluate(measure_login))

        # Simulate mobile keyboard opening and closing via visualViewport height.
        await pg.evaluate(
            """() => {
                if (window.__realVvHeight === undefined) window.__realVvHeight = window.visualViewport.height;
                Object.defineProperty(VisualViewport.prototype, 'height', {
                    get: () => window.__realVvHeight - 300,
                    configurable: true,
                });
                window.visualViewport.dispatchEvent(new Event('resize'));
            }"""
        )
        await settle(pg, 150)
        check_static("with keyboard open", await pg.evaluate(measure_login))
        await pg.evaluate(
            """() => {
                Object.defineProperty(VisualViewport.prototype, 'height', {
                    get: () => window.__realVvHeight,
                    configurable: true,
                });
                window.visualViewport.dispatchEvent(new Event('resize'));
            }"""
        )
        await settle(pg, 150)
        check_static("with keyboard closed", await pg.evaluate(measure_login))

        await pg.get_by_role("button", name="Войти").click()
        await settle(pg, 150)
        text = await pg.inner_text("body")
        check(
            "an empty sign-in form says under the field what is missing",
            "Введите логин" in text and "Введите пароль" in text,
            text[:200].replace("\n", " | "),
        )
        check(
            "and the field itself is marked for a screen reader",
            await pg.get_by_label("Логин").first.get_attribute("aria-invalid") == "true",
        )
        check_static("after empty submit", await pg.evaluate(measure_login))
        # The message survives what comes next on the page, which a toast did not.
        # By the label, not by the placeholder: an empty submit shows the field's error, and the error
        # says the same words the placeholder did, so the placeholder is gone while it stands.
        await pg.get_by_label("Логин").fill("demo")
        await pg.wait_for_timeout(400)
        check(
            "and it is still there after the next change",
            "Введите пароль" in await pg.inner_text("body"),
        )
        check_static("after typing username", await pg.evaluate(measure_login))

        # The same on the recovery screen, plus a way to sign up for someone
        # who has no account yet.
        await pg.goto(BASE + "/forgot-password")
        await settle(pg)
        await pg.get_by_role("button", name="Отправить ссылку").click()
        await settle(pg, 150)
        check(
            "an empty recovery form says it under the field",
            "Введите логин или почту" in await pg.inner_text("body"),
        )
        check(
            "and there is a way to sign up for someone without an account",
            await pg.get_by_role("link", name="Создать аккаунт").count() == 1,
        )

        # The sign-up form asks before it drops five typed fields.
        await pg.goto(BASE + "/register")
        await settle(pg)
        consent_links = pg.locator('a[href="/consent"][target="_blank"], a[href="/privacy"][target="_blank"]')
        consent_labels = [await consent_links.nth(i).get_attribute("aria-label") or "" for i in range(2)]
        check(
            "the consent links say they open in a new tab",
            await consent_links.count() == 2 and all("откроется в новой вкладке" in label for label in consent_labels),
        )
        await pg.get_by_placeholder("например, vera").fill("e2e-form")
        await pg.wait_for_timeout(300)
        await pg.get_by_role("link", name="Войти").first.click()
        await settle(pg, 150)
        check(
            "leaving a filled sign-up form asks first",
            await pg.get_by_text("Не сохранить изменения?").count() == 1,
        )
        await pg.get_by_role("button", name="Остаться").click()
        await settle(pg, 150)

        await login(pg)

        # Help: a search that finds nothing says so, a search that finds
        # something says how much, and clearing the line leaves open what was
        # opened by hand.
        await pg.goto(BASE + "/help")
        await settle(pg)
        first_item = pg.locator("details.help-item").first
        await first_item.locator("summary").click()
        await settle(pg, 150)
        was_open = await first_item.evaluate("el => el.open")
        await pg.get_by_label("Поиск по справке").fill("ветеринар")
        await pg.wait_for_timeout(600)
        check("a search says how much it found", "Найдено:" in await pg.inner_text("body"))
        await pg.get_by_label("Поиск по справке").fill("")
        await pg.wait_for_timeout(600)
        check(
            "clearing the search leaves what the person opened open",
            was_open and await first_item.evaluate("el => el.open"),
        )
        await pg.get_by_label("Поиск по справке").fill("щосьтакогоє")
        await pg.wait_for_timeout(600)
        check(
            "a search that finds nothing says so",
            "Ничего не нашлось" in await pg.inner_text("body"),
        )

        # The email screen: a refusal is said under the field that caused it.
        await pg.goto(BASE + "/settings/email")
        await settle(pg)
        # Near the limit the field says how much is left, instead of typing
        # quietly stopping at 254.
        await pg.get_by_label("Почта", exact=True).fill("a" * 210 + "@example.com")
        await pg.wait_for_timeout(400)
        check(
            "the address field counts what is typed near the limit",
            await pg.locator(".field-counter").count() == 1,
            (await pg.inner_text(".field-note"))[:80] if await pg.locator(".field-note").count() else "no note",
        )
        await pg.get_by_label("Почта", exact=True).fill("")
        await pg.wait_for_timeout(300)
        await pg.get_by_label("Текущий пароль").fill("точно-не-пароль")
        await pg.get_by_role("button", name="Сохранить и подтвердить").click()
        await pg.locator(".field-error").first.wait_for(timeout=8000)
        check(
            "a refused save is said under the password field, not only in a toast",
            await pg.locator(".field-error").count() >= 1,
            (await pg.inner_text("body"))[:200].replace("\n", " | "),
        )
        check(
            "and the password field is marked",
            await pg.get_by_label("Текущий пароль").get_attribute("aria-invalid") == "true",
        )
        check(
            "the delete button is there even with no address set",
            await pg.get_by_role("button", name="Удалить почту").count() == 1,
        )
        await pg.get_by_label("Текущий пароль").fill("")

        # The password screen: the rules are said, and leaving asks.
        await pg.goto(BASE + "/settings/password")
        await settle(pg)
        # The bound bcrypt keeps is in bytes, but that is a fact about the hash, not about a
        # password: the rules under the field are said the way the server says them.
        rules = await pg.inner_text("body")
        check(
            "the password rules are said without the hash's own words",
            "байт" not in rules and "От 8 символов" in rules,
            [line for line in rules.split(chr(10)) if "символ" in line][:2],
        )
        await pg.get_by_label("Новый пароль", exact=True).fill("коротк")
        await pg.get_by_label("Новый пароль", exact=True).blur()
        await pg.wait_for_timeout(400)
        check(
            "a short password is said under the field",
            "Не короче 8 символов" in await pg.inner_text("body"),
        )
        await pg.get_by_label("Новый пароль", exact=True).fill("")
        await pg.get_by_label("Новый пароль", exact=True).fill("")

        # The privacy policy: the sections are listed, and the edition number
        # of the same day is not lost.
        await pg.goto(BASE + "/privacy")
        await settle(pg)
        check(
            "the policy lists its sections",
            await pg.get_by_role("navigation", name="Разделы политики").count() == 1,
        )
        check(
            "and each section can be reached from the list",
            await pg.locator('nav[aria-label="Разделы политики"] a').count() >= 8,
        )
        body = await pg.inner_text("body")
        check(
            "the edition keeps its number when the date is the same day",
            "редакция" in body and "Редакция от" in body,
            body[:160].replace("\n", " | "),
        )
        await b.close()
    summary("account screens details")


asyncio.run(main())
