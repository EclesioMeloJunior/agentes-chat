import { redactCommon } from "@agenteschat/adapters";
import type { schema } from "@agenteschat/db";
import type { McpCallResult } from "../connectors/mcp";
import { validBranch } from "../git/branches";

/** A durable link to a turn in an external coding application. Never includes credentials. */
export interface CodingProject {
  id: string;
  name: string;
  /** Credential-free origin, e.g. github.com/owner/repo. */
  repository?: string;
  /** For exact, local matching only. Never put the checkout's path into tool output or chat. */
  path?: string;
}

export type CodingSession = schema.CodingTurn;

export interface CodingProvider {
  projects(): Promise<CodingProject[]>;
  start(input: {
    projectId: string;
    project?: CodingProject;
    title: string;
    prompt: string;
    requestId: string;
  }): Promise<CodingSession>;
  read(session: CodingSession): Promise<CodingSession>;
  send(session: CodingSession, prompt: string, requestId: string): Promise<CodingSession>;
  stop(session: CodingSession): Promise<CodingSession>;
}

export type CodingMcpCall = (name: string, args: Record<string, unknown>) => Promise<McpCallResult>;

/** Both access checks and the agent's managed tools use the adapter's own operation names. */
export interface McpCodingAdapter {
  target: "mcp";
  actions: Record<keyof CodingProvider, string>;
  /** An optional write tool that may also read a question. Polls must never exercise an approval. */
  question?: { name: string; isReply: (args: Record<string, unknown>) => boolean };
  create: (call: CodingMcpCall) => CodingProvider;
}

/** Some apps report a full ref. Never mistake a checkout path or detached HEAD for a branch. */
export function codingBranch(raw: string | null | undefined) {
  const name = raw?.replace(/^refs\/heads\//, "");
  return name && validBranch(name) && !/\p{Cf}/u.test(name) && redactCommon(name) === name ? name : undefined;
}
