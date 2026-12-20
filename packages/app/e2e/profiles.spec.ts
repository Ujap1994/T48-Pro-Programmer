import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { launch, selectChip, stubOpenDialog, stubSaveDialog, type Session } from "./helpers";

const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);
const inverted = Uint8Array.from(marker, (b) => b ^ 0xff);

async function tempFile(name: string, data: Uint8Array): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "t48-e2e-profile-"));
  const file = join(dir, name);
  await writeFile(file, data);
  return file;
}

const profilesTab = (win: Page) => win.getByRole("tab", { name: "Profiles" });
const rows = (win: Page) => win.locator(".profile-row");
const backupCount = async (s: Session): Promise<number> =>
  (await readdir(s.backups).catch(() => [])).filter((n) => n.endsWith(".bin")).length;

/** Creates a profile through the dialog of the Profiles tab (the file comes from the stubbed dialog). */
async function createProfile(
  s: Session,
  options: {
    name: string;
    action: "Write file to chip" | "Verify against file" | "Read chip";
    file?: string;
  },
): Promise<void> {
  const { win, app } = s;
  await profilesTab(win).click();
  await win.getByRole("button", { name: "New profile…" }).click();
  const dialog = win.getByRole("dialog", { name: "New profile" });
  await dialog.getByLabel("Name").fill(options.name);
  await dialog.getByRole("radio", { name: options.action }).check();
  if (options.file) {
    await stubOpenDialog(app, options.file);
    await dialog.getByRole("radio", { name: "Choose a file…" }).check();
  }
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(win.getByRole("dialog", { name: "New profile" })).toHaveCount(0);
}

test("a write profile runs through the normal confirmation and writes the chip", async () => {
  const s = await launch();
  const { win, backups } = s;
  await selectChip(win, "24LC64");
  const file = await tempFile("clock.bin", marker);
  await createProfile(s, { name: "Clock firmware", action: "Write file to chip", file });
  await expect(win.locator(".profiles")).toContainText("t48 job FILE.json");
  const row = rows(win).first();
  await expect(row).toContainText("Clock firmware");
  await expect(row).toContainText("24LC64");
  await expect(row).toContainText("clock.bin");
  await expect(row.locator(".image-state")).toHaveText("File unchanged");
  await row.getByRole("button", { name: "Run" }).click();
  const dialog = win.getByRole("dialog", { name: "Write to the chip?" });
  await expect(dialog).toContainText("Clock firmware");
  expect(await backupCount(s)).toBe(0); // nothing happens before the answer
  await dialog.getByRole("button", { name: "Write", exact: true }).click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
  expect(await backupCount(s)).toBe(1);
  await win.getByRole("button", { name: "Verify against file" }).click();
  await expect(win.getByText("The chip matches the file.")).toBeVisible();
  await profilesTab(win).click();
  await expect(rows(win).first().locator(".last-run")).toContainText("succeeded");
  expect(backups).toBeTruthy();
  await s.app.close();
});

test("a verify profile reports a mismatch, then a match after the chip was written", async () => {
  const s = await launch();
  const { win } = s;
  await selectChip(win, "24LC64");
  const file = await tempFile("clock.bin", marker);
  await createProfile(s, { name: "Check clock", action: "Verify against file", file });
  await createProfile(s, { name: "Flash clock", action: "Write file to chip", file });
  await rows(win).filter({ hasText: "Check clock" }).getByRole("button", { name: "Run" }).click();
  await expect(win.getByText(/The chip differs from the file at address 0x0/)).toBeVisible();
  await profilesTab(win).click();
  await expect(rows(win).filter({ hasText: "Check clock" }).locator(".last-run")).toContainText(
    "failed",
  );
  await rows(win).filter({ hasText: "Flash clock" }).getByRole("button", { name: "Run" }).click();
  await win
    .getByRole("dialog", { name: "Write to the chip?" })
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
  await profilesTab(win).click();
  await rows(win).filter({ hasText: "Check clock" }).getByRole("button", { name: "Run" }).click();
  await expect(win.getByText("The chip matches the file.")).toBeVisible();
  await s.app.close();
});

