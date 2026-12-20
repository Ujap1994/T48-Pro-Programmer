import { expect, test } from "@playwright/test";
import { launch, selectChip } from "./helpers";

test("a starred chip is listed under Favourites and is still there after a restart", async () => {
  const first = await launch();
  await selectChip(first.win, "24LC64");
  await first.win.getByRole("button", { name: "Favourite", exact: true }).click();
  await expect(first.win.getByRole("button", { name: "Favourite", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await first.win.getByRole("radio", { name: "Favourites" }).click();
  await expect(first.win.locator(".chip-row")).toHaveCount(1);
  await expect(first.win.locator(".chip-row .chip-name")).toHaveText("24LC64");
  await first.app.close();

  const second = await launch({ userData: first.userData });
  await second.win.getByRole("radio", { name: "Favourites" }).click();
  await expect(second.win.locator(".chip-row .chip-name")).toHaveText("24LC64");
  // The star in the list takes it away again.
  await second.win.getByRole("button", { name: "Remove 24LC64 from favourites" }).click();
  await expect(second.win.getByText("No favourites yet.")).toBeVisible();
  await second.app.close();
});

test("the search narrows the favourites too", async () => {
  const { app, win } = await launch();
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Favourite", exact: true }).click();
  await win.getByRole("radio", { name: "Favourites" }).click();
  await win.fill(".search", "zzz-nothing");
  await expect(win.getByText("No chip matches your search.")).toBeVisible();
  await win.fill(".search", "24lc");
  await expect(win.locator(".chip-row .chip-name")).toHaveText("24LC64");
  await app.close();
});

test("a chip a job was started for appears under Recent", async () => {
  const { app, win } = await launch();
  await win.getByRole("radio", { name: "Recent" }).click();
  await expect(win.getByText("No recent chips yet.")).toBeVisible();
  await win.getByRole("radio", { name: "All" }).click();
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await win.getByRole("radio", { name: "Recent" }).click();
  await expect(win.locator(".chip-row .chip-name")).toHaveText("24LC64");
  await app.close();
});

test("when only the USB interface is taken, the header says so", async () => {
  const { app, win } = await launch({ env: { T48_SIM_BUSY: "1" } });
  await expect(win.locator(".device-text")).toContainText("in use by another program");
  await expect(win.locator(".device-text")).not.toContainText("No T48 found");
  await app.close();
});

test("the settings say how many reads the history keeps", async () => {
  const { app, win } = await launch();
  await win.getByRole("button", { name: "Settings" }).click();
  const field = win.getByLabel("Reads to keep");
  await expect(field).toHaveValue("50");
  await field.fill("7");
  await win.getByRole("button", { name: "Close" }).click();
  await win.getByRole("button", { name: "Settings" }).click();
  await expect(win.getByLabel("Reads to keep")).toHaveValue("7");
  await app.close();
});
