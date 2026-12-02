// Safety guard: a Claude Code extension.
//
// - Checks every Bash / PowerShell command and file read/edit before it runs,
//   and blocks it or asks you (rules in rules.mjs + your rules files).
// - Shows a live count in the status line.
// - /guard: status, rules, log, panel, test, and commands to edit your rules.
// - A side panel listing what was blocked or questioned this session.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { GuardEvent } from '../types'
import {
  BUILTIN_IDS,
  BUILTIN_RULES,
  compileConfig,
  decide,
  mergeConfigs,
  targetOf,
} from './rules.mjs'
import type { MergedConfig, Verdict } from './rules.mjs'

type Engine = EngineInterface
type Edit = 'deny' | 'ask' | 'allow' | 'disable' | 'enable'
type Loaded = MergedConfig & { states: { user: string; project: string } }

const PANE = 'safety-guard'
const LOG_KEY = 'log'
const LOG_MAX = 300
const events = atom({ plugin: 'safety-guard', key: 'events' } as const, [], {
  shape: 'events-1',
})

const EXTRA_RULES = [
  { id: 'read-secret-file', decision: 'deny', reason: 'Reading .env, SSH keys, .pem/.key, credentials files.' },
  { id: 'write-secret-file', decision: 'ask', reason: 'Editing one of those secret files.' },
  { id: 'guard-rules-file', decision: 'ask', reason: "Editing the guard's own safety-guard.json." },
] as const

const HELP = `Safety guard commands:
  /guard                      status: rules in force, files, counts
  /guard rules                list every rule and its id
  /guard log [n]              last n blocked/questioned actions (all sessions)
  /guard panel                open the side panel for this session
  /guard test <command>       dry-run: what would the guard do with this command?
  /guard deny <regex> [-- reason]    add a block rule
  /guard ask <regex> [-- reason]     add an ask rule
  /guard allow <regex>               always allow matching commands
  /guard disable <rule-id>           turn a built-in rule off
  /guard enable <rule-id>            turn it back on
  /guard clear-log                   empty the log
Add --global to deny/ask/allow/disable/enable to edit ~/.claude/safety-guard.json
instead of this project's .claude/safety-guard.json.`

// Session values (they start over when the module reloads).
let cwd = '.'
let home: string | undefined
let blocked = 0
let asked = 0

function short(s: string, n = 80): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

