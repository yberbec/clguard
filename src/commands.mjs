// The guard subcommands, shared by the CLI and every host's /guard command.
// Each takes the argument string as typed and returns plain text.

import { loadConfig, projectRulesPath, readJson, userRulesPath, writeAtomic } from "./config.mjs";
import { clearLog, logPath, readLog } from "./log.mjs";
import { BUILTIN_IDS, BUILTIN_RULES, FILE_RULES, decide } from "./rules.mjs";

export const HELP = `clguard: blocks or asks before risky agent actions.

  status                         rules in force, files loaded, counts
  rules                          every rule and its id
  log [n]                        last n blocked/questioned actions (all hosts)
  test <command>                 dry run: what would clguard do with this command?
  test --read|--write <path>     dry run for reading or editing a file
  deny <regex> [-- reason]       add a block rule
  ask <regex> [-- reason]        add an ask rule
  allow <regex>                  let matching commands skip every check
  disable <rule-id>              turn a built-in rule off
  enable <rule-id>               turn it back on
  clear-log                      empty the log
  help                           this text

deny/ask/allow/disable/enable edit this project's .clguard.json;
add --global to edit your personal rules (${userRulesPath()}).`;

const short = (s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const tag = (d) => (d === "deny" ? "BLOCK" : "ASK  ");

function stamp(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Blocked/asked counts for one session (from the shared log). */
export function sessionCounts(session) {
  const log = session ? readLog().filter((e) => e.session === session) : [];
  const blocked = log.filter((e) => e.decision === "deny").length;
  return { blocked, asked: log.length - blocked };
}

/** One short line for a status bar. */
export function statusLine(session) {
  const { blocked, asked } = sessionCounts(session);
  const parts = [blocked ? `${blocked} blocked` : "", asked ? `${asked} asked` : ""].filter(Boolean);
  return parts.length ? `🛡 guard · ${parts.join(" · ")}` : "🛡 guard on";
}

function statusText(cwd, session) {
  const c = loadConfig(cwd);
  const builtIn = BUILTIN_RULES.length + FILE_RULES.length;
  const lines = ["🛡 clguard is on."];
  if (session) {
    const { blocked, asked } = sessionCounts(session);
    lines.push(`This session: ${blocked} blocked, ${asked} asked.`);
  }
  lines.push(
    "",
    `Built-in rules: ${builtIn} (${c.disabled.size} disabled${c.disabled.size ? `: ${[...c.disabled].join(", ")}` : ""})`,
    `Your rules: ${c.rules.filter((r) => r.decision === "deny").length} deny, ${c.rules.filter((r) => r.decision === "ask").length} ask, ${c.allow.length} allow`,
    "",
    `Personal: ${c.paths.user}  [${c.states.user}]`,
    `Project:  ${c.paths.project}  [${c.states.project}]`,
    `Log:      ${logPath()}`,
  );
  if (c.errors.length) lines.push("", "Problems:", ...c.errors.map((x) => `  ${x}`));
  return lines.join("\n");
}

function rulesText(cwd) {
  const c = loadConfig(cwd);
  const mark = (id, d) => (c.disabled.has(id) ? "off  " : tag(d));
  const built = [...BUILTIN_RULES, ...FILE_RULES].map((r) => `${mark(r.id, r.decision)}  ${r.id.padEnd(20)} ${r.reason}`);
  const own = c.rules.map((r) => `${tag(r.decision)}  ${r.id.padEnd(20)} /${r.test.source}/  ${r.reason}`);
  const allow = c.allow.map((re) => `ALLOW  /${re.source}/`);
  return ["Built-in rules:", ...built, "", own.length || allow.length ? "Your rules:" : "Your rules: none", ...own, ...allow].join("\n");
}

function logText(count) {
  const n = Math.max(1, Math.min(500, Number(count) || 15));
  const log = readLog();
  if (!log.length) return "Nothing blocked or questioned yet.";
  const lines = log
    .slice(-n)
    .reverse()
    .map((e) => `${stamp(e.at)}  ${tag(e.decision)}  ${e.rule.padEnd(18)} ${e.host}/${e.tool}: ${short(e.target, 70)}`);
  return [`Last ${lines.length} of ${log.length}:`, ...lines].join("\n");
}

function testText(cwd, rest) {
  const m = rest.match(/^--(read|write)\s+(.+)$/);
  const call = m ? { kind: m[1], path: m[2].trim() } : { kind: "shell", command: rest };
  if (!rest) return "Usage: test <command>   or   test --read|--write <path>";
  const v = decide(call, loadConfig(cwd));
  return v ? `${v.decision === "deny" ? "BLOCK" : "ASK"} (${v.id}): ${v.reason}` : "ALLOW: no rule matches.";
}

function editRules(cwd, op, input) {
  const isGlobal = /(^|\s)--global(\s|$)/.test(input);
  const text = input.replace(/(^|\s)--global(\s|$)/, " ").trim();
  const [patternPart, reasonPart] = text.split(/\s+--\s+/, 2);
  const value = (patternPart ?? "").trim();
  const isId = op === "disable" || op === "enable";
  if (!value) {
    return `Usage: ${op} ${isId ? "<rule-id>" : "<regex>"}${op === "deny" || op === "ask" ? " [-- reason]" : ""} [--global]`;
  }
  if (isId && !BUILTIN_IDS.has(value)) return `No built-in rule "${value}". See: rules`;
  if (!isId) {
    try {
      new RegExp(value, "i");
    } catch (e) {
      return `That isn't a valid regex: ${e.message}`;
    }
  }

  const path = isGlobal ? userRulesPath() : projectRulesPath(cwd);
  const { raw, state } = readJson(path);
  if (state.startsWith("invalid")) return `${path} is not valid JSON; fix it first.`;
  const cfg = raw && typeof raw === "object" ? { ...raw } : {};
  const list = (key) => (Array.isArray(cfg[key]) ? [...cfg[key]] : []);

  let done;
  if (op === "deny" || op === "ask") {
    cfg[op] = [...list(op), { pattern: value, reason: reasonPart?.trim() || `Added with clguard ${op}.` }];
    done = `${op === "deny" ? "Block" : "Ask"} rule added: /${value}/`;
  } else if (op === "allow") {
    cfg.allow = [...list("allow"), value];
    done = `Commands matching /${value}/ will skip every check.`;
  } else if (op === "disable") {
    cfg.disable = [...new Set([...list("disable"), value])];
    done = `Built-in rule ${value} turned off.`;
  } else {
    cfg.disable = list("disable").filter((id) => id !== value);
    done = `Built-in rule ${value} turned back on.`;
  }
  writeAtomic(path, `${JSON.stringify(cfg, null, 2)}\n`);
  return `${done}\nSaved in ${path}. It applies from the next command.`;
}

/**
 * Runs one subcommand.
 * @param {string} args the arguments as typed, e.g. "deny rm\\s+-rf -- reason"
 * @param {{ cwd?: string, session?: string }} ctx
 */
export function runCommand(args, ctx = {}) {
  const trimmed = (args ?? "").trim();
  const sub = (trimmed.split(/\s+/)[0] || "status").toLowerCase();
  const rest = trimmed.slice(sub.length).trim();
  const cwd = ctx.cwd ?? process.cwd();
  switch (sub) {
    case "help": case "--help": case "-h": return HELP;
    case "status": return statusText(cwd, ctx.session);
    case "rules": return rulesText(cwd);
    case "log": return logText(rest.split(/\s+/)[0]);
    case "test": return testText(cwd, rest);
    case "clear-log": clearLog(); return "Log cleared.";
    case "deny": case "ask": case "allow": case "disable": case "enable":
      return editRules(cwd, sub, rest);
    default: return `Unknown subcommand "${sub}".\n\n${HELP}`;
  }
}
