import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

/** Tests run from the repository root (see playwright.config.ts). */
export const APP_DIR = resolve(process.cwd(), "packages", "app");

/** GitHub's Linux runners cannot set up Chromium's SUID sandbox; the renderer sandbox itself stays on. */
export const CI_ARGS = process.platform === "linux" && process.env.CI ? ["--no-sandbox"] : [];

export interface Session {
  app: ElectronApplication;
  win: Page;
  userData: string;
  backups: string;
  exited: Promise<void>;
}

export interface LaunchOptions {
  userData?: string;
  language?: "en" | "de" | "auto";
  env?: Record<string, string>;
  settings?: Record<string, unknown>;
}

/** Starts the built app against the simulator, with its own settings and backup folders. */
export async function launch(options: LaunchOptions = {}): Promise<Session> {
  const root = await mkdtemp(join(tmpdir(), "t48-e2e-"));
  const userData = options.userData ?? join(root, "user-data");
  const backups = join(root, "backups");
  await mkdir(userData, { recursive: true });
  if (!options.userData) {
    // A fresh profile gets its settings; a reused profile keeps what the app stored.
    await writeFile(
      join(userData, "settings.json"),
      JSON.stringify({
        language: options.language ?? "en",
        updateCheck: false,
        ...options.settings,
      }),
    );
  }
  const app = await electron.launch({
    args: [APP_DIR, ...CI_ARGS],
    env: {
      ...process.env,
      T48_SIMULATOR: "1",
      T48_USER_DATA: userData,
      T48_BACKUP_DIR: backups,
      ...options.env,
    },
  });
  const exited = new Promise<void>((resolve) => app.process().once("exit", () => resolve()));
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1240, height: 800 });
  await win.waitForSelector(".chip-row");
  return { app, win, userData, backups, exited };
}

export async function selectChip(
  win: Page,
  name: string,
  manufacturer = "MICROCHIP memory",
): Promise<void> {
  await win.fill(".search", name);
  await win
    .locator(".chip-row", { hasText: manufacturer })
    .filter({ has: win.locator(".chip-name", { hasText: new RegExp(`^${name}$`) }) })
    .first()
    .click();
}

/** Makes the native "open file" dialog return `file` without showing anything. */
export async function stubOpenDialog(app: ElectronApplication, file: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [path],
    })) as typeof dialog.showOpenDialog;
  }, file);
}

/** Makes the native "save file" dialog return `file` without showing anything. */
export async function stubSaveDialog(app: ElectronApplication, file: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path,
    })) as typeof dialog.showSaveDialog;
  }, file);
}

/** Tiny local stand-in for the GitHub releases API. */
export async function fakeReleaseServer(
  release: Record<string, unknown> | null,
): Promise<{ server: Server; base: string }> {
  const server = createServer((request, response) => {
    if (release && request.url?.endsWith("/releases/latest")) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(release));
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { server, base: `http://127.0.0.1:${port}/repos/test/test` };
}

/** Starts a second copy of the packaged-style app with the same user data and resolves with its exit code. */
export function startSecondInstance(
  execPath: string,
  env: Record<string, string>,
): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(execPath, [APP_DIR, ...CI_ARGS], {
      env: { ...process.env, ...env },
      stdio: "ignore",
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 20_000);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}
