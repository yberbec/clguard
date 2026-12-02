# safety-guard

A Claude Code extension that checks every shell command and file access the agent makes **before** it runs, and either blocks it, asks you, or lets it through. It also gives you `/guard` commands, a live count in the status line and a side panel.

Needs Claude Code 2.1.334 or newer (function-hook extensions).

## What it checks

| Decision | Examples |
|---|---|
| **Block** | `rm -rf /`, `~`, `*`, `.` · `Remove-Item -Recurse -Force C:\` · force-push to `main`/`master` · reading or printing `.env`, SSH keys, `.pem` · `curl … \| bash`, `iwr … \| iex` · disk format / `dd of=/dev/…` |
| **Ask** | other `rm -rf` / `Remove-Item -Recurse -Force` · other force-pushes · `git reset --hard`, `git clean -f`, `git checkout -- .`, `git branch -D` · `--no-verify` · `DROP` / `TRUNCATE` / `DELETE` without `WHERE` · dumping env vars or echoing secret-looking ones · `chmod 777` · editing `.env` · changing the guard's own rules file |
| **Allow** | everything else |

`.env.example`, `.env.sample` and `.env.template` are always allowed. The guard only ever *tightens* Claude Code's decision: something your settings already deny stays denied. If the guard itself fails, it lets the action through rather than breaking your session.

## Install

In Claude Code:

```
/plugin marketplace add C:/path/to/clguard
/plugin install safety-guard@safety-guard
```

Or add it to `~/.claude/settings.json` (all projects):

```json
{
  "extraKnownMarketplaces": {
    "safety-guard": { "source": { "source": "directory", "path": "C:/path/to/clguard" } }
  },
  "enabledPlugins": { "safety-guard@safety-guard": true }
}
```

Start a new session after installing.

## Using it

- **Status line:** `🛡 guard on`, then `🛡 guard · 2 blocked · 1 asked` as the session goes.
- **`/guard`**

| Command | What it does |
|---|---|
| `/guard` | Status: rules in force, which rules files were loaded, counts |
| `/guard rules` | Every rule with its id and whether it blocks or asks |
| `/guard log [n]` | The last *n* blocked or questioned actions, across all sessions |
| `/guard panel` | Side panel with this session's blocked and questioned actions |
| `/guard test <command>` | Dry run: what would the guard do with this command? |
| `/guard deny <regex> [-- reason]` | Add a block rule |
| `/guard ask <regex> [-- reason]` | Add an ask rule |
| `/guard allow <regex>` | Let matching commands skip every check |
| `/guard disable <rule-id>` / `enable <rule-id>` | Turn a built-in rule off or on |
| `/guard clear-log` | Empty the log |

Rule edits go to this project's `.claude/safety-guard.json`; add `--global` to edit your personal `~/.claude/safety-guard.json`. Only commands **you** type can change rules or clear the log; Claude can't.

Example: `/guard deny firebase\s+projects:delete -- Deletes the whole Firebase project`

## Rules files

Rules are merged from two optional files, read before every check (changes apply immediately):

- `~/.claude/safety-guard.json`: personal rules, every project
- `<project>/.claude/safety-guard.json`: rules for one project

```json
{
  "deny":    [{ "pattern": "render\\s+services?\\s+delete", "reason": "Takes the app offline." }],
  "ask":     [{ "pattern": "alembic\\s+downgrade", "reason": "Rolls back migrations." }],
  "allow":   ["^git reset --hard origin/main$"],
  "disable": ["chmod-777"]
}
```

Patterns are JavaScript regexes, case-insensitive. A bad pattern is skipped and shown under "Problems" in `/guard`. See [examples/safety-guard.json](examples/safety-guard.json).

## Layout

```
.claude-plugin/plugin.json       the extension's manifest
.claude-plugin/marketplace.json  makes the folder installable
hooks/hooks.json                 points Claude Code at the module
hooks/register.tsx               the extension: check, /guard, status line, panel
hooks/rules.mjs                  the rules engine (plain JS, shared with tests)
types/index.d.ts                 the state the panel reads
test/rules.test.mjs              rules tests (node)
test/guard.test.tsx              extension tests (Claude Code's test runner)
```

## Develop

```
npm test                         # rules engine, plain Node
claude plugin test .             # the extension inside Claude Code's engine
claude plugin validate .         # manifest and module checks
```

After editing, run `/reload-plugins` in Claude Code (or start a new session).

## Limits

It matches patterns in command text. It catches the common mistakes, but a deliberately disguised command (built from variables, encoded) can get past it. It sits on top of Claude Code's own permission prompts; it does not replace them. It only checks what Claude does, not commands you type yourself.
