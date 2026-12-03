-- The computer on which an agent's Claude Code also loads that computer owner's own MCP servers and settings
-- (ADR 0032); null = off.
ALTER TABLE "agents" ADD COLUMN "own_mcp_machine_id" uuid;