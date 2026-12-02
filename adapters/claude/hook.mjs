// Claude Code adapter: a PreToolUse command hook (see hooks/hooks.json).
// Reads Claude Code's JSON on stdin, maps the tool call to a neutral Call,
// and prints a deny/ask decision. Prints nothing to allow, so Claude Code's
// own permission rules decide as usual (a hook can't loosen a settings deny).

import { pathToFileURL } from "node:url";

import { check } from "../../src/check.mjs";

const SHELL = new Set(["Bash", "PowerShell"]);
const READ = new Set(["Read", "NotebookRead"]);
const WRITE = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** Claude Code tool call → neutral Call. */
export function toCall(tool, input) {
  const i = input && typeof input === "object" ? input : {};
  if (SHELL.has(tool)) return { kind: "shell", command: String(i.command ?? "") };
  const path = String(i.file_path ?? i.notebook_path ?? "");
  if (READ.has(tool)) return { kind: "read", path };
  if (WRITE.has(tool)) return { kind: "write", path };
  return { kind: "other" };
}

/** Hook payload → the JSON to print, or null to stay silent (allow). */
export function handle(payload) {
  const tool = String(payload?.tool_name ?? "");
  const v = check(toCall(tool, payload?.tool_input), {
    host: "claude",
    tool,
    cwd: payload?.cwd,
    session: payload?.session_id,
  });
  if (!v) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: v.decision,
      permissionDecisionReason: `clguard (${v.id}) ${v.decision === "deny" ? "blocked" : "check"}: ${v.reason}`,
    },
  };
}

async function main() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return; // not something we understand: stay out of the way
  }
  const out = handle(payload);
  if (out) process.stdout.write(JSON.stringify(out));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {}); // never break the session
}
