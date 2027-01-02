---
name: Petzy
description: A pet health diary on warm cream paper, written in ginger-cat copper.
colors:
  ginger-cat: "#C46A3F"
  ginger-deep: "#AD5830"
  copper-ink: "#9C4D28"
  peach-fur: "#E8946A"
  apricot-wash: "rgba(196, 106, 63, 0.12)"
  cream-paper: "#FFFFFF"
  milk-card: "#FFFBF7"
  oat-line: "#ECE8E3"
  oat-divider: "#ECE8E3"
  espresso-ink: "#1A1816"
  driftwood: "#6A6258"
  pebble: "#665E53"
  on-fill: "#FFFFFF"
  alarm-red: "#B3261E"
  amber-note: "#9A5800"
  meadow-green: "#1E7A3C"
  sky-note: "#0062C4"
  night-hearth: "#141210"
  night-card: "#221E1B"
  night-ink: "#F5EFE3"
typography:
  wordmark:
    fontFamily: "DynaPuff, system-ui, sans-serif"
    fontSize: "56px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.02em"
  display:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  secondary:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.4px"
rounded:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "28px"
  full: "9999px"
  round: "50%"
spacing:
  2xs: "2px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.ginger-deep}"
    textColor: "{colors.on-fill}"
    typography: "{typography.title}"
    rounded: "{rounded.full}"
    height: "48px"
  button-tonal:
    backgroundColor: "#FFDBCB"
    textColor: "{colors.copper-ink}"
    rounded: "{rounded.full}"
    height: "44px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ginger-deep}"
    rounded: "{rounded.full}"
    padding: "0 16px"
  button-danger-dark:
    backgroundColor: "#FF8B82"
    textColor: "{colors.espresso-ink}"
    rounded: "{rounded.full}"
    height: "48px"
  card:
    backgroundColor: "{colors.milk-card}"
    rounded: "{rounded.lg}"
    padding: "16px"
  chip-selected:
    backgroundColor: "#FFDBCB"
    textColor: "{colors.copper-ink}"
    typography: "{typography.secondary}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  chip-idle:
    backgroundColor: "transparent"
    textColor: "{colors.espresso-ink}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  settings-row-icon:
    backgroundColor: "#FFDBCB"
    textColor: "{colors.copper-ink}"
    rounded: "{rounded.full}"
    size: "36px"
  record-pill:
    textColor: "{colors.espresso-ink}"
    rounded: "{rounded.md}"
    size: "40px"
  tab-active:
    textColor: "{colors.ginger-deep}"
    typography: "{typography.label}"
  add-button:
    backgroundColor: "{colors.ginger-deep}"
    textColor: "{colors.on-fill}"
    rounded: "{rounded.lg}"
    size: "56px"
---

# Design system: Petzy

## Overview

**Material 3, with the copper seed.** The app follows Material 3 (M3) in its tokens, shapes, elevation, navigation and
states. The brand stays: ginger copper seeds the primary tonal palette (`--app-primary-text`, `--app-primary-fill`,
`--app-accent-soft` as primary-container), and the wordmark is the one display face. The sections below that still
describe the earlier «Warm Notebook» (flat sheets, 12px buttons) are superseded where they conflict with this paragraph.

### Material 3: what follows the specification, and what does not

Checked against the specification's own files, and every value below is taken from them: the system tokens (`material-foundation/material-tokens`: `css/typography.css`, `css/elevation.css`, `css/shape.css`, `css/state.css`, `css/motion.css`) and the component tokens (`material-components/material-web`, `tokens/versions/v0_192/`). The names are the specification's own (`md.sys.*`, `md.comp.*`).

**Follows the specification**

| What | The specification | The app |
|---|---|---|
| Color system | `--md-sys-color-*` tonal palette (primary, secondary, surface + 5 containers, outline/outline-variant, error, inverse) | Full `--md-sys-color-*` light & dark schemes in `globals.css`, seeded from warm ginger copper |
| The three easings | `md.sys.motion.easing.standard` (0.2, 0, 0, 1), `…standard-decelerate` (0, 0, 0, 1), `…emphasized-decelerate` (0.05, 0.7, 0.1, 1) | full M3 v0.192 easing set (`--md-sys-motion-easing-*`) mirrored in `utils/motion.ts` |
| Motion durations | `md.sys.motion.duration.*` (`short1` 50ms to `extra-long4` 1000ms) | all 16 M3 v0.192 duration tokens (`--md-sys-motion-duration-*`), semantic aliases, and `MD3_DURATION` / `MOTION` in `utils/motion.ts` |
| Route transitions | Fade Through for lateral tabs, Shared Axis X for hierarchical push/pop | `.route-transition--tab` (Fade Through), `--push` (slide + fade from right), `--pop` (slide + fade from left) |
| The state layer of a control | `md.sys.state.pressed-state-layer-opacity` = 12% over the surface | the same 12% on buttons, cards, chips and controls (`--app-accent-wash` / active wash) |
| The FAB | `md.comp.fab.primary.container.height` and `.width` = 56px, `16px` corners, `icon-size` 24px | 56×56, `border-radius: 16px`, flat elevation 2, icon 24px (`components/Fab.tsx`) |
| The navigation bar & rail | 80px bar, 64×32 stadium active indicator; 80–88px desktop rail | 80px bar on `surface-container`, 64×32 pill indicator; 88px rail on desktop with 56×32 pill indicator |
| The top app bar | Flat tonal `surface` elevating to `surface-container` on scroll | `.app-header` shifts to `surface-container` + hairline on scroll; sub-screens show labeled back button (`← Родитель`) and collapsed page title when scrolled |
| The shape scale | `extra-small` 4, `small` 8, `medium` 12, `large` 16, `extra-large` 28, `full` 9999px | Exact `--md-sys-shape-corner-*` tokens bridged to `--radius-xs` … `--radius-pill` |
| The elevation | Flat tonal surface hierarchy + whisper floating elevation 2–3 | Flat tonal cards (`surface-container-low` + `outline-variant`, no shadow); floating layers use levels 2–3 |
| The outlined text field | `12px` rounded corners, `surface-container-lowest` fill, `1px` outline ring (`2px` primary on focus), supporting text outside beneath | `.md-form-item:not(.form-item--plain) .md-form-item__field`, `.md-input.input-row`, `.md-textarea.input-row`; non-input rows use `.form-item--plain` (transparent, no box) |
| Buttons & Search | Stadium pill (`full`) Filled, Filled Tonal (`.btn-tonal`), Outlined, and borderless Text buttons; 48px pill SearchBar | Exact M3 hierarchy across all shared components and screens |
| Chips & Segmented Buttons | 8px filter/suggestion chips with check icon; connected pill segmented button with check icon | `ChoiceChip` and `Segmented` both show leading check icons and M3 states |
| Sheets & Dialogs | `28px` corners, `32×4px` drag handle, `surface-container-low/high` | `MdBottomSheet` and `MdDialog` |
| The type sizes | `body-small` 12, `title-small` 14, `body-large` 16, `title-large` 22, `headline-small` 24, `headline-medium` 28 | `--text-xs` 12, `--text-sm` 14, `--text-md` 16, `--text-lg` 22, `--text-xl` 24, `--text-display` 28 |

