// Pi adapter: a Pi extension (loaded by Pi through package.json "pi.extensions").
// Maps Pi's tool calls to clguard's neutral Call, blocks or asks, and adds /guard.

// @ts-ignore: plain JS modules, loaded by Pi's TypeScript loader
import { check } from "../../src/check.mjs";
// @ts-ignore
import { runCommand, statusLine } from "../../src/commands.mjs";

// The parts of Pi's API used here (kept local so clguard needs no Pi dependency).
type Ctx = {
  cwd?: string;
  hasUI?: boolean;
  sessionManager?: { getSessionId?: () => string | undefined };
  ui: {
    confirm(title: string, message: string): Promise<boolean>;
    notify(message: string, level?: "info" | "warning" | "error"): void;
    setStatus?(key: string, text: string | undefined): void;
  };
};
type ToolCallEvent = { toolName: string; input: Record<string, unknown> };
type PiApi = {
  on(event: "tool_call", handler: (e: ToolCallEvent, ctx: Ctx) => Promise<unknown>): void;
  on(event: "session_start", handler: (e: unknown, ctx: Ctx) => Promise<unknown> | void): void;
  registerCommand(name: string, cmd: { description: string; handler: (args: string, ctx: Ctx) => Promise<void> }): void;
};

/** Pi tool call → neutral Call. */
export function toCall(tool: string, input: Record<string, unknown> = {}) {
  const path = String(input.path ?? input.file_path ?? "");
  if (tool === "bash") return { kind: "shell", command: String(input.command ?? "") };
  if (tool === "read") return { kind: "read", path };
  if (tool === "write" || tool === "edit") return { kind: "write", path };
  return { kind: "other" };
}

const sessionOf = (ctx: Ctx) => {
  try {
    return ctx.sessionManager?.getSessionId?.();
  } catch {
    return undefined;
  }
};

const showStatus = (ctx: Ctx) => {
  try {
    ctx.ui.setStatus?.("clguard", statusLine(sessionOf(ctx)));
  } catch {
    // no footer in this mode
  }
};

export default function clguard(pi: PiApi) {
  pi.on("session_start", async (_e, ctx) => showStatus(ctx));

  pi.on("tool_call", async (event, ctx) => {
    const v = check(toCall(event.toolName, event.input), {
      host: "pi",
      tool: event.toolName,
      cwd: ctx.cwd ?? process.cwd(),
      session: sessionOf(ctx),
    });
    if (!v) return undefined;
    showStatus(ctx);
    const reason = `clguard (${v.id}): ${v.reason}`;
    if (v.decision === "deny") return { block: true, reason };
    // "ask": confirm with the person; with no UI to ask in, block.
    if (!ctx.hasUI) return { block: true, reason: `${reason} (no one to confirm it)` };
    const ok = await ctx.ui.confirm("clguard: confirm", `${v.reason}\n\n${String(event.input.command ?? event.input.path ?? "")}`);
    return ok ? undefined : { block: true, reason: `${reason} (declined)` };
  });

  pi.registerCommand("guard", {
    description: "clguard: status, rules, log, test, and edit your rules",
    handler: async (args, ctx) => {
      ctx.ui.notify(runCommand(args ?? "", { cwd: ctx.cwd ?? process.cwd(), session: sessionOf(ctx) }), "info");
    },
  });
}
