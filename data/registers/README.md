# Register descriptions

Each JSON file describes the registers of one device so the app can show them bit by bit
(Registers tab). The format is `t48-registers/1`, validated by `packages/core/src/tools/registers.ts`.

- `verified: false` means the description was entered from a datasheet by hand and has **not** been
  checked against a device. Please verify against the datasheet before relying on it, and send a pull
  request that sets `verified` to `true` together with the datasheet revision in `source`.
- Bits must not overlap; gaps are shown as *reserved*.
- To add a device: copy `ds1307.json`, change the content, and run `npm test`.
