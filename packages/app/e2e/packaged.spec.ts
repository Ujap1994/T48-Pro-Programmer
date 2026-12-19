/**
 * Smoke test of a PACKAGED app (the artifact users download): it must start,
 * find its chip list, and run a job against the simulator.
 *
 *   T48_PACKAGED_APP=/path/to/executable npx playwright test packaged
 */
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { CI_ARGS } from "./helpers";

const executable = process.env.T48_PACKAGED_APP;
test.skip(!executable, "set T48_PACKAGED_APP to the packaged executable");

test("the packaged app starts, lists chips and reads the simulated chip", async () => {
  const root = await mkdtemp(join(tmpdir(), "t48-packaged-"));
  await mkdir(join(root, "user-data"), { recursive: true });
  await writeFile(
    join(root, "user-data", "settings.json"),
    JSON.stringify({ language: "en", updateCheck: false }),
  );
  const app = await electron.launch({
    executablePath: executable,
    args: CI_ARGS,
    env: {
      ...process.env,
      T48_SIMULATOR: "1",
      T48_USER_DATA: join(root, "user-data"),
      T48_BACKUP_DIR: join(root, "backups"),
    },
  });
  const win = await app.firstWindow();
  await win.waitForSelector(".chip-row", { timeout: 30_000 });
  await expect(win.locator(".dot.ok")).toBeVisible();
  await win.fill(".search", "24LC64");
  await win.locator(".chip-row", { hasText: "MICROCHIP memory" }).first().click();
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await app.close();
});