**Deviates, and why**

| What | The specification | The app | Why |
|---|---|---|---|
| The type scale | 15 roles | seven sizes | A phone diary needs fewer sizes; every size kept is one of M3's own |
| The button's height | 40px | 48px (`--btn-height`), smallest touch target 44px | Better one-handed thumb ergonomics on a phone |
| The navigation bar in landscape | 80px | 40px plus safe area, icon beside label | Keeps content visible on short landscape screens |
| Component primitives | native Material Web | antd-mobile + shared Petzy M3 components | Preserves form/accessibility/test contracts while presenting authentic M3 |

Two of the easings used to be Material 2's and are now the specification's own. The rest of the table is a decision, not an oversight.

**The medical card** is a surface of the app, so it holds the same rules: its sheets are the app's sheets (12px, a hairline, no shadow, the level 0 of a record that lies on the page), its gaps come from the app's ladder (2/4/8/12/16/24/32), its type from the app's scale, and the only thing of its own is that it does not lie on the pet's scene while it is open.

**Creative North Star: "The Warm Notebook"**

Petzy is a diary someone keeps for the animal they live with: feedings, weight, medicines, the vet's papers. The system reads like that diary kept well. Cream paper (cream-paper) holds milk-white sheets (milk-card). Everything important is written in one ginger copper ink, the colour of a ginger cat (ginger-cat), and nothing on the page competes with it. People open the app on an ordinary morning to tick off a dose, and on a bad night when the pet is ill; the mood holds for both: calm and caring, never loud.

Density is moderate and scannable. A screen is one column of sheets (at most 800px wide), each answering one question: what the pet is, what is due now, what happened today. Records carry a small pastel pill with an icon so a feed of weights, meals and pills can be read by colour at a glance, while copper stays reserved for action and state.

Personality lives in two places only: the bubbly DynaPuff wordmark «Petzy» and the per-species photo placeholders. Everything else is quiet, rounded, and precise.

**Key Characteristics:**
- One accent: ginger copper, deepened wherever it carries text or white type.
- Warm neutrals throughout: no pure grey, no pure black text, no pure white page.
- Sheets lie flat on the paper; only floating layers cast a real shadow.
- One ladder of radii and spacing (spacing 2/4/8/12/16/24/32), used concentrically, with one rule for each gap (see Spacing rules).
- Russian first: Cyrillic runs in the system face, Outfit sets digits and Latin.
- Light and dark are one system: every colour has a dark counterpart by role.

## Colors

A warm, single-accent palette: ginger copper on cream, with espresso-brown ink and oat-coloured lines.

### Primary
- **Ginger Cat** (ginger-cat): the brand accent for icons, the active tab, the add-button's glow and focus rings. Never used for text on cream or under white type; it is too light for either (3.7:1 and 3.8:1).
- **Ginger Deep** (ginger-deep): the working copper. Solid buttons, selected chips and copper text (the active tab label, «Добавить», outline buttons). White on it reads at 5:1.
- **Copper Ink** (copper-ink): copper for small text and icons on the apricot tint: chips, settings-row icons, the expiry badge's accents. It reads on the apricot tint itself, not only on the page: the card's soft accent may be any of the seven pet colours, and every token that lands on it has to clear 4.5:1 against all of them, not against the default alone.
- **Peach Fur** (peach-fur): the light end of the brand gradient (peach-fur to ginger-cat, 135°) for the wordmark and the cat and default photo placeholders; also the accent itself in the dark theme.
- **Apricot Wash** (apricot-wash): the soft copper tint behind icons, the pet card's «Кормление» and «Вес» tiles, the active rail item and empty-state icons.

### Neutral
- **Cream Paper** (cream-paper): the page ground.
- **Milk Card** (milk-card): sheets, the top bar, the tab bar, dialogs.
- **Oat Line** (oat-line): card borders and input strokes. **Oat Divider** (oat-divider): row separators and the rail's hover.
- **Espresso Ink** (espresso-ink): primary text. **Driftwood** (driftwood): secondary text and form labels (5.2:1). **Pebble** (pebble): tertiary text and placeholders (4.6:1).

