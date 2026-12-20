# Dump history, profiles, favourites and recents — design addendum

Addendum to [the main design](2026-12-19-t48-programmer-design.md) (line "profiles ('jobs'), dump
history"). Target release: **0.3.0**. Approved scope: the maintainer asked to continue with
everything that is needed; the questions were settled by the rulings below.

## Why

Reading and writing chips is repetitive. People want to (a) get an earlier dump back, (b) repeat the
same job on the next chip with one click, and (c) find their few chips in a list of 29,735. The
roadmap also still claims "favourites, recents" for Phase 1, which were never built. A tool that
overwrites chips must also make it **hard to lose data**: every dump that could be needed is kept.

## Goals

- **Dump history:** every read and every automatic pre-write backup is kept with chip, time, size,
  SHA-256 and an editable note. Open in editor, compare, save as, restore to a chip, reveal in the
  file manager, delete.
- **Profiles ("jobs"):** a named recipe `chip + action (read | write | verify) + image file`. One
  click loads it and runs the normal, fully safeguarded flow. The same profile file works from the
  CLI.
- **Favourites and recents** in the chip picker.
- **Busy headline:** "in use by another program" instead of "No T48 found" when only the USB
  interface is taken.

## Non-goals

- No cloud, no sync, no accounts. No scripting language (Phase 6).
- Profiles do not chain several actions and never skip a safety step.
- No automatic deletion of anything that protects a chip (pre-write backups, noted dumps).

## Approaches considered

| | History storage | Profile image |
|---|---|---|
| A | One `index.json` for the folder | Embedded copy in the profile |
| **B (chosen)** | **One small `<dump>.json` sidecar per dump, no shared index** | **Path + size + SHA-256 of the file** |
| C | SQLite | Path only |

*History:* the CLI and the app both write backups into folders. A shared index would need locking
across processes and loses an entry on any crash between "file written" and "index written". With a
sidecar per dump nothing is shared: concurrent writers touch different files, a crash leaves at worst
a dump without metadata (still listed, from its file name), and deleting a dump is deleting its
files. C adds a native dependency for a list of a few hundred rows.
*Profile image:* an embedded copy goes stale silently when the user rebuilds the firmware file; a
bare path cannot notice a changed file. Path + hash lets the app say "the file changed since you
saved this profile" before anything is written.

## Rulings

1. **Names.** Dumps are `<chip>_<YYYYMMDD-HHMMSS>[_read][_n].bin` plus `<same>.json` (`t48-dump/1`).
   The id is the file name without `.bin`. Old backups without a sidecar are listed as `backup` with
   unknown chip id (open/compare/delete work; restore needs the chip, so it is disabled).
2. **The sidecar never contains a path.** The data file is always `<id>.bin` in the history folder,
   so a tampered sidecar cannot point anywhere else. Ids are validated (`[A-Za-z0-9._-]`, no `..`).
3. **Reads are saved automatically**, newest 50 by default (`historyKeepReads`, 0 = off). Pruning
   removes only unnoted *reads*, oldest first, also when they exceed 1 GiB together. Backups and
   dumps with a note are never pruned. An identical read (same chip, same SHA-256 as the newest dump
   of that chip) is not stored twice.
4. **A failed history save never fails a read** (the data is still shown, with a warning). A failed
   *backup* still aborts a write before the chip is touched — unchanged.
5. **Restore** is load + chip selection + the normal write confirmation. No shortcut.
6. **Profiles live in `<userData>/profiles/<uuid>.json`** (`t48-profile/1`, a plain file the CLI can
   read too). The renderer never sends a path: main shows the file dialog itself. A profile cannot
   carry `force`, cannot target a `listed` chip, and for `write`/`verify` needs an image whose size
   fits the chip.
7. **Image changed or missing:** loading a profile reports `ok | changed | missing`. `changed` needs
   an explicit "use the new file" (the hash is then updated); `missing` offers "choose file". The
   CLI refuses both unless `--accept-changed` is given for `changed`.
8. **Recents** are chips a job was started for (last 12); **favourites** are starred chips (max
   200); both are sanitised string arrays in `settings.json`.
9. **Windows:** all path handling uses `node:path`; displayed paths are shown as the OS gives them.
