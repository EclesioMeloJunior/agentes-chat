/** Public metadata shared by the API, web and phone. Credentials, native tool names and
 * access checks live with the server adapters. Only these ids are valid on the wire. */
export const codingApps = {
  t3: { label: "T3 Code", target: "mcp", setup: "coding.t3Setup", access: "coding.t3Access" },
  orca: { label: "Orca", target: "computer", setup: "coding.orcaSetup" },
} as const satisfies Record<string, { label: string; target: "mcp" | "computer"; setup: string; access?: string }>;

export type CodingAppId = keyof typeof codingApps;
export const codingAppIds = Object.keys(codingApps) as CodingAppId[];

export function isCodingApp(value: unknown): value is CodingAppId {
  return typeof value === "string" && Object.hasOwn(codingApps, value);
}

const ROUTED_TOOL =
  /^(coding_projects|import_coding_project|start_coding_task|coding_task_status|send_coding_message|stop_coding_task)__([a-z0-9_]+)_[a-f0-9]{16}$/;

/** A coding operation's shared name. Keep the full tool name when routing a call to a connection. */
export function codingToolBaseName(name: string): string {
  const match = ROUTED_TOOL.exec(name);
  return match?.[1] && isCodingApp(match[2]) ? match[1] : name;
}
