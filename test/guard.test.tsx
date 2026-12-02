// Tests the extension inside Claude Code's own engine: `npm run test:plugin`.
import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'safety-guard',
  component: 'Pane',
  requestId: 'safety-guard',
  props: {
    title: 'Safety guard',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

// Hooks registered with `on` stand for the engine beneath the plugin.
function engine(on: any, core: 'allow' | 'ask' | 'deny' = 'allow') {
  on('command.register', () => ({ value: { command: 'guard' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('tool.check', () => ({ decision: core }))
}

test('blocks rm -rf / and asks before rm -rf on a folder', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const root = await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf /' } })
  expect(root.decision).toBe('deny')
  expect(root.reason).toContain('rm-root')

  const folder = await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf node_modules' } })
  expect(folder.decision).toBe('ask')

  const fine = await $.tool.check({ tool: 'Bash', input: { command: 'ls -la' } })
  expect(fine.decision).toBe('allow')
})

test('blocks reading a .env file', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const r = await $.tool.check({ tool: 'Read', input: { file_path: '/app/backend/.env' } })
  expect(r.decision).toBe('deny')
})

test('never loosens a deny from your own settings', async ($, on) => {
  engine(on, 'deny')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const r = await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf node_modules' } })
  expect(r.decision).toBe('deny')
})

test('/guard test explains what would happen', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const blocked = await $.command.run({ command: 'guard', args: 'test git push --force origin main' })
  expect(blocked.text).toContain('BLOCK (force-push-main)')

  const fine = await $.command.run({ command: 'guard', args: 'test git status' })
  expect(fine.text).toContain('ALLOW')
})

test('/guard status and rules answer', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect((await $.command.run({ command: 'guard' })).text).toContain('Safety guard is on')
  expect((await $.command.run({ command: 'guard', args: 'rules' })).text).toContain('force-push-main')
})

test('Claude cannot change the rules through /guard', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  // A command run by a plugin (not typed by the person) is refused.
  const r = await $.command.run({ command: 'guard', args: 'allow rm' })
  expect(r.text).toContain('Only you can')
})

test('the panel draws on every surface', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const header = await ui.find({ type: 'Text', text: /This session/ })
    expect(header?.text).toContain('0 blocked')
    await ui.unmount()
  }
})