### Status
- **Alarm Red** (alarm-red), **Amber Note** (amber-note), **Meadow Green** (meadow-green), **Sky Note** (sky-note): status as text; each also has a soft tint (the same hue at 12-20% opacity) for badges and banners. The bright iOS fills (#FF453A, #FF9F0A, #34C759) are for fills and icons only; as small text on cream they fail contrast. A tint is a badge or a banner, and the two are not the same: a badge lives inside a sheet, a banner that stands on the paper is a sheet of its own with the tint laid over an opaque ground. The pet's pattern never shows through a banner.

### Dark theme
The same roles on a warm night: night-hearth page, night-card sheets, night-ink text; the accent lifts to peach-fur, copper text becomes #F5C9A8 on a #3A2A1F apricot wash, and fills that are light in the dark theme (the accent, the #FF8B82 red) carry espresso-ink text instead of white.

### Named rules
**The One Ink Rule.** Copper is the only accent. A new screen gets its emphasis from copper, weight and size, never from a second brand colour. Record pastels identify a record type; they never mark an action.

**The Deep-for-Text Rule.** Wherever copper carries type or sits under white type, use ginger-deep or copper-ink, never ginger-cat.

## Typography

**Display Font:** Outfit (with -apple-system, BlinkMacSystemFont, system-ui)
**Body Font:** Outfit, the same stack
**Wordmark:** DynaPuff 700, for «Petzy» only

**Character:** Outfit's round geometry for numbers and Latin next to the platform's own Cyrillic keeps the diary friendly without costuming it; DynaPuff's bubbly letters are the brand's single playful note. Both are self-hosted (Latin subsets, the weights in use).

### Hierarchy
- **Wordmark** (DynaPuff 700, 56px on sign-in, smaller in the top bar, -0.02em): the name, filled with the brand gradient. Nowhere else.
- **Display** (600, 1.5rem, one 2rem line, -0.02em): the page title («Лекарства», «Удаление аккаунта»). One per screen. The title of a top-level screen of the tab bar (the pets, the medicines, the documents, the settings) is one step larger, `--text-display` (1.75rem, 700).

Sizes are written in rem tokens (`--text-xs` to `--text-display`), never in px: a pixel size does not follow the size the person set for their phone. The exceptions are the wordmark and the sizes of icons.
- **Headline** (700, 1.25rem, 1.2, -0.01em): section headers inside a page («Сегодня», «Вчера», «Удалятся»).
- **Title** (600, 1rem): a record's time, a medicine's name, a pet's name in lists.
- **Body** (400, 1rem, 1.5): record values, form inputs (16px, so iOS never zooms a focused field), policy text (38rem measure).
- **Secondary** (400, 0.875rem): hints under fields, meta lines, chips.
- **Label** (600, 0.75rem, +0.4px, uppercase): the tiny tile captions on the pet card («КОРМЛЕНИЕ», «ВЕС»). Uppercase is used there and nowhere else.

### Named rules
**The Units-Beside-Values Rule.** Numbers are Russian-formatted («29,1 кг», «4,8»), with the unit next to the value, in charts, tooltips and chips alike.

**The Whole-Letter Rule.** A pet's name may be set in a hand-written face (Caveat, Marck Script, Bad Script, Pacifico, Neucha, Amatic SC), and these run far past the usual line: a tail of «Щ», the loop of «Д», the dots of «Ё». Each face carries its own `line` (line-height) and `scale` in `PET_FONTS`, measured so that the tallest and the lowest letters of a name sit inside the line box, because the card clamps the name to two lines and cuts anything outside the box. The picker tiles are one height for every face (`3.25rem`, scaling with the text size) with the name in the middle. A new face is added only with its measured `line`.

## Layout

One centred column, 800px at most, with a 16px side gutter that grows to the safe-area inset on notched phones. Spacing comes from one scale (2, 4, 8, 12, 16, 24, 32px, the `--spacing-*` tokens); cards sit 12px apart and pad 16px; sections are separated by 24px with the header closer to its content than to the section above. Each kind of gap has one value, listed under Spacing rules. The page reserves room for the fixed top bar (64px) and the bottom bar.

Each screen's title is one line, 32px high (`2rem`), on every screen, so every title starts at the same height under the top bar. A button on the title's row is centred on that line.

A form row that holds one field is one height (`--form-row-height`, 51px) whatever control is in it, a switch, a text input or a picker, so the hairlines between the fields of a card keep one rhythm; a row with a note, a textarea or a group of choices is as tall as its content asks for. Blocks are separated by those hairlines rather than by space alone (see Dividers).

Responsive behaviour is contextual rather than stretched:
- **Phone, portrait** (the design's home): top bar, one column, bottom tab bar of five sections; below 360px the tab labels tighten to 10px. The «Медкарта» tab carries a red dot, ringed in the bar's ground and read aloud as «есть просроченное», while a vaccination or a treatment of the chosen pet is overdue: the one signal that reaches every screen. With several pets the pet switcher carries the same dot when a pet that is not chosen has something overdue, and the picker says which one and what, in words, under its name. Red stays for overdue only.
- **Phone, landscape** (height 500px or less): a 48px top bar and a 40px tab bar with labels beside their icons; content and tabs keep clear of the notch.
- **1024px and wider** (a computer, a tablet held sideways): the same five sections move to a 96px rail on the left; the column stays 800px; the add button drops to the corner.

### Spacing rules

One value per kind of gap, taken from the `--spacing-*` tokens, never a raw pixel count between blocks. A new screen reuses these; an unlisted gap is a sign to reuse one that is.

| Between | Gap |
|---|---|
| Two full-width buttons, one under another | 12px (`md`), also under a sticky main button (`.form-sticky-action` pads 8px itself, so `.form-actions` after it adds 4px) |
| A button and a text-only button under it («Готово», «Вернуть набор») | 8px (`sm`); the text button's 44px target gives it the rest |
| Cards, rows or tiles in a list | 12px (`md`) |
| Chips, tiles or an icon and its label in a row | 8px (`sm`) |
| A row of choice buttons and the field under it | 8px (`sm`): the chip's own border lands on the row's divider without it |
| A section header and its content | 8px (`--space-section-title`, `sm`) |
| Below a top-level screen `<h1>` | 16px (`--space-screen-head`, `lg`) |
| One section or group and the next | 24px (`--space-section`, `xl`) |
| Vertical padding inside a flat list row | 14px (`--space-row-y`) |
| Between flat rows in a list | 1px hairline (`--app-divider-color`), no floating card gap |
| Between hairline and section in Medical Card | 16px above and 16px below (`.medcard` gap `lg`, `.medcard__section` padding-top `lg`) |
| A block and the block above it | a hairline (see Dividers), then 12px (`md`) of air under it |
| The last field and the button that closes the form | 24px (`xl`): `.form-sticky-action`, `.form-actions` |
| A title and the one-line caption under it | 2px (`2xs`) |
| A screen's title and the pet or the line it is about | 4px (`xs`) |
| The pieces at the top of a screen (an alert, a status line, the main buttons) | 16px (`lg`), as one group |
| A part of a screen (a section, a block of the card) and what is above it | 24px (`xl`) |
| The groups of a bottom sheet | 24px (`xl`); a group's title to its tiles 8px (`sm`) |
| A card's inner padding | 16px (`lg`); a centred message or empty state 24px (`xl`) |

Allowed to stay off the ladder, because the label or a fixed neighbour sets them: the padding inside a control (a chip, a badge, a button is sized by its label and its 44px target); the room kept clear for the fixed bars (`calc(env(safe-area-inset-*) + 80px)` and its like); an optical nudge of an icon to the first line of its text; a negative margin that widens a tap target; the miniature product screens on the intro slides.

### Named rules
**The Concentric Rule.** A rounded element inset in a rounded parent takes the radius one rung down the ladder for the spacing between them (a 24px card padded 12px holds 12px children).

## Elevation & Depth

Material Design 3 flat tonal surface hierarchy replaces shadows on grounded UI:
- Cards sit flat on `surface-container-low` with a subtle `outline-variant` border and no drop shadow (`--md-sys-elevation-0`, `--md-sys-elevation-1: none`).
- Top App Bar sits flat on `surface` and elevates tonally to `surface-container` with a hairline on scroll.
- Bottom Navigation Bar sits on `surface-container` (88px desktop rail on `surface`).
- Floating layers use soft flat M3 shadows: FAB and modal bottom sheets (`--md-sys-elevation-2`), dialogs and snackbars (`--md-sys-elevation-3`).

### Named rules
**The State Layer Rule (M3).** A pressed control takes a 12% wash of its content colour and nothing else: no scale,
no dim, no lift. A tappable row or card takes the same layer, so every touch is answered before the screen changes.

## Shapes

Material Design 3 functional shape scale (`--md-sys-shape-corner-*`, bridged to `--radius-*`). Raw pixel `border-radius` values and raw `50%` circles are forbidden outside `:root` token declarations in `globals.css` and decorative photo frames in `utils/petLook.ts`:
- `extra-small` (4px, `--radius-xs`): micro search highlights, mini icon badges, confetti.
- `small` (8px, `--radius-sm`): filter/suggestion chips, `.chip`, inline badges, inset notices/previews inside 16px cards, swipeable row action pills.
- `medium` (12px, `--radius-md`): outlined inputs, pickers, paired `.datepair` field containers, `.md-picker-box`, wheel picker selection indicator (`.md-picker__indicator`), snackbars (`.snackbar`), record type icon tiles (44×44), square pet avatars, file thumbnails, menu/choice rows.
- `large` (16px, `--radius-lg`): cards (`.card-soft`), floating action button (`.app-fab`), standalone tonal notices and alerts, 56×56 hero badges (`EmptyState`, `PetAddedSheet`), concentric grouped list boxes inside 28px bottom sheets (`.shsheet__list ul`, `.pshare__list ul`, `.prodpick__list`), add/filter-sheet tiles (`AddSheet`, `HistoryFilterSheet`), species tiles, token/link boxes, navigation items (`.app-tab-bar__item`).
- `extra-large` (28px, `--radius-xl`): modal bottom sheets (top corners), dialogs, onboarding hero squircles.
- `full` (9999px, `--radius-pill`): all buttons (Filled, Filled Tonal, Outlined, Text, sheet/crop actions), segmented buttons, search bars, switches, progress tracks, sheet drag handles, nav indicator pills, top bar back pill and pet switcher pill.
- `round` (50%, `--radius-round`): circular avatars, colour swatches, icon buttons, status dots, active check dots.

### Concentric and visual kinship rules
| Parent / family | Radius / geometry | Nested child or sibling |
|---|---|---|
| Bottom sheets (`.md-sheet__card`) | `28px` top (`extra-large`), `12px` pad | `16px` (`large`) tiles & grouped list boxes (`.shsheet__list ul`, `.pshare__list ul`, `.prodpick__list`, `.app-navbar__pet-row`) |
| Cards (`.card-soft`, `NextDoseWidget`, `PendingInvites`) | `16px` (`large`), `16px` pad | `12px` (`medium`) 44×44 icon tiles, `8px` (`small`) inset warnings |
| Swipeable rows (`.swipeable-row`) | `16px` (`large`), `6px` inset | `8px` (`small`) action pill |
| Option tiles (`PetLookSettings`) | `12px` (`medium`), `4px` pad, `var(--app-primary-fill)` active ring | `8px` (`small`) swatch preview |
| Add and filter sheets (`AddSheet`, `HistoryFilterSheet`) | Shared `.addsheet__grid`, `.addsheet__tile`, `.addsheet__check` | `16px` (`large`) tiles, `var(--radius-round)` active check dot |
| Outlined fields (`.md-form-item__field`, `.md-input.input-row`, `.datepair`, `.md-picker-box`) | `12px` (`medium`), `1px` outline (`2px` primary on focus, `2px` error on invalid) | Nested `.datepair` rows unboxed (`box-shadow: none`, `border-radius: 0`, hairline divider) |
| Circles (avatars, swatches, dots, icon buttons) | Strictly `var(--radius-round)` | Never raw `50%` outside `utils/petLook.ts` |

## Motion

Motion follows the official Material Design 3 (v0.192) specification. CSS custom properties in `frontend/src/styles/globals.css` (`--md-sys-motion-*`) and TypeScript constants in `frontend/src/utils/motion.ts` (`MD3_DURATION`, `MD3_EASING`, `MOTION`) share a single 1-to-1 contract verified by `frontend/tests/unit/motionTokens.test.tsx`.

### Duration ladder
All 16 M3 tokens are defined in `:root` and `MD3_DURATION`:
- `short1..short4`: `50ms`, `100ms`, `150ms`, `200ms` (state layers, exits, tab fades, scrims)
- `medium1..medium4`: `250ms`, `300ms`, `350ms`, `400ms` (entrances, sheets, dialogs, pushes, snackbar)
- `long1..long4`: `450ms`, `500ms`, `550ms`, `600ms` (larger expressive entrances such as onboarding pop)
- `extra-long1..extra-long4`: `700ms`, `800ms`, `900ms`, `1000ms` (spinners and longer ambient beats)

Semantic aliases bridge existing rules onto the M3 ladder: `--motion-duration-instant` (`short2` 100ms), `--motion-duration-fast` (`short3` 150ms), `--motion-duration-base` (`medium1` 250ms), `--motion-duration-slow` (`medium2` 300ms).

### Easing roles
- `standard` (`cubic-bezier(0.2, 0, 0, 1)`): in-place state, colour, border, and surface changes.
- `standard-decelerate` (`cubic-bezier(0, 0, 0, 1)`): subtle fades, image reveals, tab transitions, viewer open.
- `standard-accelerate` (`cubic-bezier(0.3, 0, 1, 1)`): subtle fade-outs (such as FAB stepping aside).
- `emphasized-decelerate` (`cubic-bezier(0.05, 0.7, 0.1, 1)`): spatial entrances (sheets, dialogs, pushes, pops, snackbar, nav active pill, FAB return, zoom).
- `emphasized-accelerate` (`cubic-bezier(0.3, 0, 0.8, 0.15)`): spatial exits (sheets, dialogs, FAB stepping aside).
- `linear` (`cubic-bezier(0, 0, 1, 1)`): opacity scrims, upload progress bar, spinners, swipe action reveal.
- `spring` (`cubic-bezier(0.34, 1.56, 0.64, 1)`): gesture release settle only (swipeable row or dragged sheet returning to rest).

### Asymmetric enter and exit
Entrances decelerate onto the screen and take longer than exits; exits accelerate off the screen and finish faster. No raw durations, raw `cubic-bezier(...)` values, or legacy keywords (`ease`, `ease-in`, `ease-out`, `ease-in-out`) appear outside `:root` tokens and `utils/motion.ts`.

### Pattern map
| Pattern | Enter / active | Exit |
|---|---|---|
| Tab switch (`.route-transition--tab`) | Fade Through, opacity only, `short4` (200ms) `standard-decelerate`, `backwards` | None (no `will-change`, keeps pet scene stable) |
| Hierarchical push (`.route-transition--push`) | Shared Axis X (`24px`), `medium1` (250ms) `emphasized-decelerate`, `backwards` | Pop (`-16px`), `short4` (200ms) `emphasized-decelerate`, `backwards` |
| Bottom sheet (`MdBottomSheet`) | Slide up `medium2` (300ms) `emphasized-decelerate`; scrim `short4` (200ms) `linear` | Slide down `short4` (200ms) `emphasized-accelerate`; scrim `short4` (200ms) `linear` |
| Dialog (`MdDialog` / `mdConfirm`) | Slide + scale `0.94 -> 1` + fade `medium1` (250ms) `emphasized-decelerate`; scrim `short4` (200ms) `linear` | Slide + scale `1 -> 0.96` + fade `short3` (150ms) `emphasized-accelerate`; scrim `short3` (150ms) `linear` |
| Image viewer (`MdImageViewer`) | Fade `short4` (200ms) `standard-decelerate`; zoom `medium1` (250ms) `emphasized-decelerate` | Instant unmount |
| Snackbar (`.snackbar`) | Rise + fade `medium1` (250ms) `emphasized-decelerate` | Dismissed cleanly by timer or tap |
| FAB (`md-fab.app-fab`) | Opacity `short4` `standard-decelerate`, transform `medium1` `emphasized-decelerate` | Opacity `short3` `standard-accelerate`, transform `short3` `emphasized-accelerate` |
| Navigation active pill | Transform `medium1` `emphasized-decelerate`, opacity `short3` `linear`, fill `short3` `standard` | Same |
| State layers | `short2` (100ms) `standard` | Same |
| Loading delays and loops | Progress `120ms`, spinner `medium1` (250ms), skeleton `medium2` (300ms), spin `extra-long1` (700ms) `linear`, shimmer `1400ms` `standard` | Stopped when reduced motion is active |

### Reduced motion
One `@media (prefers-reduced-motion: reduce)` block in `frontend/src/styles/globals.css` disables CSS animations and transitions (keeping autofill frozen via its `600000s` delay), and one `prefersReducedMotion()` helper in `frontend/src/utils/motion.ts` disables JS animations (`MdDialog` sets `quick={true}`, `MdBottomSheet` closes immediately, smooth scrolls jump directly).

## Components

### Buttons
M3 buttons: one primary per screen.
- **Shape:** full pill (`--radius-pill` / `9999px`), matching all button controls across the app; the floating add button uses `--radius-lg` (`16px`).
- **Outline:** every button has a 1px border. A filled button's border is its fill; an outlined one takes its colour; a text-only one (fill none) takes the oat hairline, copper for the primary.
- **Label:** weight 500 (medium), not 600.
- **Press:** the 12% state layer only, no scale or dim.
- **Size:** two, picked by `size`, never by hand. **Large** (`size="large"`, 48px, the `--btn-height` token) is the main action of a screen or a sheet and the button stacked with it («Добавить» and «Отмена», «Записать» and «Закрыть»). The **usual** size (44px, `--touch-min`) is for a button inside a card or a row («Дали сейчас», «Загрузить ещё»). The small and mini ones keep their look and get an invisible 44px area to touch. Plain `<button>`s that stand in for a large one (`SpinnerButton`, the sheet buttons) use the same `--btn-height`.
- **Label:** body size (16px), weight 600, on every size but the small and mini ones, which keep their own size.
- **Primary:** flat solid `primary` fill (`--app-primary-fill`), white text, full pill (`9999px`), full width at 48px for the main action of a form or screen («Добавить», «Сохранить», «Принять сейчас», sign-in, sign-up, onboarding CTA). Secondary destructive actions use calm `fill="none"` or `fill="outline"` danger buttons.
- **Outline:** a copper outline with ginger-deep text for secondary actions in a card («Отметить приём», «Пополнить»).
- **Neutral outline:** an oat outline with ink text for the way out («Отмена», «Отклонить»): it takes no colour, so a copper outline always means a step forward.
- **Text:** a navigation link on the sign-in screens only (plain ginger-deep text). Every action, header or row, is an outlined button (see Outline).
- **Danger:** a destructive button is red and is never the loudest thing on its screen. At the foot of a form («Удалить питомца», «Удалить лекарство», «Деактивировать») it is an outline button (`FormDangerButton`), set apart from «Сохранить» and «Отмена» by 24px instead of the 12px between buttons. In a row of a list or a sheet («Убрать», «Отозвать») it is a red text button with a 44px target. «Удалить аккаунт» and the confirm button of a dialog stay solid red (dark text on it in the dark theme). Which verb it carries is decided under «Interface wording». Red on a pet's patterned backdrop does not read, so a danger action is never put on one.
- **Press:** the 12% state layer only; no scale, no dim, no hover lift. A visible focus ring for the keyboard.

### Editorial flat lists
List screens (Feed, Medications, Documents, Pets, Settings, and Medical Card sections) sit directly on the crisp page surface (`#FFFFFF` light, `#141210` dark) separated by subtle `1px` hairlines (`--app-divider-color`, `#ECE8E3` light / `#2D2824` dark), using `.flat-list` and `.settings-group`. Filled surfaces (`surface-container-low`, `#FFFBF7` light / `#221E1B` dark) are reserved for focal blocks: the hero pet card (`PetSummaryCard`), the red overdue alarm (`.medcard__attention`), search bars, filled form inputs, modals, and sheets. List items keep `.card-soft` classes when needed for interactive and test contracts while visually unboxing inside `.flat-list`.

### Buttons: full-width or borderless
Action buttons follow one rule: a button is either full-width (`block`) at `--btn-height` (such as «Дали сейчас», «Загрузить ещё», «Скачать PDF», form save buttons) or a clean borderless copper text action (such as «Позвонить» on the right of a clinic row, «Пополнить» on the right of medication stock, «+ Время» in the medication form). Half-width outlined oval pills inside list rows are avoided.

### Two-tier «+» system
Two forms of «+» cover the whole app:
- Floating primary action (`.app-fab`, 56×56 rounded square) on list screens (Feed, Medications, Documents, Pets).
- Clean borderless inline icon button (`.medcard__add`, transparent at rest with a 12% accent state layer on `:active`, 44×44 touch target) in Medical Card section headers, matching the quiet header icons such as `Share2`.

### The round «+»
One way to add on the screens that fill a diary: the round copper button bottom right, above the tab bar (`.app-fab`, 56px, in a portal). Its sheet is one component, `AddSheet` (`components/AddSheet.tsx`), titled «Что добавить?» everywhere and drawn the way the feed's was: coloured tiles (`AddTile`, 56px, two columns, one on a narrow phone or for a single long choice), and quiet copper lines under them (`AddLink`: «Прививка, визит или обработка», «Другие записи», «Настроить типы записей»). What it holds depends on the screen: the feed's lists the pet's types of records, the medical card's blocks ask between two kinds (a vaccination or a treatment, a visit or an operation), the Documents' offers the camera and the files. Nobody draws a sheet of their own for the same job. The reading mode of the card has none, because nothing is added there.

**One door per screen.** The card's tiles only open their part, and nothing on the card records a thing: the overdue strip says what is due and where it is recorded, and the action sits in that part ("Записать повторную прививку" in «Прививки и обработки», «Записать вес» in «Вес», «Изменить» in the allergies). A screen carries the round «+» only where its blocks carry no door of their own: a block with its own «Добавить», «Записать вес» or «Указать» next to what it adds does not get one as well. A part of the card that asks between two kinds keeps the «+» (it is the only way in) and its blocks carry no door, so a person reads one way to add rather than guessing between two. The card itself keeps its «+» because it is the only way from there to an allergy, a medicine, a weight or a document.

### Interface wording
One word for one act, on every screen. The product owner's dictionary:

- **Add and change.** A new item of a list is «Добавить» (the screen's own button) or «Новый X» (a title); «Создать» is for the account level only («Создать аккаунт», «Создать ссылку»). Changing is «Изменить X» on the way in and «Сохранить» on the button that ends it.
- **Ways out.** «Отмена» ends any form that can be saved. «Назад» is for a read-only screen. «Закрыть» is for a sheet without a form. «Готово» only confirms a wheel (a picker). A return reads «К <раздел>» in the dative: «К ленте», «К настройкам», «К питомцам», «К лекарствам», «К документам», «К пользователям», «К типам записей».
- **Unsaved changes.** The title is «Не сохранить изменения?», the buttons «Не сохранять» (danger) and «Остаться». «Выйти» belongs to signing out only, and «Выйти из доступа» to leaving a shared pet.
- **Destroying.** «Удалить» destroys what the person wrote. «Убрать» takes a row out of a list or a form and keeps the object. «Отозвать» ends a link or a token. «Деактивировать» is for users. «Забыть» is for the values a form remembers.
- **Confirm dialogs.** The title is a question in the infinitive with its object («Удалить лекарство?», «Отозвать ссылку?», «Деактивировать пользователя?», «Выйти из аккаунта?»). The body says what follows in one or two sentences and does not repeat the question. The buttons are the title's verb (danger) and «Отмена», neither of them bold. «Оставить» or «Остаться» stands only where keeping is the exact opposite (a link revoked or kept). A dialog always has a title.
- **Toasts.** The past tense, object first: «Запись удалена», «Лекарство удалено», «Документ удалён», «Питомец удалён», «Приём удалён», «Тип записи удалён». After an edit «<Объект> сохранён» (never «обновлён»). A finished download is «Файл сохранён», a copy is «Скопировано». A failure is «Не удалось» and an infinitive.
- **Loading.** «<Глагол 1 л. мн. ч.>…» with the single glyph «…», never three dots: «Загружаем…», «Входим…», «Сохраняем…», «Ищем…», «Проверяем ссылку…».
- **Empty lists.** «Здесь будут <что>», one hint line, one action («Здесь будут ваши питомцы» and «Добавить питомца»). A search with no hits is «Ничего не нашлось». A thing that is not there is «<Объект> не найден» (найдена, найдено) with one body: «Возможно, его удалили или у вас нет к нему доступа».
- **Reminders.** Say «напоминания», never «Push» or «уведомления», and «на этом телефоне» for the place («на всех устройствах» only for «Выйти везде»).
- **Words.** «аккаунт», not «учётная запись»; «запись» and «тип записи», never «событие» (the code keeps its event names, the screen does not); «Данные для входа». «Оформить как запись» turns a certificate into a record, «Оформить» alone is the pet's look, «Заполнить карточку» is the pet's profile. Who did it is «Кто: demo» or «Добавил: demo», never «(а)». In a running line the breed and the sex are lowercase («5 лет, лабрадор, мальчик»), and so is a status after a comma («просрочено на 56 дней»); alone it is capitalised.
- **Fields.** A note is «Заметка», an optional placeholder «Необязательно», an unset date «Не указано», an empty picker «Выберите», a unit «Вес (кг)».
- **The pet line.** «Питомец: <b>Рекс</b>» stands on a line of its own under a title (`.pet-subline`), never inside a sentence, and never where the top bar already names the pet.

### Dialogs and sheets
Dialogs and sheets: the common 12px corner, the floating shadow (level 3), the title in the large size.

A fixed list of a few choices (a category, a form of a medicine) is a list sheet, not a wheel: `ChoiceSheetField` shows the choice in the row, a tap on a row of the sheet chooses it and closes the sheet, the chosen row is marked. A wheel with «Готово» is for dates and times only, because on a wheel the first item is already under the finger and «Готово» accepts it without a choice having been made.

### Opening an object
One convention for every list of objects (a document, a medicine, a record, a pet). A tap on the row opens the object's own screen, and that screen carries a visible «Изменить». A file's own screen is its viewer: the photo or the PDF in full, with «Изменить» at the top and «Закрыть» beside it. The swipe and the «Действия» button are shortcuts to the same acts (open, change, delete, and the object's own: «Прикрепить к записи» on a document), never the only way to one of them.

### Fields
Filled text fields in the specification's shape (`md.comp.filled-text-field`): text and picker form rows (`.adm-form-item`)
hold a light fill (`--app-field-fill`, surface-container-highest) with the 4px corner on top and square bottom corners,
while non-input rows (switches, checkboxes, species tiles, photos, chips, notes, and inline action buttons) carry `.form-item--plain` so they sit flat on the transparent surface without a box.
and a 1px indicator line along the bottom edge. The focused field takes the 2px primary indicator and its label
the deeper copper. Filled fields carry no redundant `border-top` divider (preventing double rails), separated purely
by their fills and vertical spacing (`8px`); dividers separate sections and plain non-input rows only. The label
sits above the value, as before. A field that stands outside a form row (the event type's name, `input-row`) is the
same box: the fill, the top corners, the indicator line, and the 2px primary indicator when focused. Long forms dock
their primary action in an opaque flat footer bar (`.form-sticky-action`) flush above the navigation bar so scrolled
content never bleeds behind it. Settings icons sit monochrome without circular tinted badges, and list card titles
(pets, documents, medications) use `--text-card-title` (`17px`).

### Chips
- **Style:** transparent with an oat border and driftwood text; selected fills ginger-deep with white 600 text (weekday chips, choices in forms). Plain selectors mark the choice with copper-ink on the apricot wash.
- **Target:** at least 44px (the `--touch-min` token) to press even when the chip is drawn smaller.
- **In code:** `ChoiceChips` (a labelled group) and `ChoiceChip` (a choice with `pressed`) in `components/ChoiceChips.tsx`; the stylesheet comes with the component. The record form, the profile and «К приёму» use them: a choice row is not drawn by hand again. They are pills (a choice is a shape-is-the-meaning case), selected on the apricot wash.

### Tabs
A screen's own tabs (here the six parts of a pet's look) sit in one grid of equal columns, so every row is full and a label that is too long for its column wraps inside it. A tab is never cut off at the edge or scrolled out of sight, and the tabs never leave a short last row. The chosen tab has a 3px copper underline and `aria-selected`; each tab keeps the 44px touch height.

### Cards / Containers
- **Corner Style:** 12px, as every rectangle.
- **Background:** milk-card on cream-paper.
- **Shadow Strategy:** the Sheet shadow and an oat hairline (see Elevation).
- **Internal Padding:** 16px; 12px between cards.

### Inputs / Fields
- **Style:** antd-mobile form rows inside a sheet: driftwood label on the left, the value in espresso-ink at 16px, an oat divider above each row, hints below in secondary type.
- **Pickers:** a row that opens a picker (date, time, form, category) shows its value as text with a chevron; the whole row is one button.
- **Error:** a red message under the field, announced to screen readers; the field keeps what was typed.

### Dividers
- **Separation (M3).** A field is separated by its fill and its own indicator line, not by a divider between rows. Sections keep one hairline between their header and content. A row of choice buttons and the «Запоминать значения» switch are not fields and stay plain, with a hairline above them when they follow a field.
- **One length per screen.** Every divider is as long as every other one, drawn across the content column. A line that starts at a label is a second length of the same rule on one screen, and the eye reads the screen as lines being here and there.
- **No line where there is nothing to separate.** The first block of a group, and the row right under a section header, whose card already has a line above it.
- **Below the line:** 12px (`md`) before the first text of the block, the same distance a field has.
- **Colour:** `--app-divider-color`, the oat hairline, which reads as one line in either theme.

### Navigation
- **Top bar:** milk-card, 64px: the wordmark or a back arrow on the left, the pet picker on the right.
- **Tab bar (M3 navigation bar):** an 80px bar; the current item sits on the specification's active indicator, a 64×32 pill of primary-container (`--app-accent-soft`) behind its icon. Five sections (Лента, Лекарства, Медкарта, Документы, Настройки; the medical card tab follows the pet chosen in the top bar, and the card's own page has the wordmark, not a back arrow), icon over a 12px label, driftwood at rest, ginger-deep and a slightly larger icon when current. On wide screens the same items stand in the left rail, the current one on an apricot wash, and a phone on its side keeps a slim 40px variant.
- **The keyboard:** the keys cover the bottom of the page and only the visual viewport shrinks, so the bars fixed to the bottom step aside while the keys are up (the tab bar and the round «+» cannot be pressed under them), the page gets the room the keys cover, and a button that closes a long form stops floating while the keys are up: it stays where the form ends (the page has the room to scroll it above the keys) and is sticky again the moment the keys go, so it never jumps with the keyboard's animation.

### Record pill
The signature of the feed: a 44px tile with the common 12px corner in the record type's pastel (tile-orange for weight, tile-brown for feeding, tile-purple for medicines…) with the type's icon in espresso-ink, left of the record's time and values. The pastel names the type; it never signals state.

### Pet card
The top of the feed: the pet's photo (or a species gradient with its outline icon), the name as a title, age, breed and sex as one wrapped meta line, a copper weight chip, and one bordered row into the medical card (the title «Медкарта» and a line under it that turns red when something is overdue). The last feeding and weight are not on the card: the feed under it says them. The facts of a pet are said in one case everywhere: the breed and the sex are not proper nouns in Russian, so they are in small letters («5 лет, лабрадор, мальчик» on the card of the feed, «Собака, лабрадор» and under it «5 лет, мальчик» in the medical card, one line in the PDF), and the species keeps its capital where it opens the line. The order follows the job: the feed leads with the age (a glance), the document with the species (a record). The passport of the medical card says who the pet is in two lines: the kind and the breed speak at the size the sheet speaks at, the rest of the facts below them. It has no photo at all: the portrait belongs to the feed, and the record says facts.

### Medical card
One page of one pet, one document under the title «Медкарта» (the pet is named in the bar above), read from top to bottom. Its sections lie flat on the page ground with hairline dividers instead of enclosing card boxes or chip badges; inline statuses read as colored text and icons. «Ссылка для врача» sits as a quiet share icon button at the top right beside the heading (owners only), and «Скачать PDF» sits as a full-width button at the bottom of the document. «Готовность к приёму» appears only while incomplete (1 to 4 of 5) and hides cleanly once complete. The passport keeps the facts compact (no photo, chip number copied by a tap), followed by «Требует внимания» (red overdue alarm on an opaque surface), then all blocks in the order a vet asks in: «Здоровье и аллергии», «К приёму», «Лекарства», «Вес», «Прививки и обработки», «Визиты и операции», «Анализы и заключения», «Клиника и врачи», «Питание и условия». Every block carries one round «+» in its head and quiet doors beneath.

The card is stricter than the feed, and this is what makes it a document and not another screen of the app: it keeps the pet's scene under it like every other screen, its sheets lie flat and are held by a line and not by a shadow, and the colour is kept for what means something: the overdue (red), the call and the action (copper), the ready (green), the rest is ink and grey. The feed stays warm: the pet's photo in its frame, its name in its own hand, its pattern under it. The lines inside a sheet stand close together, as the lines of a record stand (4px between them, 2px inside a line): a sheet says facts one after another, and not in islands. A line that is also a control keeps its 44px tap target without growing the line, the way the house's `touch-target` class does it everywhere else.

The pet's name is written once on any one screen: in the app the switcher in the top bar names it, on a copy opened by a link the title of the page names it, and on paper the head of the PDF names it. The passport says what the record says about the pet, and the name is not written a second time in it. The copy opened by a link says what the page is as well, over the name: «Медкарта» above «Рекс». The page a vet opens by a link says how old the data is and until when the link lives, then the file, then the same document with nothing to change: the overdue block names once, under the list, who can put it right instead of offering a door, and the blocks carry no «+». The red is for overdue only; the allergy block is a neutral apricot with a red icon. A row says its lines in tiers: what is acted on (ink, 600), the facts (ink, bold label), the context (grey), the rest (quiet). A status is always a word and an icon; days are counted («Просрочено на 35 дней»). A block is named once, by its own heading; the copy of the card for a vet keeps the same names.

Three things inside the document are decided there and not everywhere. The heading of the red block is in the alarm's colour, so that the block reads as one alarm and not as a quiet title over a coloured box. The red block is a sheet of its own: the tint is laid over an opaque ground, and the pet's pattern does not show through it. The line of the weight is drawn to the scale of the pet and not to the spread of the series: a change of less than a kilogram on a dog of thirty is a gentle slope and not a cliff, the exact range is written under the line, and the change since the last change of it is said once, in the block of the weight, and not in the passport. The phone of a clinic is an action like any other and not a slab of colour in the middle of a document: it is a copper door «Позвонить», while the door that changes the clinic stays quiet. A sheet over the card names itself («Что добавить?», «Замеры веса», «Все прививки и обработки»), and the card while it loads has the shape of the card: the passport of the pet and the blocks of the document, in the sheets they come in.

### Loading

**The Loading Rule.** Waiting shows one indicator, chosen by what the wait stands in for, and a screen never shows two at once. The words are always «Загружаем…».

| What is loading | What the person sees | Code |
|---|---|---|
| A list of records or cards (the feed, the history, the pets, the documents, the medicines, the medical card, the shared links, the event types) | Placeholder rows of the shape that is coming, shown only after 300 ms | `SkeletonList`, `PetCardSkeleton`, `DashboardSkeleton`, `MedicalCardSkeleton` |
| A screen of one thing (a form, a profile, an account page, a text on its own), or what the screen is about before it is known (its pet, the session, the page's code) | One spinner with its words, centred on the screen | `LoadingSpinner` |
| A block inside a screen (a chart, a sheet, a picker) | One spinner inside the block, the screen around it stays | `LoadingSpinner fullscreen={false}` |
| The next part of a list, or a button that loads or retries | The words «Загружаем…» where the button's words were | the button |
| A button that saves, sends or uploads | Its spinner in place of its words, the button disabled | `SpinnerButton` |
| A value or a hint in a row | The words «Загружаем…» in its place | the row |

A skeleton stands for the list it replaces: the same rows and the same gaps, and it never sits under a spinner.

## Do's and Don'ts

### Do:
- **Do** keep copper as the only accent; use ginger-deep (#AD5830) for copper text and fills under white type.
- **Do** build list screens with `.flat-list` / `.settings-group` directly on the crisp page surface (`#FFFFFF` light / `#141210` dark) separated by 1px hairlines, reserving filled tonal surfaces for focal hero cards, overdue alarms, search bars, filled inputs, and sheets.
- **Do** make action buttons either full-width (`block`) or clean borderless text links, never half-width outlined pills inside list rows.
- **Do** keep text wrapping freely on pet rows and event type rows instead of clipping metadata with ellipses or tight line clamps.
- **Do** take radii from the M3 shape scale (4/8/12/16/28/full) and spacing from the spacing ladder (2/4/8/12/16/24/32).
- **Do** give every colour a dark-theme counterpart by role, with dark text on the dark theme's light fills.
- **Do** write numbers the Russian way with the unit beside them («29,1 кг»).
- **Do** keep touch targets at 44px, even for small chips, grips and links.
- **Do** let `size` pick a button's height, radius and label: a `Button` carries no radius, height or weight of its own.
- **Do** show a list's placeholder rows, one spinner for a screen of one thing, and the words «Загружаем…» for more items.

### Don't:
- **Don't** put ginger-cat (#C46A3F) under white text or use it as text on cream.
- **Don't** add a second brand colour or use a record pastel to mark an action or state.
- **Don't** lift, move or re-shadow a card on press; use the state layer.
- **Don't** use DynaPuff for anything but the «Petzy» wordmark, or gradient text anywhere else.
- **Don't** join facts with a middle dot («·»); separate them with layout or a comma.
- **Don't** put boxes around every individual list item or place filled peach circles behind inline `+` section buttons.
- **Don't** stack a spinner on a skeleton, or show two indicators on one screen.
