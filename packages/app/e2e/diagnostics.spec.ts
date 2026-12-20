import { expect, test, type Page } from "@playwright/test";
import { launch, selectChip } from "./helpers";

const tab = (win: Page) => win.getByRole("tab", { name: "Diagnostics" });
const startLive = (win: Page) => win.getByRole("button", { name: "Start live view" });
const pin = (win: Page, n: number) => win.locator(`.zif .pin[data-pin="${n}"]`);

test("the live view shows the USB voltage with a verdict", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await startLive(win).click();
  const usb = win.locator('.rail[data-rail="usb"]');
  await expect(usb.locator(".value")).toHaveText("4.94 V");
  await expect(usb.locator(".verdict")).toHaveText("Good");
  // The other rails are shown as measured, with the note that they are internal supplies.
  await expect(win.locator('.rail[data-rail="vpp"] .value')).toHaveText("11.21 V");
  await expect(win.getByText(/internal supply rails/)).toBeVisible();
  await app.close();
});

test("a weak USB port is called low, a very weak one too low", async () => {
  const low = await launch({ env: { T48_SIM_USB_VOLTS: "4.6" } });
  await tab(low.win).click();
  await startLive(low.win).click();
  await expect(low.win.locator('.rail[data-rail="usb"] .verdict')).toHaveText("Low");
  await low.app.close();
  const bad = await launch({ env: { T48_SIM_USB_VOLTS: "4.3" } });
  await tab(bad.win).click();
  await startLive(bad.win).click();
  await expect(bad.win.locator('.rail[data-rail="usb"] .verdict')).toHaveText("Too low");
  await bad.app.close();
});

test("Live is off until started, and ends when the tab is left, so a chip job works afterwards", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await expect(startLive(win)).toBeVisible();
  await expect(win.locator(".rail .value").first()).toHaveText("—");
  await startLive(win).click();
  await expect(win.getByRole("button", { name: "Stop live view" })).toBeVisible();
  await win.getByRole("tab", { name: "Chip" }).click();
  await selectChip(win, "24LC64");
  await win.getByRole("button", { name: "Read chip" }).click();
  await expect(win.getByText(/Read 8 KiB from 24LC64/)).toBeVisible();
  await tab(win).click();
  await expect(startLive(win)).toBeVisible();
  await app.close();
});

test("the pins follow the chosen pull resistors", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await startLive(win).click();
  await expect(pin(win, 5)).toHaveAttribute("data-level", "low");
  await win.getByRole("radio", { name: "Pull-up" }).check();
  await expect(pin(win, 5)).toHaveAttribute("data-level", "high");
  await win.getByRole("radio", { name: "As is" }).check();
  await expect(pin(win, 5)).toHaveAttribute("data-level", "low");
  await app.close();
});

test("a pin scan names a stuck pin, and says it is not a contact test", async () => {
  const { app, win } = await launch({ env: { T48_SIM_STUCK_LOW: "5" } });
  await tab(win).click();
  await win.getByRole("button", { name: "Scan pins" }).click();
  await expect(pin(win, 5)).toHaveAttribute("data-class", "held-low");
  await expect(pin(win, 6)).toHaveAttribute("data-class", "follows");
  await expect(win.locator(".scan-result")).toContainText("Pin 5");
  await expect(win.locator(".scan-result")).toContainText("held low");
  await expect(win.getByText(/not a contact test/)).toBeVisible();
  await app.close();
});

test("a clean scan finds nothing, and no text claims a contact or orientation verdict", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await win.getByRole("button", { name: "Scan pins" }).click();
  await expect(win.locator(".scan-result")).toContainText("No stuck pins");
  const text = await win.locator("main").innerText();
  expect(text).not.toMatch(
    /contact(s)? (is |are )?ok|orientation (is )?ok|inserted correctly|correctly inserted/i,
  );
  await app.close();
});

test("the self-test cannot run before the socket is confirmed empty", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await win.getByRole("button", { name: "Self-test…" }).click();
  const dialog = win.getByRole("dialog", { name: "Self-test" });
  await expect(dialog).toContainText("Remove any chip");
  await expect(dialog).toContainText("Experimental");
  const run = dialog.getByRole("button", { name: "Run self-test" });
  await expect(run).toBeDisabled();
  await dialog.getByLabel("The socket is empty").check();
  await expect(run).toBeEnabled();
  await dialog.getByLabel("The socket is empty").uncheck();
  await expect(run).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await app.close();
});

test("a healthy programmer passes the self-test", async () => {
  const { app, win } = await launch();
  await tab(win).click();
  await win.getByRole("button", { name: "Self-test…" }).click();
  const dialog = win.getByRole("dialog", { name: "Self-test" });
  await dialog.getByLabel("The socket is empty").check();
  await dialog.getByRole("button", { name: "Run self-test" }).click();
  await expect(dialog.getByText("Self-test passed")).toBeVisible();
  await expect(dialog).toContainText("192 checks");
  await app.close();
});

test("a broken over-current protection is reported as a problem", async () => {
  const { app, win } = await launch({ env: { T48_SIM_PROTECTION_BROKEN: "vpp" } });
  await tab(win).click();
  await win.getByRole("button", { name: "Self-test…" }).click();
  const dialog = win.getByRole("dialog", { name: "Self-test" });
  await dialog.getByLabel("The socket is empty").check();
  await dialog.getByRole("button", { name: "Run self-test" }).click();
  await expect(dialog.getByText("Self-test found problems")).toBeVisible();
  await expect(dialog).toContainText("VPP over-current protection FAILED");
  await app.close();
});

test("over-current during the self-test stops it and says what was checked before", async () => {
  const { app, win } = await launch({ env: { T48_SIM_STUCK_LOW: "20" } });
  await tab(win).click();
  await win.getByRole("button", { name: "Self-test…" }).click();
  const dialog = win.getByRole("dialog", { name: "Self-test" });
  await dialog.getByLabel("The socket is empty").check();
  await dialog.getByRole("button", { name: "Run self-test" }).click();
  await expect(dialog.getByText("The self-test was stopped")).toBeVisible();
  await expect(dialog).toContainText("over-current");
  await expect(dialog).toContainText("Pin 20");
  await app.close();
});

test("the self-test result is shown in German in the German interface", async () => {
  const { app, win } = await launch({ language: "de", env: { T48_SIM_PROTECTION_BROKEN: "vpp" } });
  await win.getByRole("tab", { name: "Diagnose" }).click();
  await win.getByRole("button", { name: "Selbsttest…" }).click();
  const dialog = win.getByRole("dialog", { name: "Selbsttest" });
  await dialog.getByLabel("Der Sockel ist leer").check();
  await dialog.getByRole("button", { name: "Selbsttest starten" }).click();
  await expect(dialog.getByText("Der Selbsttest hat Probleme gefunden")).toBeVisible();
  await expect(dialog).toContainText("VPP-Überstromschutz");
  await expect(dialog).toContainText("Der Überstromschutz hat nicht reagiert");
  await app.close();
});
