import { expect, test } from "@playwright/test";
import { launch, selectChip } from "./helpers";

// A flash with a chip ID (0xBFC4) whose read sequence was verified against the reference tool: read-only.
const CHIP = "SST37VF512";
const MANUFACTURER = "SST";

test("a trace-verified chip can be read and verified, but not written", async () => {
  const { app, win } = await launch();
  await selectChip(win, CHIP, MANUFACTURER);
  await expect(win.locator(".detail .badge")).toHaveText("Trace-verified");
  await expect(win.locator(".detail .muted").first()).toContainText("Writing is not available");

  const read = win.getByRole("button", { name: "Read chip" });
  const write = win.getByRole("button", { name: "Write file to chip" });
  await expect(read).toBeEnabled();
  await read.click();
  await expect(win.getByText(/Read 64 KiB from SST37VF512/)).toBeVisible();

  // The data is loaded: verifying is possible, writing is not (and says why).
  await expect(win.getByRole("button", { name: "Verify against file" })).toBeEnabled();
  await expect(write).toBeDisabled();
  await expect(write).toHaveAttribute("title", /can be read but not written/);
  await app.close();
});

test("another chip in the socket is refused with both IDs; reading anyway is a deliberate second step", async () => {
  const { app, win } = await launch({ env: { T48_SIM_CHIP_ID: "1234" } });
  await selectChip(win, CHIP, MANUFACTURER);
  await win.getByRole("button", { name: "Read chip" }).click();

  const message = win.locator(".message.error");
  await expect(message).toContainText("The chip in the socket is not the selected one");
  await message.locator("summary").click();
  await expect(message).toContainText("0xBFC4");
  await expect(message).toContainText("0x1234");
  await expect(win.locator(".hex-row")).toHaveCount(0); // nothing was read

  await message.getByRole("button", { name: "Read anyway (ignore the chip ID)" }).click();
  await expect(win.getByText(/Read 64 KiB from SST37VF512/)).toBeVisible();
  await app.close();
});

test("the chip-ID message and the read-only hint are available in German", async () => {
  const { app, win } = await launch({
    language: "de",
    env: { T48_SIM_CHIP_ID: "1234" },
  });
  await selectChip(win, CHIP, MANUFACTURER);
  await win.getByRole("button", { name: "Chip lesen" }).click();
  await expect(win.locator(".message.error")).toContainText(
    "Im Sockel steckt nicht der gewählte Chip",
  );
  await expect(
    win.getByRole("button", { name: "Trotzdem lesen (Chip-ID ignorieren)" }),
  ).toBeVisible();
  await app.close();
});
