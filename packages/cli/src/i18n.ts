export type Lang = "en" | "de";

const catalogue = {
  en: {
    "device.model": "Programmer",
    "device.firmware": "Firmware",
    "device.voltage": "USB voltage",
    "device.speed": "USB speed",
    "devices.none": "No T48 found.",
    "chips.found": "{count} chips found, showing {shown}.",
    "read.done": "Read {bytes} bytes from {chip} into {file}.",
    "write.done": "Wrote and verified {chip}. Backup of the previous contents: {backup}",
    "write.dryrun": "Dry run: everything checked, nothing written.",
    "verify.ok": "Verification passed: the chip matches the file.",
    "verify.mismatch": "Verification failed at address 0x{address}.",
    "check.skipped": "skipped",
    "diag.device": "Programmer: T48, firmware {firmware}, USB {speed} Mbit/s",
    "diag.rail": "  {name}: {volts} V",
    "diag.usb": "USB supply: {volts} V ({level})",
    "diag.usb.ok": "good",
    "diag.usb.low": "low: weak port, hub or cable?",
    "diag.usb.bad": "too low",
    "diag.usb.high": "too high",
    "diag.rails": "Supply rails (internal, as measured):",
    "diag.overcurrent": "Over-current: {state}",
    "diag.none": "none",
    "diag.reported": "REPORTED",
    "diag.pins": "Pins high (pulls: {pulls}): {list}",
    "diag.nothing": "(none)",
    "diag.scan.clean": "Pin scan: no stuck pins.",
    "diag.scan.found": "Pin scan: {count} pin(s) do not follow the pulls:",
    "diag.scan.pin": "  pin {pin}: {kind}",
    "diag.scan.note":
      "This is not a contact test: it shows what the pins do, not whether a chip sits correctly.",
    "selftest.passed": "Self-test passed: {total} checks, no errors.",
    "selftest.failed": "Self-test found {errors} problem(s) in {total} checks:",
    "selftest.item": "  {group}{pin}: {message}",
    usage:
      "Usage: t48 <command> [options]\n\nCommands:\n  devices                     List connected programmers\n  info                        Show programmer information\n  chips <query>               Search the chip list\n  read   --chip C --out FILE  Read a chip into a file\n  write  --chip C --in FILE   Write a file to a chip (backup + verify)\n  verify --chip C --in FILE   Compare a chip with a file\n  diag                        Supply rails and pin levels (read-only; --pulls none|up|down, --scan)\n  selftest --socket-empty     Hardware self-test: drives voltages onto every pin, EMPTY socket only\n  job FILE.json               Run a profile saved by the app (read needs --out)\n  calc <expression>           Programmer's calculator (--bits 8|16|32|64 --signed; use -- before a leading minus)\n  checksum <file>             CRC, sums and hashes (--algo crc32,md5,...)\n  diff <a> <b>                Compare two files (exit 5 when they differ)\n  convert <in> <out>          Convert between BIN, Intel HEX and S-record (--to --start)\n\nOptions:\n  --json  --lang en|de  --simulator  --quiet  --help\n  read/verify/write: --ignore-chip-id   write: --force --dry-run --backup-dir DIR\n  job: --out FILE (read) --backup-dir DIR --dry-run --accept-changed (never --force or --ignore-chip-id)\n  chips: --manufacturer --type --package --support --limit N\n\nExit codes: 0 ok, 1 error, 2 usage, 3 device, 4 safety check failed,\n            5 verify mismatch, 6 over-current, 130 cancelled",
  },
  de: {
    "device.model": "Programmer",
    "device.firmware": "Firmware",
    "device.voltage": "USB-Spannung",
    "device.speed": "USB-Geschwindigkeit",
    "devices.none": "Kein T48 gefunden.",
    "chips.found": "{count} Chips gefunden, {shown} angezeigt.",
    "read.done": "{bytes} Bytes von {chip} in {file} gelesen.",
    "write.done": "{chip} geschrieben und geprüft. Sicherung des vorherigen Inhalts: {backup}",
    "write.dryrun": "Testlauf: alles geprüft, nichts geschrieben.",
    "verify.ok": "Prüfung bestanden: Der Chip stimmt mit der Datei überein.",
    "verify.mismatch": "Prüfung fehlgeschlagen bei Adresse 0x{address}.",
    "check.skipped": "übersprungen",
    "diag.device": "Programmer: T48, Firmware {firmware}, USB {speed} Mbit/s",
    "diag.rail": "  {name}: {volts} V",
    "diag.usb": "USB-Versorgung: {volts} V ({level})",
    "diag.usb.ok": "gut",
    "diag.usb.low": "niedrig: schwacher Anschluss, Hub oder Kabel?",
    "diag.usb.bad": "zu niedrig",
    "diag.usb.high": "zu hoch",
    "diag.rails": "Versorgungsschienen (intern, wie gemessen):",
    "diag.overcurrent": "Überstrom: {state}",
    "diag.none": "keiner",
    "diag.reported": "GEMELDET",
    "diag.pins": "Pins hoch (Pulls: {pulls}): {list}",
    "diag.nothing": "(keine)",
    "diag.scan.clean": "Pin-Scan: keine hängenden Pins.",
    "diag.scan.found": "Pin-Scan: {count} Pin(s) folgen den Pulls nicht:",
    "diag.scan.pin": "  Pin {pin}: {kind}",
    "diag.scan.note":
      "Das ist kein Kontakttest: Er zeigt, was die Pins tun, nicht ob ein Chip richtig sitzt.",
    "selftest.passed": "Selbsttest bestanden: {total} Prüfungen, keine Fehler.",
    "selftest.failed": "Selbsttest hat {errors} Problem(e) in {total} Prüfungen gefunden:",
    "selftest.item": "  {group}{pin}: {message}",
    usage:
      "Verwendung: t48 <Befehl> [Optionen]\n\nBefehle:\n  devices                     Angeschlossene Programmer auflisten\n  info                        Programmer-Informationen anzeigen\n  chips <Suche>               Chipliste durchsuchen\n  read   --chip C --out DATEI Chip in eine Datei lesen\n  write  --chip C --in DATEI  Datei auf einen Chip schreiben (Sicherung + Prüfung)\n  verify --chip C --in DATEI  Chip mit einer Datei vergleichen\n  diag                        Versorgungsschienen und Pin-Pegel (nur lesend; --pulls none|up|down, --scan)\n  selftest --socket-empty     Hardware-Selbsttest: legt Spannungen an jeden Pin, NUR bei leerem Sockel\n  job DATEI.json              Ein in der App gespeichertes Profil ausführen (Lesen braucht --out)\n  calc <Ausdruck>             Programmierrechner (--bits 8|16|32|64 --signed; bei führendem Minus vorher --)\n  checksum <Datei>            CRC, Summen und Hashes (--algo crc32,md5,...)\n  diff <a> <b>                Zwei Dateien vergleichen (Exit 5 bei Unterschied)\n  convert <ein> <aus>         Zwischen BIN, Intel HEX und S-Record wandeln (--to --start)\n\nOptionen:\n  --json  --lang en|de  --simulator  --quiet  --help\n  Lesen/Prüfen/Schreiben: --ignore-chip-id   write: --force --dry-run --backup-dir VERZ\n  job: --out DATEI (Lesen) --backup-dir VERZ --dry-run --accept-changed (nie --force oder --ignore-chip-id)\n  chips: --manufacturer --type --package --support --limit N\n\nExit-Codes: 0 ok, 1 Fehler, 2 Aufruf, 3 Gerät, 4 Sicherheitsprüfung,\n            5 Prüfung fehlgeschlagen, 6 Überstrom, 130 abgebrochen",
  },
} as const;

export type Key = keyof (typeof catalogue)["en"];

export function detectLang(
  requested: string | undefined,
  env: Record<string, string | undefined>,
): Lang {
  const value = (requested ?? env.T48_LANG ?? env.LC_ALL ?? env.LANG ?? "").toLowerCase();
  return value.startsWith("de") ? "de" : "en";
}

export function translator(lang: Lang) {
  return (key: Key, params: Record<string, string | number> = {}): string =>
    catalogue[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ""));
}
