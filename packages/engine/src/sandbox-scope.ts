/**
 * The scope of the sandbox tools: on by default, and not covered by "all tools" (ADR 0021).
 * Apart from the sandbox module so a module in its import cycle can read it while loading.
 */
export const SANDBOX_SCOPE = "sandbox:run";
/**
 * "Files only" (ADR 0252 addendum 2026-12-03): reading and editing files in the agent's folders, no commands. Running
 * code implies it (`impliedByWrite`), so an agent with Run code keeps its file tools.
 */
export const SANDBOX_FILES_SCOPE = "sandbox:files";
