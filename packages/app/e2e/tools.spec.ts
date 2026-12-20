import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { launch, selectChip, stubOpenDialog } from "./helpers";

/** Collects page errors so every flow also proves that nothing threw. */
function watchErrors(win: Page): string[] {
  const errors: string[] = [];
  win.on("pageerror", (e) => errors.push(String(e)));
  win.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

async function readChipIntoEditor(win: Page): Promise<void> {
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await win.getByRole("tab", { name: /Editor/ }).click();
}

const cell = (win: Page, offset: number) => win.locator(`.ed-bytes [data-offset="${offset}"]`);

async function stubSaveDialog(app: ElectronApplication, file: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path,
    })) as typeof dialog.showSaveDialog;
  }, file);
}

test("calculator: expressions, errors and the clickable bit grid", async () => {
  const { app, win } = await launch();
  const errors = watchErrors(win);
  await win.getByRole("tab", { name: "Calculator" }).click();
  await win.getByLabel("Expression").fill("0xFF & 0x0F");
  await expect(win.getByTestId("calc-Decimal")).toHaveText("15");
  await expect(win.getByTestId("calc-Hexadecimal")).toHaveText("0x0000 000F");
  await win.getByRole("button", { name: "bit 7" }).click();
  await expect(win.getByTestId("calc-Decimal")).toHaveText("143");
  await win.getByLabel("Expression").fill("1/0");
  await expect(win.getByRole("status").filter({ hasText: "Division by zero" })).toBeVisible();
  await win.getByLabel("Expression").fill("-1");
  await win.getByLabel("Width").selectOption("8");
  await win.getByLabel("Signed").check();
  await expect(win.getByTestId("calc-Decimal")).toHaveText("-1");
  await expect(win.getByTestId("calc-Hexadecimal")).toHaveText("0xFF");
  expect(errors).toEqual([]);
  await app.close();
});

