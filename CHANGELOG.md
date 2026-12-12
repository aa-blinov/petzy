# Changelog

All notable changes to petzy. Versions are ordered newest first.

<!--
  The format is Keep a Changelog. Each entry says what changed and why it
  was worth changing.

  The traps do not go here. They go in AGENTS.md, because the changelog is
  read by the people who use the software and the traps are read by whoever
  works on the code next.
-->

## [Unreleased]

### Added

- Nothing yet.

### Fixed

- A repeated account deletion after an interrupted first attempt now still takes the login off the records on pets already handed to their new owner, so a login registered again does not inherit the old account's name on them.
- The password rules, the most guessed passwords included, are now checked where a password is set (change in Settings, reset link, the admin's account form) and enforced by the admin API as by sign-up; an account made by an administrator is marked with its address still unconfirmed.
- After «Посмотреть сначала» the empty feed no longer says a pet is being shared with you; it says the feed is empty and offers to add a pet.
- A medical card opened by a vet's link says in one line what is not filled in yet instead of repeating it block by block, and the link's sheet lists every section the vet will see.
- The back button on the privacy policy and consent, opened by a direct link while signed out, lands on the sign-in screen instead of the closed feed behind it.
- Editing a record opens on the record's own pet even when no pet is chosen on this device; a medical record address naming another pet is corrected onto the record's pet, and deleting a medical record now asks first, like every other edit form.
- Demo seeding works again: the gabapentin course no longer starts with more capsules than its pack holds.
- The bottom navigation bar is now the specification's 80px with its 64x32 active indicator (a slim variant stays for a phone on its side), pressed controls answer with the 12% state layer only, record rows take the same layer on press, and text fields take the filled field's shape with its indicator line.

## 0.1.1 — 2026

### Added

- A person with no pet can look around before adding one: «Посмотреть сначала» on the first pet step opens the feed, which says it is empty and offers to add a pet.

### Fixed

- The sheet with all vaccinations and treatments fits the screen and scrolls inside, so the vaccinations below the treatments can be reached, and scrolling back to the top no longer closes the sheet. The weight sheet has the same height.
- Every checkbox, the consent at sign-up included, can be reached with Tab and ticked with Space.

## 0.1.0 — 2026

### Added

- The first release. What it does, in one paragraph, and what a user can
  do with it that they could not do before.
