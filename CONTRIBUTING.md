# Contributing

Thank you for helping! This is an open-source project built with one test device, so **test reports
with real chips are the most valuable contribution**.

## Report a chip test

Tested a chip on your T48? Open an issue with the *Chip test report* template. Include the chip name
exactly as shown in the app, what worked (read / write / verify), the app version, your operating
system, and the programmer's firmware version (shown in the header). **Do not post serial numbers.**
Reports move a chip from *experimental* to *hardware-verified*.

## Development setup

- Node.js 24 (see `.nvmrc`).
- **Git 2.42 or newer.** This repository uses the SHA-256 object format, which older Git versions
  cannot clone.
- `npm ci`, then `node node_modules/electron/install.js` (npm 11 does not run Electron's install script).

```sh
npm test                 # unit + integration tests (Vitest)
npm run lint             # ESLint
npm run typecheck        # TypeScript
npm run format:check     # Prettier
npm run test:e2e         # end-to-end tests of the desktop app (Playwright, simulator)
npm run docs:screenshots # regenerate the screenshots in docs/img
```

On Linux the end-to-end tests need a display: run them with `xvfb-run -a npm run test:e2e`.

## Layout

```
packages/core   protocol, chip database, operations, safety checks, simulator (no Electron)
packages/cli    the `t48` command (a thin layer over core)
packages/app    the Electron app: main process, preload, renderer
data/           the derived chip database
tools/          converters and the USB trace tooling
docs/           documentation, hardware findings, design and plans
```

## Rules of the house

- **Tests first.** New behavior needs a test that failed before the change.
- **Nothing runs on a real device by default.** Hardware tests are opt-in
  (`T48_HARDWARE=1 npx vitest run packages/core/test/hardware`), never run in CI, back up the chip
  first and always restore it.
- **Never touch programmer firmware.** No code path may flash or modify it.
- **Be honest about support.** A chip or check is *hardware-verified* only after it was tested on
  hardware. A check that does not exist is reported as *skipped*, never as passed.
- **Keep it anonymous.** No names, e-mail addresses, local paths or device serial numbers in code,
  docs, logs, fixtures or screenshots. USB traces must be sanitized (`tools/trace/format.md`).
- Documentation, README and changelog are written in **English**. The app is bilingual
  (English and German); every UI string needs both.
- Commits: a short imperative subject, a body that explains *why*.

## Recording traffic for protocol work

`tools/trace/capture.sh` records the USB traffic of the reference tool, and
`tools/trace/convert.ts` turns it into a sanitized fixture. See `tools/trace/format.md`.

## License

By contributing you agree that your contribution is licensed under the GPL-3.0-or-later.
