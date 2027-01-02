# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

The application is a Progressive Web App that installs on a phone (React 18, TypeScript, Vite, antd-mobile) over a Flask API and MongoDB. It has an MCP server for assistants, a service that sends the reminders, and a nightly backup of the database into object storage. The interface is Russian, and there is no localisation.

## Users

A family that looks after one pet together: several people record feeding, weight, litter and medicines from a phone, often on the go and with one hand. The owner invites the others, and the pet and its records are shared by everyone who has access.

The second situation: showing the data to a vet at the appointment, from the phone screen or as a PDF.

## Product Purpose

A pet health diary as a PWA that installs on a phone. It replaces the chats and the notes: everything the family records about the pet is in one place and visible to everyone.

Success for the user: nobody forgot and nobody gave a medicine twice, and at the appointment the data the vet needs is found in seconds. Success for the product: the diary stays the one place the family writes in.

## Positioning

One shared place for the family, where the pet's events, the medication courses with their schedule and reminders, and the medical card for the vet come together. The medical card and the PDF are assembled from the records and the pet's profile rather than filled in as a separate questionnaire. The catalogue of built-in events is picked for the kind of animal, the family adds its own event types, and the owner tunes the pet's look to its character.

The medical card is the part a neighbour cannot copy by adding a form. It reads the records, the profile and the catalogue, and it shows the gaps: what is overdue, what the record does not say, how far the card is from being complete.

## Operating Context

A phone with the PWA installed, a dark and a light theme, Web Push for the doses, the documents whose term is ending, the repeat of a vaccination or a parasite treatment, and the unusual values. The data sits on the project's server (Flask, MongoDB), the scans and the archives in object storage. The app is rolled out automatically on a push to `master`.

The interface is Russian. Numbers are written the Russian way, with the unit next to the value. A date and a time are kept as they were typed, with the time zone of the person who typed them, so two phones in two zones agree on what happened.

## Capabilities and Constraints

Confirmed by the code:

- 34 built-in event types in a catalogue, grouped by kind, and 13 kinds of animal, each with its own small starter set. The family adds its own types with their own fields, and only the family that created them sees them.
- A feed, a history with filters, a chart of trends, and notifications about unusual values.
- Export to CSV, TSV, HTML, Markdown, or a ZIP with one file per record type. The file comes back in the answer and is stored nowhere.
- Medication courses with a schedule, start and end dates, the reason and the doctor, the doses, the stock, the nearest dose on the feed, a dose time that can be corrected, and a dose that can be cancelled.
- Documents: photos and PDFs up to 10 MB, scans and archives up to 500 MB, sent straight to object storage. The quota is 2048 MB per pet owner.
- A medical card built from the records, and a PDF for the vet: what is needed at the appointment on the first page, the history after it (`fpdf2`, the DejaVu Sans font in `web/fonts`).
- A read-only link for a vet, for 1, 7 or 30 days, revocable at once. Only the hash of the secret is in the database.
- Personal access tokens (`ptz_...`) and OAuth 2.1 authorization (`ptz_oa_...`, PKCE S256, RFC 9728/8414/7591/8707/9207/7009, rotating refresh tokens) for scripts and assistants: ten scopes (`pets:read`, `pets:write`, `history:read`, `events:write`, `medications:read`, `medications:write`, `medical:read`, `medical:write`, `documents:read`, `documents:write`), 1 to 365 days (90 by default) for personal tokens, at most 10 active personal tokens and 20 active OAuth grants, 120 requests a minute per token or grant.
- An MCP server with 44 tools covering pets, family access, custom event types, events, history, statistics, medications, intakes, medical card, medical records, profile, visit prep, vet share links, and documents.
- Web Push reminders in steps, to everyone with access to the pet: "soon" at 14 and at 3 days for a vaccination, at 7 and at 3 for a parasite treatment, "today", "overdue", and "still overdue" a week later.
- A record removed by a swipe or via the row's visible actions menu disappears at once and stays undoable for six seconds.
- Every modal bottom sheet shows a visible close button («Закрыть») alongside swipe-to-dismiss; the sign-in and sign-up screens explain Petzy's purpose under the wordmark, and password fields include a visibility toggle («Показать пароль» / «Скрыть пароль»); «Лента», «Документы», and «Мои питомцы» use labeled extended FABs («Записать», «Документ», «Питомец»), while «Лекарства» places its «Лекарство» button in the top header so it never overlaps medication action rows.
- The dashboard shows a calm amber overdue vaccination/treatment banner explaining the Medical Card tab dot, keeps the top-bar pet switcher clean while listing family access and overdue items in words inside the opened switcher sheet, offers clickable daily summary tiles with honest day-scoped empty states («Сегодня нет», «Пока нет», «Вес не записан») and full dates (`DD.MM.YYYY`), shows a compact active dose card with «Отметить приём сейчас», today/last-intake status, a zero-stock notice with a brief confirmation dialog («Остаток 0») before logging at 0 so the counter stays at 0 without accidental taps, and a compact single-line summary «Ещё: ...» showing «по необходимости» for PRN courses or today's status for scheduled courses beneath it plus «Все лекарства (N)», and provides a labeled «Фильтр» pill opening «Фильтр записей» («Все типы записей») distinct from «Что добавить?».
- Primary actions keep one verb and clearly separate family access («Семья», showing display names with «Доступ у:» / «Доступ открыл:»; in «Мои питомцы» tapping a pet switches the active pet when several exist while «Изменить» opens editing; invitations, feed authors, medication logs, documents, and share links show display names and matching avatar initials) from vet handoff («Показать врачу» showing the pet badge, PDF download, a preview of what is shared, an opt-in «Файлы анализов и заключений» toggle defaulting to off, an offline SVG QR code with copy/share/preview actions after creation, and confirmed revocation matching Settings). The Medical Card opens with the pet passport (with chip copy enabled on the vet share view too), followed by the red allergies strip (when filled) and the calm amber «Требует внимания» block (when overdue, naming the due date explicitly), hides the duplicate «Аллергии» anchor pill when the strip is visible, keeps read-only rows non-interactive on the shared vet view, makes owner analysis/document rows directly openable in one tap using the explicit `document_date` (or linked medical record date when absent), and includes each course's last intake timestamp in both the view and PDF. Document forms accept an optional «Дата документа» (`document_date`, not in the future); document lists display it, sort by it, place record links and vaccination actions below metadata so tapping the card reliably opens the file, provide category filter chips when several categories exist, keyboard-accessible clickable rows, consistent `DD.MM.YYYY в HH:MM` added dates past yesterday, and one clear actions menu without redundant chevrons.
- Simple record and medication creation forms include a clickable pet switcher badge with photo, show known pet allergies from the medical card in the medication form with active conflict matching and confirmation («Возможная аллергия») before saving, keep essential fields first with a compact «Когда» or «Срок курса» summary row, weekday presets, a live schedule confirmation line, collapsible «Дополнительно» (visible above the footer CTA), and side-by-side «Отмена» and submit buttons above the tab bar. Push unlock hints show the current device's numbered steps first. «Ссылки на медкарту» sits under «Питомцы и напоминания» and «Тема оформления» has its own «Внешний вид» section in Settings.
- A person with no pet yet can look around before adding one: on the step «Кто живёт у вас?» «Посмотреть сначала» opens the feed, which says it is empty and offers to add a pet. The step also offers «Со мной поделятся питомцем» for a pet shared by a family.
- Personal data under 152-FZ and Law of the Republic of Kazakhstan No. 94-V: the consent and the version of the policy are recorded at registration, and a user deletes their own account.

