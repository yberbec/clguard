// The one entry point every adapter uses to judge a call.

import { loadConfig } from "./config.mjs";
import { appendLog } from "./log.mjs";
import { decide, targetOf } from "./rules.mjs";

const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Judges a call, logs it if it was blocked or questioned, and returns the verdict
 * (null = allowed). If clguard itself fails it returns null: a broken guard must
 * not break the agent's session.
 * @param {import('./rules.mjs').Call} call
 * @param {{ cwd?: string, host: string, tool: string, session?: string }} ctx
 */
export function check(call, ctx) {
  try {
    const v = decide(call, loadConfig(ctx.cwd));
    if (v) {
      try {
        appendLog({
          at: Date.now(),
          host: ctx.host,
          session: ctx.session,
          cwd: ctx.cwd,
          decision: v.decision,
          rule: v.id,
          tool: ctx.tool,
          target: short(targetOf(call), 160),
          reason: v.reason,
        });
      } catch {
        // logging is best effort; the verdict still stands
      }
    }
    return v;
  } catch (e) {
    process.stderr.write(`clguard: check failed, allowing (${e?.message ?? e})\n`);
    return null;
  }
}