function join(dir: string, file: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${file}`
}

function stamp(ms: number): string {
  const d = new Date(ms)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function rulePaths(): { user?: string; project: string } {
  return {
    user: home ? join(home, '.claude/safety-guard.json') : undefined,
    project: join(cwd, '.claude/safety-guard.json'),
  }
}

async function readJson($: Engine, path: string | undefined): Promise<{ raw?: unknown; state: string }> {
  if (!path) return { state: 'no home folder' }
  let text: string
  try {
    text = (await $.fs.read(path)) as string
  } catch {
    return { state: 'not found' }
  }
  try {
    return { raw: JSON.parse(text), state: 'loaded' }
  } catch (err) {
    return { state: `invalid JSON, ignored (${(err as Error).message})` }
  }
}

async function loadConfig($: Engine): Promise<Loaded> {
  const f = rulePaths()
  const u = await readJson($, f.user)
  const p = await readJson($, f.project)
  return {
    ...mergeConfigs(compileConfig(u.raw, 'user'), compileConfig(p.raw, 'project')),
    states: { user: u.state, project: p.state },
  }
}

function showStatus($: Engine): void {
  const parts = [blocked ? `${blocked} blocked` : '', asked ? `${asked} asked` : ''].filter(Boolean)
  $.ui.status(parts.length ? `🛡 guard · ${parts.join(' · ')}` : '🛡 guard on')
}

async function readLog($: Engine): Promise<GuardEvent[]> {
  const log = await $.store.get(LOG_KEY)
  return Array.isArray(log) ? (log as GuardEvent[]) : []
}

async function record($: Engine, tool: string, input: unknown, v: Verdict): Promise<void> {
  const ev: GuardEvent = {
    at: await $.clock.now(),
    decision: v.decision,
    rule: v.id,
    tool,
    target: short(targetOf(tool, input), 160),
    reason: v.reason,
  }
  if (v.decision === 'deny') blocked += 1
  else asked += 1
  showStatus($)
  await update($, events, list => [...list, ev].slice(-200))
  await $.store.set(LOG_KEY, [...(await readLog($)), ev].slice(-LOG_MAX))
}

async function statusText($: Engine): Promise<string> {
  const c = await loadConfig($)
  const f = rulePaths()
  const lines = [
    `🛡 Safety guard is on. This session: ${blocked} blocked, ${asked} asked.`,
    '',
    `Built-in rules: ${BUILTIN_RULES.length + EXTRA_RULES.length} (${c.disabled.size} disabled${c.disabled.size ? `: ${[...c.disabled].join(', ')}` : ''})`,
    `Your rules: ${c.rules.filter(r => r.decision === 'deny').length} deny, ${c.rules.filter(r => r.decision === 'ask').length} ask, ${c.allow.length} allow`,
    '',
    `Personal: ${f.user ?? '(unknown)'}  [${c.states.user}]`,
    `Project:  ${f.project}  [${c.states.project}]`,
  ]
  if (c.errors.length) lines.push('', 'Problems:', ...c.errors.map(x => `  ${x}`))
  lines.push('', 'Type /guard help for all commands.')
  return lines.join('\n')
}

async function rulesText($: Engine): Promise<string> {
  const c = await loadConfig($)
  const tag = (id: string, d: string) => (c.disabled.has(id) ? 'off  ' : d === 'deny' ? 'BLOCK' : 'ASK  ')
  const built = [...BUILTIN_RULES, ...EXTRA_RULES].map(r => `${tag(r.id, r.decision)}  ${r.id.padEnd(20)} ${r.reason}`)
  const own = c.rules.map(r => `${r.decision === 'deny' ? 'BLOCK' : 'ASK  '}  ${r.id.padEnd(20)} /${r.test.source}/  ${r.reason}`)
  const allow = c.allow.map(re => `ALLOW  /${re.source}/`)
  return [
    'Built-in rules:', ...built, '',
    own.length || allow.length ? 'Your rules:' : 'Your rules: none', ...own, ...allow,
  ].join('\n')
}

async function logText($: Engine, count: string | undefined): Promise<string> {
  const n = Math.max(1, Math.min(LOG_MAX, Number(count) || 15))
  const log = await readLog($)
  if (!log.length) return 'Nothing blocked or questioned yet.'
  const lines = log
    .slice(-n)
    .reverse()
    .map(ev => `${stamp(ev.at)}  ${ev.decision === 'deny' ? 'BLOCK' : 'ASK  '}  ${ev.rule.padEnd(18)} ${ev.tool}: ${short(ev.target, 70)}`)
  return [`Last ${lines.length} of ${log.length}:`, ...lines].join('\n')
}

async function testText($: Engine, command: string): Promise<string> {
  if (!command) return 'Usage: /guard test <command>'
  const v = decide('Bash', { command }, await loadConfig($))
  return v ? `${v.decision === 'deny' ? 'BLOCK' : 'ASK'} (${v.id}): ${v.reason}` : 'ALLOW: no rule matches this command.'
}

async function editRules($: Engine, op: Edit, input: string): Promise<string> {
  const isGlobal = /(^|\s)--global(\s|$)/.test(input)
  const text = input.replace(/(^|\s)--global(\s|$)/, ' ').trim()
  const [patternPart, reasonPart] = text.split(/\s+--\s+/, 2)
  const value = (patternPart ?? '').trim()
  const isId = op === 'disable' || op === 'enable'
  if (!value) {
    return `Usage: /guard ${op} ${isId ? '<rule-id>' : '<regex>'}${op === 'deny' || op === 'ask' ? ' [-- reason]' : ''} [--global]`
  }
  if (isId && !BUILTIN_IDS.has(value)) return `No built-in rule "${value}". See /guard rules.`
  if (!isId) {
    try {
      new RegExp(value, 'i')
    } catch (err) {
      return `That isn't a valid regex: ${(err as Error).message}`
    }
  }

  const path = isGlobal ? rulePaths().user : rulePaths().project
  if (!path) return 'Could not find your home folder.'
  const { raw, state } = await readJson($, path)
  if (state.startsWith('invalid')) return `${path} is not valid JSON; fix it first.`
  const cfg: Record<string, unknown> = raw && typeof raw === 'object' ? { ...(raw as object) } : {}
  const list = (key: string): unknown[] => (Array.isArray(cfg[key]) ? [...(cfg[key] as unknown[])] : [])

  let done: string
  if (op === 'deny' || op === 'ask') {
    cfg[op] = [...list(op), { pattern: value, reason: reasonPart?.trim() || `Added with /guard ${op}.` }]
    done = `${op === 'deny' ? 'Block' : 'Ask'} rule added: /${value}/`
  } else if (op === 'allow') {
    cfg.allow = [...list('allow'), value]
    done = `Commands matching /${value}/ will skip every check.`
  } else if (op === 'disable') {
    cfg.disable = [...new Set([...(list('disable') as string[]), value])]
    done = `Built-in rule ${value} turned off.`
  } else {
    cfg.disable = (list('disable') as string[]).filter(id => id !== value)
    done = `Built-in rule ${value} turned back on.`
  }

  await $.fs.write(path, `${JSON.stringify(cfg, null, 2)}\n`)
  return `${done}\nSaved in ${path}. It applies from the next command.`
}

