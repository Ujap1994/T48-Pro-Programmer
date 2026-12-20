import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  fakeReleaseServer,
  launch,
  selectChip,
  startSecondInstance,
  stubOpenDialog,
} from "./helpers";

const marker = Uint8Array.from({ length: 8192 }, (_, i) => (i * 31 + 7) & 0xff);

test("starts with one window, the simulated T48 and a chip list", async () => {
  const { app, win } = await launch();
  expect(app.windows()).toHaveLength(1);
  await expect(win).toHaveTitle("T48 Pro Programmer");
  await expect(win.locator(".dot.ok")).toBeVisible();
  await expect(win.getByText("Simulator")).toBeVisible();
  expect(await win.locator(".chip-row").count()).toBeGreaterThan(10);
  await app.close();
});

test("a second launch does not open a second instance", async () => {
  const { app, userData, backups } = await launch();
  const execPath = await app.evaluate(() => process.execPath);
  const code = await startSecondInstance(execPath, {
    T48_SIMULATOR: "1",
    T48_USER_DATA: userData,
    T48_BACKUP_DIR: backups,
  });
  expect(code).not.toBeNull(); // it quit by itself instead of staying open
  expect(app.windows()).toHaveLength(1);
  await app.close();
});

test("selecting a chip shows how to insert it, with pin 1 marked", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await expect(win.locator(".detail h2")).toHaveText("24LC64");
  await expect(win.locator('svg.insertion [data-pin1="true"]')).toBeVisible();
  expect(await win.locator("svg.insertion [data-pin]").count()).toBe(8);
  await expect(win.locator(".detail .badge")).toHaveText("Hardware-verified");
  await app.close();
});

test("reads the chip and shows its contents as hex", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await expect(win.locator(".hex-row").first().locator(".hex-offset")).toHaveText("00000000");
  await expect(win.locator(".hex-row").first().locator(".hex-bytes span").first()).toHaveText("ff");
  await app.close();
});

test("writes a file after confirmation: backup first, verified, and honest about unchecked items", async () => {
  const { app, win, backups } = await launch();
  const dir = await mkdtemp(join(tmpdir(), "t48-e2e-file-"));
  const file = join(dir, "marker.bin");
  await writeFile(file, marker);
  await stubOpenDialog(app, file);
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Open file…" }).click();
  await expect(win.getByText(/marker\.bin · 8 KiB/)).toBeVisible();
  await win.getByRole("button", { name: "Write file to chip" }).click();
  await expect(win.getByRole("dialog", { name: "Write to the chip?" })).toBeVisible();
  await expect(win.getByText(/Not checked: contact and orientation/)).toBeVisible();
  await win.getByRole("button", { name: "Write", exact: true }).click();
  await expect(win.getByText(/Written and verified/)).toBeVisible();
  const skipped = win.locator(".check.skipped");
  expect(await skipped.count()).toBeGreaterThanOrEqual(2);
  const saved = (await readdir(backups)).filter((name) => name.endsWith(".bin"));
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatch(/^24LC64_\d{8}-\d{6}\.bin$/);
  expect((await readFile(join(backups, saved[0]!))).length).toBe(8192);
  await win.getByRole("button", { name: "Verify against file" }).click();
  await expect(win.getByText("The chip matches the file.")).toBeVisible();
  await app.close();
});

test("a file of the wrong size cannot be written and says why", async () => {
  const { app, win } = await launch();
  const dir = await mkdtemp(join(tmpdir(), "t48-e2e-file-"));
  const file = join(dir, "short.bin");
  await writeFile(file, new Uint8Array(100));
  await stubOpenDialog(app, file);
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Open file…" }).click();
  await expect(
    win.getByText(/The file has 100 bytes, but this chip holds 8192 bytes/),
  ).toBeVisible();
  await expect(win.getByRole("button", { name: "Write file to chip" })).toBeDisabled();
  await app.close();
});

test("switches the language at runtime without a restart", async () => {
  const { app, win } = await launch();
  await expect(win.getByRole("heading", { name: "Actions" })).toBeVisible();
  await win.getByRole("button", { name: "Settings" }).click();
  await win.getByLabel("Language").selectOption("de");
  await expect(win.getByRole("dialog", { name: "Einstellungen" })).toBeVisible();
  await win.getByRole("button", { name: "Schließen" }).click();
  await expect(win.getByRole("heading", { name: "Aktionen" })).toBeVisible();
  await expect(win.getByRole("button", { name: "Chip lesen" })).toBeVisible();
  await app.close();
});

