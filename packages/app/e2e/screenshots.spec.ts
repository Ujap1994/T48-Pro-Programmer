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
});
