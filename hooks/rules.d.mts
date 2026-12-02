// Types for rules.mjs, so register.tsx type-checks against it.
export type Decision = 'deny' | 'ask'
export type Rule = { id: string; decision: Decision; test: RegExp; reason: string }
export type Verdict = { id: string; decision: Decision; reason: string }
export type CompiledConfig = { allow: RegExp[]; rules: Rule[]; disabled: string[]; errors: string[] }
export type MergedConfig = { allow: RegExp[]; rules: Rule[]; disabled: Set<string>; errors: string[] }

export declare const BUILTIN_RULES: Rule[]
export declare const BUILTIN_IDS: Set<string>
export declare const SECRET_FILE: RegExp
export declare const EMPTY: MergedConfig
export declare function compileConfig(raw: unknown, scope: 'user' | 'project'): CompiledConfig
export declare function mergeConfigs(user: CompiledConfig, project: CompiledConfig): MergedConfig
export declare function targetOf(tool: string, input: unknown): string
export declare function decide(tool: string, input: unknown, config?: MergedConfig): Verdict | null
