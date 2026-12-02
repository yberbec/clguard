// The log of blocked and questioned actions: one JSON object per line in
// <configDir>/log.jsonl, shared by every host and session.

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { configDir, writeAtomic } from "./config.mjs";

export const LOG_KEEP = 500;
const TRIM_AT = 512 * 1024;

/**
 * @typedef {{ at: number, host: string, session?: string, cwd?: string,
 *   decision: 'deny' | 'ask', rule: string, tool: string, target: string, reason: string }} GuardEvent
 */

export function logPath() {
  return join(configDir(), "log.jsonl");
}

/** @returns {GuardEvent[]} oldest first */
export function readLog() {
  const path = logPath();
  if (!existsSync(path)) return [];
  const out = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // a torn line from a crash: skip it
    }
  }
  return out;
}

/** @param {GuardEvent} ev */
export function appendLog(ev) {
  const path = logPath();
  mkdirSync(configDir(), { recursive: true });
  appendFileSync(path, `${JSON.stringify(ev)}\n`);
  if (statSync(path).size > TRIM_AT) {
    writeAtomic(path, readLog().slice(-LOG_KEEP).map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
}

export function clearLog() {
  writeAtomic(logPath(), "");
}
