import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { launch, selectChip, stubOpenDialog, type Session } from "./helpers";

const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

async function readChip(win: Page): Promise<void> {
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
}

/** Opens a file with the marker contents and writes it to the (simulated) chip. */
async function writeMarker({ app, win }: Session): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "t48-e2e-file-"));
  const file = join(dir, "marker.bin");
  await writeFile(file, marker);
  await stubOpenDialog(app, file);
  await win.getByRole("button", { name: "Open file…" }).click();
  await expect(win.getByText(/marker\.bin · 8 KiB/)).toBeVisible();
  await win.getByRole("button", { name: "Write file to chip" }).click();
  await win.getByRole("button", { name: "Write", exact: true }).click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
}

const historyTab = (win: Page) => win.getByRole("tab", { name: "History" });
const rows = (win: Page) => win.locator(".history-row");

test("a read appears in the history with chip, size and checksum", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await readChip(win);
  await historyTab(win).click();
  await expect(rows(win)).toHaveCount(1);
  const row = rows(win).first();
  await expect(row).toContainText("24LC64");
  await expect(row.locator(".kind")).toHaveText("Read");
  await expect(row).toContainText("8 KiB");
  await expect(row.locator(".hash")).toHaveText(/^[0-9a-f]{8}$/);
  await app.close();
});

test("an empty history says so", async () => {
  const { app, win } = await launch();
  await historyTab(win).click();
  await expect(win.getByText("Nothing here yet.")).toBeVisible();
  await app.close();
});

test("the backup of a write is listed as Backup", async () => {
  const session = await launch();
  await selectChip(session.win, "24LC64");
  await writeMarker(session);
  await historyTab(session.win).click();
  await expect(rows(session.win)).toHaveCount(1);
  await expect(rows(session.win).first().locator(".kind")).toHaveText("Backup");
  await session.app.close();
});

test("a note stays after leaving the tab", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await readChip(win);
  await historyTab(win).click();
  await rows(win).first().getByLabel("Note").fill("first dump");
  await rows(win).first().getByLabel("Note").blur();
  await win.getByRole("tab", { name: "Chip" }).click();
  await historyTab(win).click();
  await expect(rows(win).first().getByLabel("Note")).toHaveValue("first dump");
  await app.close();
});

test("open in editor shows the dump in the Editor tab", async () => {
  const session = await launch();
  const { win } = session;
  await selectChip(win, "24LC64");
  await writeMarker(session);
  await readChip(win); // now holds the marker
  await historyTab(win).click();
  await rows(win)
    .filter({ has: win.locator(".kind", { hasText: "Read" }) })
    .first()
    .getByRole("button", { name: "Open in editor" })
    .click();
  await expect(win.getByRole("tab", { name: /Editor/ })).toHaveAttribute("aria-selected", "true");
  await expect(win.locator('.ed-bytes [data-offset="0"]')).toHaveText("07");
  await session.app.close();
});

test("compare names the first differing address", async () => {
  const session = await launch();
  const { win } = session;
  await selectChip(win, "24LC64");
  await readChip(win); // blank
  await writeMarker(session);
  await readChip(win); // marker
  await historyTab(win).click();
  const reads = rows(win).filter({ has: win.locator(".kind", { hasText: "Read" }) });
  await expect(reads).toHaveCount(2);
  await reads.nth(0).getByRole("checkbox").check();
  await reads.nth(1).getByRole("checkbox").check();
  await win.getByRole("button", { name: "Compare" }).click();
  await expect(win.getByRole("status").filter({ hasText: /differ/ })).toContainText(
    "first difference at 0x00000000",
  );
  await session.app.close();
});

test("compare with the editor says when the data is identical", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await readChip(win);
  await historyTab(win).click();
  await rows(win).first().getByRole("checkbox").check();
  await win.getByRole("button", { name: "Compare" }).click();
  await expect(win.getByRole("status").filter({ hasText: "identical" })).toBeVisible();
  await app.close();
});

test("restore asks for the normal write confirmation and writes only after confirming", async () => {
  const session = await launch();
  const { win, backups } = session;
  await selectChip(win, "24LC64");
  await writeMarker(session); // the chip now holds the marker; its backup is the blank chip
  await historyTab(win).click();
  const backup = rows(win).first();
  await backup.getByRole("button", { name: "Restore…" }).click();
  const dialog = win.getByRole("dialog", { name: "Write to the chip?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect((await readdir(backups)).filter((n) => n.endsWith(".bin"))).toHaveLength(1);

  // Restoring moved to the Chip tab; the second attempt starts from the history again.
  await historyTab(win).click();
  await rows(win).first().getByRole("button", { name: "Restore…" }).click();
  await win
    .getByRole("dialog", { name: "Write to the chip?" })
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
  // The chip is blank again and the marker was backed up before it was overwritten.
  expect((await readdir(backups)).filter((n) => n.endsWith(".bin"))).toHaveLength(2);
  await win.getByRole("button", { name: "Verify against file" }).click();
  await expect(win.getByText("The chip matches the file.")).toBeVisible();
  await session.app.close();
});

test("delete asks first and removes the files", async () => {
  const { app, win, backups } = await launch();
  await selectChip(win, "24LC64");
  await readChip(win);
  await historyTab(win).click();
  await rows(win).first().getByRole("button", { name: "Delete…" }).click();
  await win.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(rows(win)).toHaveCount(1);
  await rows(win).first().getByRole("button", { name: "Delete…" }).click();
  await win.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows(win)).toHaveCount(0);
  expect(await readdir(backups)).toEqual([]);
  await app.close();
});

test("a dump whose file is gone shows Missing and cannot be restored", async () => {
  const { app, win, backups } = await launch();
  await selectChip(win, "24LC64");
  await readChip(win);
  for (const name of await readdir(backups)) {
    if (name.endsWith(".bin")) await rm(join(backups, name));
  }
  await historyTab(win).click();
  await expect(rows(win).first().locator(".kind")).toHaveText("Missing");
  await expect(rows(win).first().getByRole("button", { name: "Restore…" })).toBeDisabled();
  await expect(rows(win).first().getByRole("button", { name: "Open in editor" })).toBeDisabled();
  await app.close();
});
