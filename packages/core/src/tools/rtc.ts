import { bcdDecode, bcdEncode } from "./numbers";

const bcd = (n: number): number => Number(bcdEncode(BigInt(n)));
const unbcd = (n: number): number => Number(bcdDecode(BigInt(n)));

/**
 * The seven time registers of a DS1307 (address 0x00..0x06) for `date`:
 * seconds (clock-halt bit 0 = running), minutes, hours, weekday (Monday = 1 ... Sunday = 7),
 * date, month, year (two digits).
 */
export function encodeDs1307Time(date: Date, o: { hours12?: boolean } = {}): Uint8Array {
  const hour = date.getHours();
  let hours: number;
  if (o.hours12) {
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    hours = 0x40 | (hour >= 12 ? 0x20 : 0) | bcd(h12);
  } else {
    hours = bcd(hour);
  }
  const day = date.getDay();
  return Uint8Array.from([
    bcd(date.getSeconds()),
    bcd(date.getMinutes()),
    hours,
    day === 0 ? 7 : day,
    bcd(date.getDate()),
    bcd(date.getMonth() + 1),
    bcd(date.getFullYear() % 100),
  ]);
}

export interface Ds1307Time {
  second: number;
  minute: number;
  hour: number;
  weekday: number;
  day: number;
  month: number;
  year: number;
}

export function decodeDs1307Time(bytes: Uint8Array): Ds1307Time {
  const reg = (i: number): number => bytes[i] ?? 0;
  const hours12 = (reg(2) & 0x40) !== 0;
  const hour = hours12
    ? (unbcd(reg(2) & 0x1f) % 12) + ((reg(2) & 0x20) !== 0 ? 12 : 0)
    : unbcd(reg(2) & 0x3f);
  return {
    second: unbcd(reg(0) & 0x7f),
    minute: unbcd(reg(1) & 0x7f),
    hour,
    weekday: reg(3) & 0x07,
    day: unbcd(reg(4) & 0x3f),
    month: unbcd(reg(5) & 0x1f),
    year: 2000 + unbcd(reg(6)),
  };
}
