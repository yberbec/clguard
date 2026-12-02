#!/usr/bin/env node
// clguard CLI: the same subcommands as /guard in each host, plus
//   clguard statusline     one line for a status bar (reads the host's JSON on stdin)
//   clguard setup <host>   how to connect clguard to claude or pi

import { runCommand, statusLine } from "../src/commands.mjs";

const argv = process.argv.slice(2);

async function readStdin() {
  if (process.stdin.isTTY) return "";
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

const SETUP = {
  claude: `Claude Code:
  /plugin marketplace add yberbec/clguard
  /plugin install clguard@clguard
Then start a new session. /clguard:guard runs these commands inside Claude Code.

Optional status line, in ~/.claude/settings.json:
  "statusLine": { "type": "command", "command": "clguard statusline" }
(or "node <path-to-clguard>/bin/clguard.mjs statusline" if clguard isn't on your PATH)`,
  pi: `Pi:
  pi install git:github.com/yberbec/clguard
Then /reload (or restart pi). /guard runs these commands inside pi.`,
};

async function main() {
  const sub = argv[0];
  if (sub === "statusline") {
    let session;
    try {
      session = JSON.parse((await readStdin()) || "{}").session_id;
    } catch {
      // no JSON: show the plain "on" line
    }
    process.stdout.write(`${statusLine(session)}\n`);
    return;
  }
  if (sub === "setup") {
    process.stdout.write(`${SETUP[argv[1]] ?? Object.values(SETUP).join("\n\n")}\n`);
    return;
  }
  process.stdout.write(`${runCommand(argv.join(" "), { cwd: process.cwd() })}\n`);
}

main().catch((e) => {
  process.stderr.write(`clguard: ${e?.message ?? e}\n`);
  process.exit(1);
});
