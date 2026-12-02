# clguard

A guard for coding agents. It checks every shell command and file access the agent makes **before** it runs, and either blocks it, asks you, or lets it through.

The rules engine knows nothing about any one agent. Small adapters connect it to each host:

| Host | How it plugs in | Install |
|---|---|---|
| **Claude Code** | `PreToolUse` command hook + `/clguard:guard` | `/plugin marketplace add yberbec/clguard` then `/plugin install clguard@clguard` |
| **Pi** | Pi extension (`tool_call` event) + `/guard` | `pi install git:github.com/yberbec/clguard` |
| **Anything else** | the `clguard` CLI | `npm i -g github:yberbec/clguard` |

Every host shares the same rules files and the same log, so a rule you add once applies everywhere.

Needs Node 18 or newer (Pi itself needs 22.19+).

## What it checks

| Decision | Examples |
|---|---|
| **Block** | `rm -rf /`, `~`, `*`, `.` · `Remove-Item -Recurse -Force C:\` · force-push to `main`/`master` · reading or printing `.env`, SSH keys, `.pem` · `curl … \| bash`, `iwr … \| iex` · disk format / `dd of=/dev/…` |
| **Ask** | other `rm -rf` / `Remove-Item -Recurse -Force` · other force-pushes · `git reset --hard`, `git clean -f`, `git checkout -- .`, `git branch -D` · `--no-verify` · `DROP` / `TRUNCATE` / `DELETE` without `WHERE` · dumping env vars or echoing secret-looking ones · `chmod 777` · editing `.env` · changing clguard's own rules, from a shell or with `clguard deny/allow/…` |
| **Allow** | everything else |

`.env.example`, `.env.sample` and `.env.template` are always allowed. clguard only ever *tightens* the host's decision: it never approves anything on its own, and a deny in your Claude Code settings stays a deny. If clguard itself fails, it lets the action through rather than breaking your session.

## Install

### Claude Code

```
/plugin marketplace add yberbec/clguard
/plugin install clguard@clguard
```

Start a new session. Then `/clguard:guard` runs any command below, e.g. `/clguard:guard test rm -rf ~`.

Optional status line (`🛡 guard on`, then `🛡 guard · 2 blocked · 1 asked`). Plugins can't add one, so put this in `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "node C:/path/to/clguard/bin/clguard.mjs statusline" }
```

(or just `"clguard statusline"` if you installed the CLI globally).

### Pi

```
pi install git:github.com/yberbec/clguard
```

Then `/reload`. `/guard` runs any command below; the footer shows the counts. When a rule says *ask*, Pi shows a confirm dialog; with no UI to ask in (print/JSON mode) the action is blocked.

### CLI

```
npm i -g github:yberbec/clguard
clguard test "git push --force origin main"
```

## Commands

The same subcommands everywhere: `clguard <sub>` in a terminal, `/guard <sub>` in Pi, `/clguard:guard <sub>` in Claude Code.

| Command | What it does |
|---|---|
| `status` (default) | Rules in force, which files were loaded, counts |
| `rules` | Every rule with its id and whether it blocks or asks |
| `log [n]` | The last *n* blocked or questioned actions, across all hosts and sessions |
| `test <command>` | Dry run: what would clguard do with this command? |
| `test --read <path>` / `--write <path>` | Dry run for a file read or edit |
| `deny <regex> [-- reason]` | Add a block rule |
| `ask <regex> [-- reason]` | Add an ask rule |
| `allow <regex>` | Let matching commands skip every check |
| `disable <rule-id>` / `enable <rule-id>` | Turn a built-in rule off or on |
| `clear-log` | Empty the log |
| `statusline` | One line for a status bar (CLI only) |
| `setup claude\|pi` | How to connect a host (CLI only) |

Rule edits go to the project's `.clguard.json`; add `--global` for your personal rules. When the agent tries to change rules (by running `clguard deny …` or editing the files), clguard asks you first. In Claude Code, avoid `'` inside `/clguard:guard` arguments (they're passed in single quotes).

Example: `clguard deny firebase\s+projects:delete -- Deletes the whole Firebase project`

## Rules files

Merged before every check, so changes apply immediately:

- `~/.config/clguard/rules.json`: personal rules, every project (`$CLGUARD_HOME` or `$XDG_CONFIG_HOME/clguard` if set)
- `<project>/.clguard.json`: rules for one project (the nearest one up from the current folder)

The old `~/.claude/safety-guard.json` and `<project>/.claude/safety-guard.json` are still read if the new files don't exist.

```json
{
  "deny":    [{ "pattern": "render\\s+services?\\s+delete", "reason": "Takes the app offline." }],
  "ask":     [{ "pattern": "alembic\\s+downgrade", "reason": "Rolls back migrations." }],
  "allow":   ["^git reset --hard origin/main$"],
  "disable": ["chmod-777"]
}
```

Patterns are JavaScript regexes, case-insensitive. A bad pattern is skipped and shown under "Problems" in `status`. See [examples/clguard.json](examples/clguard.json). The log is `~/.config/clguard/log.jsonl`.

## Layout

```
src/rules.mjs              the engine: decide(call, config). Pure JS, no host, no Node APIs
src/config.mjs             where rules files live; load, merge, atomic writes
src/log.mjs                shared log (JSON lines)
src/check.mjs              check(call, ctx): decide + log, never throws. What adapters call
src/commands.mjs           status/rules/log/test/deny/... shared by every host's command
bin/clguard.mjs            the CLI
adapters/claude/hook.mjs   Claude Code: PreToolUse hook (maps Bash/Read/Edit… to calls)
adapters/pi/index.ts       Pi: extension (maps bash/read/write/edit to calls)
.claude-plugin/, hooks/hooks.json, skills/guard/   Claude Code plugin manifest files
```

An adapter only does three things: map the host's tool call to a neutral call (`{ kind: "shell", command }`, `{ kind: "read" | "write", path }`), call `check()`, and turn the verdict into the host's block/ask answer. Adding another agent means writing one small file like those two.

## Develop

```
npm test                       # engine, both adapters and the CLI (node --test)
claude plugin validate .       # Claude Code manifest checks
pi -e ./adapters/pi/index.ts   # try the Pi extension without installing
```

## Limits

It matches patterns in command text. It catches the common mistakes, but a deliberately disguised command (built from variables, encoded) can get past it. It sits on top of each host's own permission prompts; it does not replace them. It only checks what the agent does, not commands you type yourself.
