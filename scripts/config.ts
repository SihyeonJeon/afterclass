/**
 * Script configuration. The contact URL is not hard-coded. It is read from the
 * CONTACT_URL environment variable or from the gitignored `scripts/config.local.json`
 * (`{ "contactUrl": "https://..." }`). It is optional: without it the User-Agent still names
 * the project, with no personal detail.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildUserAgent } from "../core/src/user-agent";

const here = dirname(fileURLToPath(import.meta.url));
export const SCRIPTS_DIR = here;
export const REPO_ROOT = join(here, "..");
export const CACHE_DIR = join(here, ".cache");
export const LOCAL_CONFIG_PATH = join(here, "config.local.json");

export interface ScriptConfig {
  contactUrl: string | undefined;
}

function cleanUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!/^https?:\/\/[^\s]+$/.test(v)) return undefined;
  return v;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, configPath: string = LOCAL_CONFIG_PATH): ScriptConfig {
  const fromEnv = cleanUrl(env.CONTACT_URL);
  if (fromEnv !== undefined) return { contactUrl: fromEnv };
  if (existsSync(configPath)) {
    try {
      const parsed = JSON.parse(readFileSync(configPath, "utf8")) as { contactUrl?: unknown };
      return { contactUrl: cleanUrl(parsed.contactUrl) };
    } catch {
      // unreadable local config: behave as if there were none
    }
  }
  return { contactUrl: undefined };
}

export { buildUserAgent };