test("editor: type, undo, redo, find, replace, and the unsaved-changes prompt", async () => {
  const { app, win } = await launch();
  const errors = watchErrors(win);
  await readChipIntoEditor(win);
  await expect(cell(win, 3)).toHaveText("ff");

  await cell(win, 3).click();
  await win.keyboard.type("DEAD");
  await expect(cell(win, 3)).toHaveText("de");
  await expect(cell(win, 4)).toHaveText("ad");
  await expect(win.locator(".status-line").getByText("modified")).toBeVisible();
  await expect(win.getByRole("tab", { name: /Editor/ }).locator(".dirty-dot")).toBeVisible();
  await expect(win.getByTestId("inspector")).toBeVisible();

  await win.keyboard.press("ControlOrMeta+z");
  await expect(cell(win, 4)).toHaveText("ff");
  await win.keyboard.press("ControlOrMeta+z");
  await expect(cell(win, 3)).toHaveText("ff");
  await expect(win.locator(".status-line").getByText("modified")).toBeHidden();
  await win.keyboard.press("ControlOrMeta+Shift+z");
  await win.keyboard.press("ControlOrMeta+Shift+z");
  await expect(cell(win, 4)).toHaveText("ad");

  await win.keyboard.press("ControlOrMeta+f");
  await win.getByLabel("Search for").fill("DE AD");
  await win.getByRole("button", { name: "Next", exact: true }).click();
  await expect(win.getByText("Found at 0x3.")).toBeVisible();
  await win.getByLabel("Replace with").fill("AA");
  await win.getByRole("button", { name: "Replace all" }).click();
  await expect(win.getByText(/same length/)).toBeVisible();
  await expect(cell(win, 3)).toHaveText("de"); // nothing changed
  await win.getByLabel("Replace with").fill("BE EF");
  await win.getByRole("button", { name: "Replace all" }).click();
  await expect(win.getByText("1 replaced.")).toBeVisible();
  await expect(cell(win, 3)).toHaveText("be");
  await expect(cell(win, 4)).toHaveText("ef");

  // Opening another file asks first; Cancel keeps the edits.
  await win.getByRole("button", { name: "Open file…" }).click();
  const prompt = win.getByRole("dialog", { name: "Discard unsaved changes?" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await expect(cell(win, 3)).toHaveText("be");
  expect(errors).toEqual([]);
  await app.close();
});

test("editor: opens an Intel HEX file, compares, shows checksums and saves as Intel HEX", async () => {
  const { app, win } = await launch();
  const errors = watchErrors(win);
  const dir = await mkdtemp(join(tmpdir(), "t48-e2e-tools-"));
  const hex = join(dir, "small.hex");
  await writeFile(hex, ":0400000001020304F2\n:00000001FF\n");
  await stubOpenDialog(app, hex);
  await win.getByRole("tab", { name: /Editor/ }).click();
  await win.getByRole("button", { name: "Open file…" }).click();
  await expect(win.getByText(/Imported 4 B from Intel HEX, start address 0x0\./)).toBeVisible();
  await expect(cell(win, 0)).toHaveText("01");
  await expect(cell(win, 3)).toHaveText("04");

  await cell(win, 1).click();
  await win.keyboard.type("99");
  await win.getByRole("tab", { name: "Compare" }).click();
  await win.getByRole("button", { name: "With the original (my changes)" }).click();
  await expect(
    win.getByTestId("diff-summary").getByText(/1 bytes differ in 1 ranges/),
  ).toBeVisible();
  await expect(cell(win, 1)).toHaveClass(/diff/);
  await win.getByRole("button", { name: "Next difference" }).click();

  await win.getByRole("tab", { name: "Checksums" }).click();
  await win.getByRole("button", { name: "Calculate" }).click();
  await expect(
    win.getByTestId("checksums").getByRole("rowheader", { name: "crc32", exact: true }),
  ).toBeVisible();

  const out = join(dir, "saved.hex");
  await stubSaveDialog(app, out);
  await win.getByLabel("Save as…").first().selectOption("ihex");
  await win.getByRole("button", { name: "Save as…" }).click();
  await expect(win.getByText(/Saved saved\.hex\./)).toBeVisible();
  const saved = await readFile(out, "utf8");
  expect(saved).toMatch(/^:04000000019903045B/); // 01 99 03 04 with checksum 5B
  expect(saved.trim().endsWith(":00000001FF")).toBe(true);
  await expect(win.locator(".status-line").getByText("modified")).toBeHidden(); // saving clears the marker
  expect(errors).toEqual([]);
  await app.close();
});

test("editor: checksums of the chip data match an independent CRC-32", async () => {
  const { app, win } = await launch();
  await readChipIntoEditor(win);
  await win.getByRole("tab", { name: "Checksums" }).click();
  await win.getByRole("button", { name: "Calculate" }).click();
  const row = win
    .getByTestId("checksums")
    .getByRole("row")
    .filter({ has: win.getByRole("rowheader", { name: "crc32", exact: true }) });
  await expect(row).toContainText("b4293435"); // zlib.crc32 of 8192 bytes of 0xFF
  await app.close();
});

test("registers: decodes a value and keeps the display settings across restarts", async () => {
  const first = await launch();
  const errors = watchErrors(first.win);
  await first.win.getByRole("tab", { name: "Registers" }).click();
  await first.win.getByRole("combobox", { name: "Register", exact: true }).selectOption("7");
  await first.win.getByLabel("Value").fill("0x93");
  const fields = first.win.getByTestId("register-fields");
  await expect(fields).toContainText("OUT [7] = 1");
  await expect(fields).toContainText("SQWE [4] = 1 (enabled)");
  await expect(first.win.getByTestId("register-value")).toHaveText("1001 0011");
  await first.win.getByLabel("Number base").selectOption("16");
  await expect(first.win.getByTestId("register-value")).toHaveText("0x93");
  expect(errors).toEqual([]);
  await first.app.close();

  const second = await launch({ userData: first.userData });
  await second.win.getByRole("tab", { name: "Registers" }).click();
  await second.win.getByRole("combobox", { name: "Register", exact: true }).selectOption("7");
  await second.win.getByLabel("Value").fill("0x93");
  await expect(second.win.getByTestId("register-value")).toHaveText("0x93"); // the setting survived
  await second.app.close();
});

test("the new tabs follow the language switch", async () => {
  const { app, win } = await launch();
  await win.getByRole("button", { name: "Settings" }).click();
  await win.getByLabel("Language").selectOption("de");
  await win.getByRole("button", { name: "Schließen" }).click();
  await expect(win.getByRole("tab", { name: "Rechner" })).toBeVisible();
  await expect(win.getByRole("tab", { name: "Register" })).toBeVisible();
  await win.getByRole("tab", { name: "Rechner" }).click();
  await expect(win.getByRole("heading", { name: "Programmierrechner" })).toBeVisible();
  await app.close();
});
