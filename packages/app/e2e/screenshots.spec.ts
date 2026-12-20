/**
 * Generates the screenshots used in the documentation, from the simulator
 * (no real device, no personal data). Run with: npm run docs:screenshots
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type Page } from "@playwright/test";
import { fakeReleaseServer, launch, selectChip, stubOpenDialog } from "./helpers";

test.skip(!process.env.T48_SCREENSHOTS, "set T48_SCREENSHOTS=1 (npm run docs:screenshots)");

const IMG = resolve(process.cwd(), "docs", "img");
const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);
const shot = (win: Page, name: string) => win.screenshot({ path: join(IMG, name) });

test("documentation screenshots", async () => {
  const { server, base } = await fakeReleaseServer({
    tag_name: "v1.2.3",
    body: "Example release notes\n\n- This text only illustrates the update dialog.\n- Real notes come from the GitHub release page.",
    html_url: "https://github.com/Ujap1994/T48-Pro-Programmer/releases/tag/v1.2.3",
    prerelease: false,
    draft: false,
  });
  const { app, win } = await launch({
    settings: { updateCheck: true },
    env: { T48_UPDATE_API: base },
  });
  await win.emulateMedia({ colorScheme: "dark" });

  // The update dialog appears on start.
  await win.getByRole("dialog", { name: "A new version is available" }).waitFor();
  await shot(win, "06-update.png");
  await win.getByRole("button", { name: "Cancel" }).click();

  await selectChip(win, "24LC64");
  await shot(win, "01-main.png");

  const dir = await mkdtemp(join(tmpdir(), "t48-shot-"));
  const file = join(dir, "firmware-8k.bin");
  await writeFile(file, marker);
  await stubOpenDialog(app, file);
  await win.getByRole("button", { name: "Open file…" }).click();
  await win.getByRole("button", { name: "Write file to chip" }).click();
  await shot(win, "03-write-confirm.png");
  await win.getByRole("button", { name: "Write", exact: true }).click();
  await win.getByText(/Written and verified/).waitFor();
  await win.locator(".actions").scrollIntoViewIfNeeded();
  await shot(win, "04-safety-checks.png");

  await win.getByRole("button", { name: "Read chip" }).click();
  await win.getByText(/Read 8 KiB from 24LC64/).waitFor();
  await shot(win, "02-read-hex.png");

  await win.getByRole("button", { name: "Settings" }).click();
  await win
    .locator(".modal code")
    .evaluate((el) => (el.textContent = "~/Documents/T48 Pro Programmer/Backups"));
  await shot(win, "05-settings.png");
  await win.getByLabel("Language").selectOption("de");
  await win.getByRole("button", { name: "Schließen" }).click();
  await shot(win, "07-german.png");
  await win.getByRole("button", { name: "Einstellungen" }).click();
  await win.getByLabel("Sprache").selectOption("en");
  await win.getByRole("button", { name: "Close" }).click();

  await selectChip(win, "24LC64@SOIC8");
  await win.locator(".detail").waitFor();
  await shot(win, "08-adapter-package.png");

  // ---- Favourites, profiles and history ----
  for (const name of ["24LC64", "24LC256", "24C02"]) {
    await selectChip(win, name);
    await win.getByRole("button", { name: "Favourite", exact: true }).click();
  }
  await selectChip(win, "24LC64");
  await win.fill(".search", "");
  await win.getByRole("radio", { name: "Favourites" }).click();
  await win.locator(".chip-row").nth(2).waitFor();
  await shot(win, "15-favourites.png");
  await win.getByRole("radio", { name: "All" }).click();

  await win.getByRole("tab", { name: "Profiles" }).click();
  const profiles = [
    ["Clock firmware", "Write file to chip", true],
    ["Dump the chip", "Read chip", false],
  ] as const;
  for (const [name, action, withFile] of profiles) {
    await win.getByRole("button", { name: "New profile…" }).click();
    const dialog = win.getByRole("dialog", { name: "New profile" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByRole("radio", { name: action }).check();
    if (withFile) {
      await stubOpenDialog(app, file);
      await dialog.getByRole("radio", { name: "Choose a file…" }).check();
    }
    await dialog.getByRole("button", { name: "Create" }).click();
    await dialog.waitFor({ state: "detached" });
  }
  await win
    .locator(".profile-row", { hasText: "Dump the chip" })
    .getByRole("button", { name: "Run" })
    .click();
  await win.getByText(/Read 8 KiB from 24LC64/).waitFor();
  await win.getByRole("tab", { name: "Profiles" }).click();
  await win.locator(".profile-row").first().waitFor();
  await win
    .locator(".profiles code")
    .evaluate(
      (el) => (el.textContent = "~/Library/Application Support/T48 Pro Programmer/profiles"),
    );
  await shot(win, "14-profiles.png");

  await win.getByRole("tab", { name: "History" }).click();
  const backupRow = win.locator(".history-row", { has: win.locator(".kind.backup") });
  await backupRow.getByLabel("Note").fill("Before the firmware change");
  await backupRow.getByLabel("Note").blur();
  for (const box of await win.locator(".history-row").getByRole("checkbox").all())
    await box.check();
  await win.getByRole("button", { name: "Compare" }).click();
  await win.getByRole("status").filter({ hasText: "differ" }).waitFor();
  await win
    .locator(".history code")
    .first()
    .evaluate((el) => (el.textContent = "~/Documents/T48 Pro Programmer/Backups"));
  await shot(win, "13-history.png");
  await win.getByRole("tab", { name: "Chip" }).click();

  // ---- Phase 3 tools ----
  await win.getByRole("tab", { name: /Editor/ }).click();
  await win.locator('.ed-bytes [data-offset="16"]').click();
  await win.keyboard.type("CAFEBABE");
  await win.keyboard.press("ControlOrMeta+f");
  await win.getByLabel("Search for").fill("CA FE");
  await win.getByRole("button", { name: "Next", exact: true }).click();
  await shot(win, "09-editor.png");
  await win.getByRole("tab", { name: "Compare" }).click();
  await win.getByRole("button", { name: "With the original (my changes)" }).click();
  await win.getByTestId("diff-summary").waitFor();
  await shot(win, "12-compare.png");

  await win.getByRole("tab", { name: "Calculator" }).click();
  await win.getByLabel("Expression").fill("0xFF & (1 << 4)");
  await win.locator('input[type="datetime-local"]').fill("2026-12-20T13:45:09");
  await shot(win, "10-calculator.png");

  await win.getByRole("tab", { name: "Registers" }).click();
  await win.getByRole("combobox", { name: "Register", exact: true }).selectOption("7");
  await win.getByLabel("Value").fill("0x93");
  await shot(win, "11-registers.png");

  await app.close();
  server.close();

  // ---- Diagnostics (a second instance with two shorted pins, so the scan has something to show) ----
  const diag = await launch({ env: { T48_SIM_STUCK_LOW: "5", T48_SIM_STUCK_HIGH: "9" } });
  await diag.win.emulateMedia({ colorScheme: "dark" });
  await diag.win.getByRole("tab", { name: "Diagnostics" }).click();
  await diag.win.getByRole("button", { name: "Start live view" }).click();
  await diag.win.getByRole("radio", { name: "Pull-up" }).check();
  await diag.win.locator('.rail[data-rail="usb"] .verdict').waitFor();
  await diag.win.getByRole("button", { name: "Scan pins" }).click();
  await diag.win.locator(".scan-result").waitFor();
  await diag.win.locator(".zif .pin[data-pin='20'][data-level='high']").waitFor();
  await shot(diag.win, "16-diagnostics.png");
  await diag.win.getByRole("button", { name: "Stop live view" }).click();
  await diag.win.getByRole("button", { name: "Self-test…" }).click();
  await shot(diag.win, "17-selftest.png");
  await diag.app.close();
});

test("screenshots of a read-only chip and of a chip ID mismatch", async () => {
  // A flash with an ID: readable (trace-verified), not writable.
  const first = await launch();
  await first.win.setViewportSize({ width: 1240, height: 1000 });
  await first.win.emulateMedia({ colorScheme: "dark" });
  await selectChip(first.win, "SST37VF512", "SST");
  await first.win.getByRole("button", { name: "Read chip" }).click();
  await first.win.getByText(/Read 64 KiB from SST37VF512/).waitFor();
  await shot(first.win, "18-read-only-chip.png");
  await first.app.close();

  // The wrong chip in the socket: refused, with a deliberate second step.
  const second = await launch({ env: { T48_SIM_CHIP_ID: "0000" } });
  await second.win.setViewportSize({ width: 1240, height: 1000 });
  await second.win.emulateMedia({ colorScheme: "dark" });
  await selectChip(second.win, "SST37VF512", "SST");
  await second.win.getByRole("button", { name: "Read chip" }).click();
  await second.win.locator(".message.error summary").click();
  await shot(second.win, "19-chip-id-mismatch.png");
  await second.app.close();
});