async function openPanel($: Engine): Promise<string> {
  const opened = await $.ui.open({ id: PANE, title: 'Safety guard' })
  return opened.isPlaced ? 'Safety guard panel opened.' : 'No room for a panel here; use /guard log instead.'
}

async function clearLog($: Engine): Promise<string> {
  await $.store.set(LOG_KEY, [])
  await update($, events, () => [])
  return 'Log cleared.'
}

export const register: Register = on => {
  // ---------- startup ----------
  on('session.start', async ($, e, next) => {
    cwd = e.cwd
    try {
      home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
    } catch {
      home = undefined // personal rules are skipped; project rules still apply
    }
    await $.command.register({
      name: 'guard',
      description: 'Safety guard: status, rules, log, panel, test, and edit your rules',
    })
    showStatus($)
    return next(e)
  })

  // ---------- the check itself ----------
  // Runs before every tool call. Only ever tightens Claude Code's own verdict:
  // a deny from your settings stays a deny.
  on('tool.check', async ($, e, next) => {
    const v = decide(e.tool, e.input, await loadConfig($))
    const core = await next(e)
    if (!v || core.decision === 'deny') return core
    if (e.tool_use_id) await record($, e.tool, e.input, v)
    const label = v.decision === 'deny' ? 'Blocked' : 'Check'
    return { decision: v.decision, reason: `Safety guard (${v.id}) ${label}: ${v.reason}` }
  }).catch(($, e, next) => next(e)) // if the guard itself fails, don't break the session

  // ---------- /guard ----------
  on('command.run', { command: 'guard' }, async ($, e) => {
    const args = (e.args ?? '').trim()
    const sub = (args.split(/\s+/)[0] || 'status').toLowerCase()
    const rest = args.slice(sub.length).trim()
    // Rules and the log are yours: only a command you typed can change them.
    const isYou = e.origin?.kind === 'composer'
    const mine = 'Only you can do this, by typing the /guard command yourself.'

    if (sub === 'help') return { text: HELP }
    if (sub === 'status') return { text: await statusText($) }
    if (sub === 'rules') return { text: await rulesText($) }
    if (sub === 'log') return { text: await logText($, rest.split(/\s+/)[0]) }
    if (sub === 'panel') return { text: await openPanel($) }
    if (sub === 'test') return { text: await testText($, rest) }
    if (sub === 'clear-log') return { text: isYou ? await clearLog($) : mine }
    if (sub === 'deny' || sub === 'ask' || sub === 'allow' || sub === 'disable' || sub === 'enable') {
      return { text: isYou ? await editRules($, sub, rest) : mine }
    }
    return { text: `Unknown subcommand "${sub}".\n\n${HELP}` }
  })

  // ---------- the panel ----------
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, events)
    const room = Math.max(1, Math.floor(((e.viewport?.rows ?? 24) - 4) / 2))
    const nBlock = list.filter(x => x.decision === 'deny').length

    return (
      <Box flexDirection="column">
        <Text bold>
          This session: {nBlock} blocked, {list.length - nBlock} asked
        </Text>
        {list.length === 0 && <Text dimColor>Nothing blocked or questioned yet.</Text>}
        {list
          .slice(-room)
          .reverse()
          .map(ev => (
            <Box flexDirection="column">
              <Text>
                {ev.decision === 'deny' ? '⛔ BLOCK' : '❓ ASK'} {stamp(ev.at).slice(11)} {ev.rule}
              </Text>
              <Text dimColor>
                {'   '}
                {ev.tool}: {short(ev.target, 60)}
              </Text>
            </Box>
          ))}
      </Box>
    )
  })
}
