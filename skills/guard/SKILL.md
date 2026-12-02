---
name: guard
description: clguard commands (status, rules, log, test, and rule edits). Only for the user to type.
argument-hint: "[status | rules | log [n] | test <command> | deny <regex> -- reason | ask <regex> -- reason | allow <regex> | disable <id> | enable <id> | clear-log] [--global]"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/bin/clguard.mjs" '$ARGUMENTS'`

Show the clguard output above to the user exactly as it is, in a code block. Do not run anything else.