test("a read profile keeps the dump in the history", async () => {
  const s = await launch();
  const { win } = s;
  await selectChip(win, "24LC64");
  await createProfile(s, { name: "Dump the chip", action: "Read chip" });
  await rows(win).first().getByRole("button", { name: "Run" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await win.getByRole("tab", { name: "History" }).click();
  await expect(win.locator(".history-row")).toHaveCount(1);
  await s.app.close();
});

test("a changed file asks before it is used; cancelling writes nothing", async () => {
  const s = await launch();
  const { win } = s;
  await selectChip(win, "24LC64");
  const file = await tempFile("clock.bin", marker);
  await createProfile(s, { name: "Clock firmware", action: "Write file to chip", file });
  await writeFile(file, inverted); // the firmware was rebuilt
  await profilesTab(win).click(); // reload the list
  await win.getByRole("tab", { name: "Chip" }).click();
  await profilesTab(win).click();
  await expect(rows(win).first().locator(".image-state")).toHaveText("File changed");
  await rows(win).first().getByRole("button", { name: "Run" }).click();
  const changed = win.getByRole("dialog", { name: "The file has changed" });
  await expect(changed).toBeVisible();
  await changed.getByRole("button", { name: "Cancel" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  expect(await backupCount(s)).toBe(0);

  await rows(win).first().getByRole("button", { name: "Run" }).click();
  await win
    .getByRole("dialog", { name: "The file has changed" })
    .getByRole("button", { name: "Use new file" })
    .click();
  await win
    .getByRole("dialog", { name: "Write to the chip?" })
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
  await win.getByRole("button", { name: "Verify against file" }).click();
  await expect(win.getByText("The chip matches the file.")).toBeVisible();
  await profilesTab(win).click();
  await expect(rows(win).first().locator(".image-state")).toHaveText("File unchanged");
  await s.app.close();
});

test("a missing file offers Choose file…", async () => {
  const s = await launch();
  const { win, app } = s;
  await selectChip(win, "24LC64");
  const file = await tempFile("clock.bin", marker);
  await createProfile(s, { name: "Clock firmware", action: "Write file to chip", file });
  await rm(file);
  await win.getByRole("tab", { name: "Chip" }).click();
  await profilesTab(win).click();
  const row = rows(win).first();
  await expect(row.locator(".image-state")).toHaveText("File missing");
  await expect(row.getByRole("button", { name: "Run" })).toBeDisabled();
  const other = await tempFile("moved.bin", marker);
  await stubOpenDialog(app, other);
  await row.getByRole("button", { name: "Choose file…" }).click();
  await expect(row.locator(".image-state")).toHaveText("File unchanged");
  await expect(row).toContainText("moved.bin");
  await expect(row.getByRole("button", { name: "Run" })).toBeEnabled();
  await app.close();
});

test("a chip this version cannot program gets no profile", async () => {
  const { app, win } = await launch();
  await win.fill(".search", "ATMEGA328P"); // a microcontroller: listed only (flash chips can be read now)
  await win.getByRole("radio", { name: "All" }).click();
  const listed = win.locator(".chip-row", { hasText: "Listed only" }).first();
  await listed.click();
  await profilesTab(win).click();
  await win.getByRole("button", { name: "New profile…" }).click();
  const dialog = win.getByRole("dialog", { name: "New profile" });
  await dialog.getByLabel("Name").fill("Nope");
  await dialog.getByRole("radio", { name: "Read chip" }).check();
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toContainText("This version cannot do this with this chip.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(rows(win)).toHaveCount(0);
  await app.close();
});

test("deleting a profile asks first and keeps the image file", async () => {
  const s = await launch();
  const { win } = s;
  await selectChip(win, "24LC64");
  const file = await tempFile("clock.bin", marker);
  await createProfile(s, { name: "Clock firmware", action: "Write file to chip", file });
  await rows(win).first().getByRole("button", { name: "Delete…" }).click();
  await win.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(rows(win)).toHaveCount(1);
  await rows(win).first().getByRole("button", { name: "Delete…" }).click();
  await win.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows(win)).toHaveCount(0);
  expect((await readFile(file)).length).toBe(8192);
  await s.app.close();
});

test("the Chip tab can save the data in the editor as a profile", async () => {
  const s = await launch();
  const { win, app } = s;
  await selectChip(win, "24LC64");
  const source = await tempFile("source.bin", marker);
  await stubOpenDialog(app, source);
  await win.getByRole("button", { name: "Open file…" }).click();
  await expect(win.getByText(/source\.bin · 8 KiB/)).toBeVisible();
  const target = join(await mkdtemp(join(tmpdir(), "t48-e2e-profile-")), "saved.bin");
  await stubSaveDialog(app, target);
  await win.getByRole("button", { name: "Save as profile…" }).click();
  const dialog = win.getByRole("dialog", { name: "New profile" });
  await dialog.getByLabel("Name").fill("From the editor");
  await dialog.getByRole("radio", { name: "Current editor data" }).check();
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(profilesTab(win)).toHaveAttribute("aria-selected", "true");
  await expect(rows(win).first()).toContainText("From the editor");
  await expect(rows(win).first()).toContainText("saved.bin");
  expect([...(await readFile(target))]).toEqual([...marker]);
  await app.close();
});

test("a file that cannot be read gives a message and keeps the dialog open", async () => {
  const s = await launch();
  const { win, app } = s;
  await selectChip(win, "24LC64");
  await profilesTab(win).click();
  await win.getByRole("button", { name: "New profile…" }).click();
  const dialog = win.getByRole("dialog", { name: "New profile" });
  await dialog.getByLabel("Name").fill("Broken");
  await dialog.getByRole("radio", { name: "Write file to chip" }).check();
  await stubOpenDialog(app, tmpdir()); // a folder, not a file
  await dialog.getByRole("radio", { name: "Choose a file…" }).check();
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toContainText("The file could not be read.");
  await expect(dialog.getByRole("button", { name: "Create" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(rows(win)).toHaveCount(0);
  await app.close();
});
