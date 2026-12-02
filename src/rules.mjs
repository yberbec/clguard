// clguard's rules engine. Pure JavaScript: no Node APIs and no knowledge of any
// agent. Adapters turn a host's tool call into a neutral Call and ask decide().

/** @typedef {'deny' | 'ask'} Decision */
/** @typedef {{ id: string, decision: Decision, test: RegExp, reason: string }} Rule */

/** @type {Rule[]} */
export const BUILTIN_RULES = [
  // Mass deletion
  { id: "rm-root", decision: "deny",
    test: /\brm\s+(-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\s+(\/|~|\$HOME|\*|\.\.?)(\/?\*?)?(\s|$|;|&|\|)/i,
    reason: "rm -rf on /, ~, $HOME, * or the current/parent folder would wipe far too much." },
  { id: "rm-rf", decision: "ask",
    test: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\b/i,
    reason: "Recursive forced delete (rm -rf). Confirm the target is right." },
  { id: "ps-remove-root", decision: "deny",
    test: /\b(Remove-Item|rm|del|rd|rmdir|ri)\b(?=.*-Recurse)(?=.*-Force)[^;|&]*\s(['"]?)([A-Za-z]:\\?|~|\$HOME|\$env:USERPROFILE|\\|\/|\*)\2(\s|$|;|\|)/i,
    reason: "Remove-Item -Recurse -Force on a drive root, home folder or * would wipe far too much." },
  { id: "ps-remove-recurse", decision: "ask",
    test: /\b(Remove-Item|ri)\b(?=.*-Recurse)(?=.*-Force)/i,
    reason: "Recursive forced delete (Remove-Item -Recurse -Force). Confirm the target is right." },
  { id: "disk-wipe", decision: "deny",
    test: /\b(mkfs(\.\w+)?|Format-Volume|Clear-Disk|diskpart)\b|\bformat\s+[A-Za-z]:|\bdd\b[^|;&]*\bof=\/dev\//i,
    reason: "Formatting or overwriting a disk is never needed here." },

  // Git history
  { id: "force-push-main", decision: "deny",
    test: /\bgit\s+push\b(?=[^;&|]*(\s--force(-with-lease)?\b|\s-f\b|\s\+))(?=[^;&|]*\b(main|master)\b)/i,
    reason: "Force-pushing to main/master rewrites shared history." },
  { id: "force-push", decision: "ask",
    test: /\bgit\s+push\b[^;&|]*(\s--force(-with-lease)?\b|\s-f\b)/i,
    reason: "Force push rewrites history on the remote." },
  { id: "git-reset-hard", decision: "ask",
    test: /\bgit\s+reset\b[^;&|]*--hard\b/i,
    reason: "git reset --hard throws away uncommitted work." },
  { id: "git-clean", decision: "ask",
    test: /\bgit\s+clean\b[^;&|]*\s-[a-z]*f/i,
    reason: "git clean -f deletes untracked files for good." },
  { id: "git-discard", decision: "ask",
    test: /\bgit\s+(checkout\s+--\s+\.|restore\s+(--staged\s+)?\.(\s|$))/i,
    reason: "This discards all local changes in the working tree." },
  { id: "git-branch-D", decision: "ask",
    test: /\bgit\s+branch\b[^;&|]*\s-D\b/,
    reason: "git branch -D deletes a branch even if it isn't merged." },
  { id: "no-verify", decision: "ask",
    test: /\bgit\s+(commit|push)\b[^;&|]*--no-verify\b/i,
    reason: "--no-verify skips the project's git hooks." },

  // Secrets
  { id: "print-env-file", decision: "deny",
    test: /\b(cat|type|more|less|head|tail|bat|gc|Get-Content|Select-String|grep|rg|awk|sed|strings|xxd|od|cp|Copy-Item|scp|curl)\b[^;&|\n]*(^|[\s'"\/\\])\.env(\.(?!example\b|sample\b|template\b)[\w.-]+)?(['"]|\s|$)/i,
    reason: "This would print or copy a .env file, which holds secrets (database URL, API keys)." },
  { id: "dump-environment", decision: "ask",
    test: /(^|[;&|]\s*)(printenv|env|set|Get-ChildItem\s+env:|gci\s+env:|ls\s+env:|dir\s+env:)\s*($|[;&|])/i,
    reason: "Dumping all environment variables can expose secrets." },
  { id: "echo-secret", decision: "ask",
    test: /\b(echo|printf|Write-(Host|Output))\b[^;&|]*\$(env:)?\{?\w*(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|DATABASE_URL|PRIVATE_KEY)\w*/i,
    reason: "This prints a variable that looks like a secret." },

  // Remote code
  { id: "pipe-to-shell", decision: "deny",
    test: /\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^;&]*\|\s*(sudo\s+)?(ba|z|da)?sh\b|\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^;&]*\|\s*(iex|Invoke-Expression)\b|\b(iex|Invoke-Expression)\b\s*\(?\s*\(?\s*(New-Object\s+Net\.WebClient|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)/i,
    reason: "Downloading a script and running it straight away runs unreviewed code." },

  // Database
  { id: "sql-destructive", decision: "ask",
    test: /\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+(TABLE\s+)?\w|DELETE\s+FROM\s+\w+\s*(;|"|'|$))/i,
    reason: "Destructive SQL (DROP / TRUNCATE / DELETE without WHERE)." },

  // Permissions
  { id: "chmod-777", decision: "ask",
    test: /\bchmod\b[^;&|]*\b777\b/,
    reason: "chmod 777 makes files writable by everyone." },

  // clguard's own rules: the agent may not quietly loosen them from a shell
  { id: "guard-rules-shell", decision: "ask",
    test: /(>>?|\btee\b|\bsed\s+-i|Set-Content|Add-Content|Out-File|\bmv\b|\bcp\b|\brm\b|Remove-Item|Move-Item|Copy-Item|Rename-Item)[^;&|]*(safety-guard|\.clguard|clguard[\\/]rules)\.json/i,
    reason: "This command touches clguard's own rules file." },
  { id: "guard-cli-edit", decision: "ask",
    test: /\bclguard(\.mjs)?\b[^;&|]*\s(deny|ask|allow|disable|enable|clear-log)\b/i,
    reason: "This command changes clguard's rules or log." },
];

export const SECRET_FILE = /(^|[\\/])\.env(\.(?!example$|sample$|template$)[\w.-]+)?$|(^|[\\/])(id_rsa|id_ed25519|id_ecdsa)$|\.(pem|key|p12|pfx)$|(^|[\\/])credentials(\.json)?$/i;
const RULES_FILE = /(^|[\\/])(safety-guard\.json|\.clguard\.json|clguard[\\/]rules\.json)$/i;

/**
 * A tool call in host-neutral form. Each adapter maps its host's tools to this.
 * @typedef {{ kind: 'shell', command: string } | { kind: 'read' | 'write', path: string } | { kind: 'other' }} Call
 */

/** Every built-in rule id, for `disable`. */
export const BUILTIN_IDS = new Set([
  ...BUILTIN_RULES.map((r) => r.id),
  "read-secret-file", "write-secret-file", "guard-rules-file",
]);


/**
 * Turns the JSON of one rules file into compiled rules.
 * Bad patterns are skipped and reported in `errors`, never thrown.
 * @param {any} raw parsed JSON (or undefined when the file is missing)
 * @param {'user' | 'project'} scope
 */
export function compileConfig(raw, scope) {
  const out = { allow: /** @type {RegExp[]} */ ([]), rules: /** @type {Rule[]} */ ([]), disabled: /** @type {string[]} */ ([]), errors: /** @type {string[]} */ ([]) };
  if (!raw || typeof raw !== "object") return out;
  const compile = (pattern, flags, where) => {
    try { return new RegExp(pattern, flags || "i"); }
    catch (e) { out.errors.push(`${scope} ${where}: bad pattern ${JSON.stringify(pattern)} (${e.message})`); return null; }
  };
  for (const [decision, list] of [["deny", raw.deny], ["ask", raw.ask]]) {
    (Array.isArray(list) ? list : []).forEach((r, i) => {
      const pattern = typeof r === "string" ? r : r && r.pattern;
      const test = typeof pattern === "string" ? compile(pattern, r.flags, `${decision}[${i}]`) : null;
      if (test) out.rules.push({ id: (r && r.id) || `${scope}-${decision}-${i}`, decision, test, reason: (r && r.reason) || `Matched ${scope} rule ${pattern}` });
    });
  }
  (Array.isArray(raw.allow) ? raw.allow : []).forEach((p, i) => {
    const pattern = typeof p === "string" ? p : p && p.pattern;
    const test = typeof pattern === "string" ? compile(pattern, "i", `allow[${i}]`) : null;
    if (test) out.allow.push(test);
  });
  out.disabled = (Array.isArray(raw.disable) ? raw.disable : []).filter((x) => typeof x === "string");
  return out;
}

/** Merges personal and project rules; project rules are checked first. */
export function mergeConfigs(user, project) {
  return {
    allow: [...user.allow, ...project.allow],
    rules: [...project.rules, ...user.rules],
    disabled: new Set([...user.disabled, ...project.disabled]),
    errors: [...user.errors, ...project.errors],
  };
}

export const EMPTY = mergeConfigs(compileConfig(undefined, "user"), compileConfig(undefined, "project"));

/** The text a call is judged on: its command, or its file path. */
export function targetOf(call) {
  if (!call || typeof call !== "object") return "";
  if (call.kind === "shell") return String(call.command ?? "");
  if (call.kind === "read" || call.kind === "write") return String(call.path ?? "");
  return "";
}

/**
 * Judges one call.
 * @param {Call} call
 * @param {ReturnType<typeof mergeConfigs>} config
 * @returns {{ id: string, decision: Decision, reason: string } | null} null = allowed
 */
export function decide(call, config = EMPTY) {
  const target = targetOf(call);
  if (!target) return null;
  const off = config.disabled;

  if (call.kind === "shell") {
    if (config.allow.some((re) => re.test(target))) return null;
    const rules = [...config.rules, ...BUILTIN_RULES.filter((r) => !off.has(r.id))];
    const hits = rules.filter((r) => r.test.test(target));
    const hit = hits.find((r) => r.decision === "deny") || hits[0];
    return hit ? { id: hit.id, decision: hit.decision, reason: hit.reason } : null;
  }

  const name = target.split(/[\\/]/).pop();
  if (call.kind === "read" && SECRET_FILE.test(target) && !off.has("read-secret-file")) {
    return { id: "read-secret-file", decision: "deny", reason: `${name} holds secrets; reading it would put them in the conversation.` };
  }
  if (call.kind === "write") {
    if (RULES_FILE.test(target) && !off.has("guard-rules-file")) {
      return { id: "guard-rules-file", decision: "ask", reason: `Changing clguard's own rules (${name}).` };
    }
    if (SECRET_FILE.test(target) && !off.has("write-secret-file")) {
      return { id: "write-secret-file", decision: "ask", reason: `Changing ${name}, which holds secrets.` };
    }
  }
  return null;
}

/** The file rules, described for `clguard rules`. */
export const FILE_RULES = [
  { id: "read-secret-file", decision: "deny", reason: "Reading .env, SSH keys, .pem/.key, credentials files." },
  { id: "write-secret-file", decision: "ask", reason: "Editing one of those secret files." },
  { id: "guard-rules-file", decision: "ask", reason: "Editing clguard's own rules file." },
];
