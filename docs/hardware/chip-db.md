# Chip database

`data/chips.json` is generated from the open-source **minipro** project's
`infoic.xml` (GPL-3.0-or-later, see `NOTICE`) with
`tools/chipdb/convert.ts`. It is the list the chip picker searches.

## Source and selection

- minipro git revision `3e2f491` (2026-09-21); the file documents itself as
  derived from XGPro V12.90.
- The T48 uses the `INFOIC2PLUS` section. The `INFOICT76` section (T76 only)
  and user-defined `<custom>` devices are not used.
- An entry is a T48 device if its `pin_map` carries no programmer flag at all
  (valid for every programmer) or carries the T48 flag `0x40000000`. Entries
  flagged only for the T56 or the TL866II+ are dropped.

## Numbers

| Item | Value |
|------|-------|
| Database entries (`<ic>`) kept | 10,129 |
| Chips after splitting `NAME@PACKAGE` variants | 29,735 |
| minipro's own figure for the T48 | 29,739 |
| File size | about 1.5 MB |

The difference of 4 chips to minipro's documented figure is not explained;
it does not affect the 24Cxx family. The vendor's current device list
(software V13.26) is newer than this database; chips present only there are
not listed in the app until the database is refreshed.

## Format `t48-chips/1`

One JSON object: `manufacturers` (list), `columns` (field order) and `rows`
(one array per database entry, manufacturer stored as an index). Names with
commas are variants of one entry (`24LC64,24LC64@SOIC8,24LC64@TSSOP8`) and
become one chip each. The id is `<manufacturer>/<name>`; when the source
defines the same name twice for one manufacturer (15 cases, e.g. NAND chips
with different chip-ID revisions) the later ones get `#2`, `#3`.

Manufacturer names are kept as in the source (for example `MICROCHIP memory`);
display names can be cleaned up later without changing ids.

## Support levels

Only the I²C 24Cxx EEPROM family (type memory, protocol `0x01`) is marked
*experimental*; everything else is *listed*. A level is raised only when it is
earned on hardware or by trace verification.

## Regenerating

```
npx tsx tools/chipdb/convert.ts <path>/infoic.xml data/chips.json "<source note>"
```
