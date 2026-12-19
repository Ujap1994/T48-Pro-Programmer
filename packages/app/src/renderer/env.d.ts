/// <reference types="vite/client" />
import type { T48Api } from "../shared/api";

declare global {
  interface Window {
    t48: T48Api;
  }
}
