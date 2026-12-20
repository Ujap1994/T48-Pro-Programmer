# Polish and packaging (0.4.1) — plan

**Goal:** Small usability fixes the maintainer asked for or that earlier reviews deferred, and the two Linux formats that
are still missing (Flatpak, Snap). No device protocol changes.

**Scope (decided without further questions; each item is small and tested):**

1. **Plural wording.** "1 chips" → "1 chip" (EN) / "1 Chip" (DE).
2. **German self-test messages.** The self-test summary and the failed checks are shown from the check id and group in
   the user's language; the core's English text stays as technical detail (and for the CLI JSON).
3. **Data folder name.** The app's data lives in `…/@t48/app` (the npm package name). Set `productName`, so it becomes
   `T48 Pro Programmer`, and **migrate** `settings.json` and the `profiles` folder from the old place on first start.
   Nothing is deleted from the old place. History and backups live in Documents and are not touched.
4. **Flatpak and Snap** in the release workflow, each verified by the dry run and by `check-assets.sh`
   (format present, name `t48-pro-programmer`, udev rule or the USB permission documented).

**Verification:** unit tests for 1–3 (migration with temp folders: copies once, never overwrites, no-op without legacy);
E2E for 1 and 2; dry run of the release workflow for 4. Release: 0.4.1, then install the macOS app.

## Tasks
- [ ] Task 1: plural + German self-test messages (renderer lib + tests, E2E).
- [ ] Task 2: product name + settings/profiles migration (main process + tests, docs paths).
- [ ] Task 3: Flatpak + Snap (electron-builder.yml, release.yml, check-assets.sh, dry runs).
- [ ] Task 4: docs, changelog, roadmap, version 0.4.1, release, install.