Deliberately not true, and worth knowing before a change:

- Everything is in Russian. There is no second language.
- The link for a vet is read only. It cannot write anything.
- The medical card and the PDF invent nothing and write "not stated" where the record is silent.
- One fact is entered in one place: weight, the medicines and the documents in their own sections, the vaccinations, the treatments, the visits, the operations and the profile for the vet in the medical card.
- The repeat date («Следующая») of a vaccination or a treatment follows the record's date by the same interval for as long as it is the form's own (the usual interval put in, or an interval button pressed, also when the record is edited): the pressed button stays pressed. A date set by hand, typed or picked, is the person's and never moves. A date typed in that is unfinished or impossible stops the save with a message; it never silently leaves the old date.
- The repository and the CI logs are public, so no secret and no user data is printed.

## Brand Commitments

**Name:** Petzy. **Tone:** calm and direct.

The rules for the interface text, confirmed by the owner: no "·" separator, no long dash (a comma, a full stop, a colon instead), and the notes and the captions follow the humanizer-ru rules.

The visual identity lives in `DESIGN.md`: Material Design 3 seeded from ginger copper on cream paper, the full M3 tonal surface scale and shape ladder (4/8/12/16/28/full), flat tonal cards without heavy shadows, stadium pill buttons and a 16px rounded-square FAB, a tonal top app bar with labeled back navigation and scroll elevation, a 80px navigation bar (88px rail on desktop) with stadium active indicators, M3 Shared Axis X and Fade Through route transitions, a warm night theme with a counterpart for every colour, and DynaPuff for the wordmark alone.

## Evidence on Hand

- `README.md` describes the capabilities, and `screenshots/` holds the real interface.
- The live service at https://petzy.duckdns.org, and a demo account from `scripts/seed_demo.py`.
- `web/builtin_event_types.py` holds the catalogue of the 34 built-in types, `web/vaccines.py` the catalogue of the products, `web/medical_share.py` the read-only link, `web/medical_card_pdf.py` the PDF, `mcp/petzy_mcp/tools.py` the five tools of the MCP server.
- `docs/ux/` holds the audit of the user paths, one file per screen (36 screens, 298 findings), and `docs/qa/` the QA checklist.
- `audit/` holds the audits of the backend, the database and the interface.

Absent, and not to be invented: no reviews, no customers, no usage numbers. The project has none, so none are written here.

## Product Principles

1. **One shared source of truth for the family**, with no duplicates between the screens.
2. **What has to be done on the go is done with one hand and in a couple of taps.**
3. **The medical card is assembled from what has already been recorded**, and it shows the gaps instead of hiding them.
4. **Reminders are precise and do not repeat:** one correct one is better than three extra.
5. **The honest state comes first** ("not stated", "overdue"), the decoration after.

## Accessibility & Inclusion

- **Large touch targets**, from 44px (`--touch-min`), on every control including the small chips and the links.
- **Both themes carry enough contrast.** `e2e/check_accent_contrast.py` measures what lands on a pet's colour against the seven pet colours in both themes, on the rendered pixels, with a bar of 4.5:1.
- **Every checkbox is reachable with Tab and ticked with Space**, the consent at sign-up included. The focus ring is drawn on the box itself (`globals.css`, `.adm-checkbox`).
- **A visible focus ring** for the keyboard, and an open sheet or dialog that keeps the Tab inside it and returns the focus to what opened it (`utils/antdA11y.ts`).
- **A status is a word and an icon**, never only a colour: "overdue", "not stated", "still overdue", with the days counted.
- **The interface reads on a narrow screen** and works as a PWA on a phone.

Not decided, and stated rather than guessed: a formal conformance standard for the interface has not been set, and the interface is in Russian only, so a person who does not read Russian cannot use the app.
