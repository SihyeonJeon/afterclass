/**
 * Allow-list for the fetch proxy. It is the shared capture URL validator in core and nothing
 * else: `https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...`. There is no
 * separate URL logic here (Req 12.7).
 */

import { validate, type ValidateResult } from "../../core/src/wayback-url";

export function checkAllowed(url: string): ValidateResult {
  return validate(url);
}

export function isAllowed(url: string): boolean {
  return checkAllowed(url).ok;
}
