// Where clguard keeps its files, and loading/editing the rules files.
//
//   personal: ~/.config/clguard/rules.json   ($CLGUARD_HOME or $XDG_CONFIG_HOME/clguard)
//   project:  <nearest folder up from cwd>/.clguard.json
//
// The old Claude-only locations (~/.claude/safety-guard.json and
// <project>/.claude/safety-guard.json) are still read when the new ones don't exist.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { compileConfig, mergeConfigs } from "./rules.mjs";

export const PROJECT_FILE = ".clguard.json";

export function configDir() {
  if (process.env.CLGUARD_HOME) return resolve(process.env.CLGUARD_HOME);
  if (process.env.XDG_CONFIG_HOME) return join(process.env.XDG_CONFIG_HOME, "clguard");
  return join(homedir(), ".config", "clguard");
}

/** The personal rules file: the new one, or the legacy one if only that exists. */
export function userRulesPath() {
  const path = join(configDir(), "rules.json");
  const legacy = join(homedir(), ".claude", "safety-guard.json");
  return !existsSync(path) && !process.env.CLGUARD_HOME && existsSync(legacy) ? legacy : path;
}

/** The project rules file: nearest .clguard.json (or legacy file) from cwd upwards. */
export function findProjectRules(cwd) {
  let dir = resolve(cwd || ".");
  for (;;) {
    for (const rel of [PROJECT_FILE, join(".claude", "safety-guard.json")]) {
      const p = join(dir, rel);
      if (existsSync(p)) return p;
    }
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

/** Where project edits go: the existing rules file, else <cwd>/.clguard.json. */
export function projectRulesPath(cwd) {
  return findProjectRules(cwd) ?? join(resolve(cwd || "."), PROJECT_FILE);
}

/** @returns {{ raw?: unknown, state: string }} */
export function readJson(path) {
  if (!path || !existsSync(path)) return { state: "not found" };
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    return { state: `unreadable (${e.message})` };
  }
  try {
    return { raw: JSON.parse(text.replace(/^﻿/, "")), state: "loaded" };
  } catch (e) {
    return { state: `invalid JSON, ignored (${e.message})` };
  }
}

/** Writes a file atomically (temp file + rename), creating folders as needed. */
export function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/** Loads and merges personal + project rules. Never throws. */
export function loadConfig(cwd) {
  const paths = { user: userRulesPath(), project: findProjectRules(cwd) ?? join(resolve(cwd || "."), PROJECT_FILE) };
  const u = readJson(paths.user);
  const p = readJson(paths.project);
  return {
    ...mergeConfigs(compileConfig(u.raw, "user"), compileConfig(p.raw, "project")),
    paths,
    states: { user: u.state, project: p.state },
  };
}
