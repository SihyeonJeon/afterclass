/**
 * Shared helpers for the Kiro hook commands in this directory.
 * Every hook command appends one line to `.kiro/hooks/hook-runs.log`:
 *   <ISO time> <hook name> <trigger> <outcome>
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** `HOOK_RUNS_LOG` overrides the path (used by tests and by manual dry runs). */
export function logPath(): string {
  return process.env.HOOK_RUNS_LOG ?? resolve(REPO_ROOT, ".kiro", "hooks", "hook-runs.log");
}

/** Remove terminal colour codes, which Vitest writes even into a pipe in some environments. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

/** Collapse whitespace so each record stays on one line. */
function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Rewrite any absolute path under the repository root as a repository-relative path. */
export function toRepoRelative(text: string, root = REPO_ROOT): string {
  const prefix = root.replace(/[\\/]+$/, "");
  if (prefix === "") return text;
  const esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${esc}[\\\\/]?`, "g"), "");
}

export function formatRunLine(name: string, trigger: string, outcome: string, now = new Date()): string {
  return `${now.toISOString()} ${oneLine(name)} ${oneLine(trigger)} ${toRepoRelative(oneLine(outcome))}\n`;
}

export function appendRun(name: string, trigger: string, outcome: string): void {
  const file = logPath();
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, formatRunLine(name, trigger, outcome));
}

/** Read all of stdin as text. Returns "" when stdin is a TTY or empty. */
export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** Parse the hook event JSON; returns {} for empty or invalid input. */
export function parseEvent(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** True when this module is the process entry point (not imported by a test). */
export function isMain(metaUrl: string): boolean {
  return process.argv[1] !== undefined && fileURLToPath(metaUrl) === resolve(process.argv[1]);
}