test("closing the window during a job asks first; confirming cancels the job and quits", async () => {
  const { app, win, exited } = await launch({ env: { T48_SIM_LATENCY_MS: "3" } });
  await app.evaluate(({ dialog }) => {
    const state = globalThis as unknown as { asks: number; answer: number };
    state.asks = 0;
    state.answer = 1; // "keep running"
    dialog.showMessageBox = (async () => {
      state.asks++;
      return { response: state.answer, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  });
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByRole("progressbar")).toBeVisible();

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { asks: number }).asks))
    .toBe(1);
  await expect(win.getByRole("progressbar")).toBeVisible(); // still running, window still open

  await app.evaluate(({ BrowserWindow }) => {
    (globalThis as unknown as { answer: number }).answer = 0; // "cancel job and quit"
    BrowserWindow.getAllWindows()[0]!.close();
  });
  await exited;
});

test.describe("update notification", () => {
  const release = {
    tag_name: "v9.9.9",
    body: "Big changes\n- one\n- two",
    html_url: "https://github.com/Ujap1994/T48-Pro-Programmer/releases/tag/v9.9.9",
    prerelease: false,
    draft: false,
  };

  test("offers Cancel, Download and Skip; Download opens the release page, nothing is installed", async () => {
    const { server, base } = await fakeReleaseServer(release);
    const { app, win } = await launch({
      settings: { updateCheck: true },
      env: { T48_UPDATE_API: base },
    });
    await app.evaluate(({ shell }) => {
      const state = globalThis as unknown as { opened: string[] };
      state.opened = [];
      shell.openExternal = (async (url: string) =>
        void state.opened.push(url)) as typeof shell.openExternal;
    });
    const dialog = win.getByRole("dialog", { name: "A new version is available" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Big changes")).toBeVisible();
    await expect(dialog.getByRole("button")).toHaveText([
      "Cancel",
      "Skip this version",
      "Download",
    ]);
    await dialog.getByRole("button", { name: "Download" }).click();
    await expect(dialog).toBeHidden();
    expect(
      await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened),
    ).toEqual([release.html_url]);
    await app.close();
    server.close();
  });

  test("Skip this version is remembered; Cancel is not", async () => {
    const { server, base } = await fakeReleaseServer(release);
    const first = await launch({ settings: { updateCheck: true }, env: { T48_UPDATE_API: base } });
    const dialog = first.win.getByRole("dialog", { name: "A new version is available" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await first.app.close();

    const reset = async (userData: string): Promise<Record<string, unknown>> => {
      const file = join(userData, "settings.json");
      const settings = JSON.parse(await readFile(file, "utf8"));
      await writeFile(file, JSON.stringify({ ...settings, lastUpdateCheck: null }));
      return settings;
    };
    expect((await reset(first.userData)).skippedVersions).toEqual([]);

    const second = await launch({
      userData: first.userData,
      settings: {},
      env: { T48_UPDATE_API: base },
    });
    await expect(
      second.win.getByRole("dialog", { name: "A new version is available" }),
    ).toBeVisible(); // Cancel did not skip it
    await second.win.getByRole("button", { name: "Skip this version" }).click();
    await second.app.close();
    expect((await reset(first.userData)).skippedVersions).toEqual(["9.9.9"]);

    const third = await launch({
      userData: first.userData,
      settings: {},
      env: { T48_UPDATE_API: base },
    });
    await third.win.waitForTimeout(2500);
    await expect(third.win.getByRole("dialog")).toHaveCount(0);
    await third.app.close();
    server.close();
  });

  test("stays silent when the check is switched off or GitHub is unreachable", async () => {
    const off = await launch({
      settings: { updateCheck: false },
      env: { T48_UPDATE_API: "http://127.0.0.1:9/none" },
    });
    await off.win.waitForTimeout(1500);
    await expect(off.win.getByRole("dialog")).toHaveCount(0);
    await off.app.close();
    const down = await launch({
      settings: { updateCheck: true },
      env: { T48_UPDATE_API: "http://127.0.0.1:9/none" },
    });
    await down.win.waitForTimeout(2500);
    await expect(down.win.getByRole("dialog")).toHaveCount(0);
    await down.app.close();
  });
});
