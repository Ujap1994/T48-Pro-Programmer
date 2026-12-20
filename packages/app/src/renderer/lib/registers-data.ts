import { validateRegisterMap, type RegisterMap } from "@t48/core/tools";
import ds1307 from "../../../../../data/registers/ds1307.json";
import ds3231 from "../../../../../data/registers/ds3231.json";

/** The bundled register descriptions, validated once at start-up. */
export const REGISTER_MAPS: RegisterMap[] = [ds1307, ds3231].map((raw) => validateRegisterMap(raw));
