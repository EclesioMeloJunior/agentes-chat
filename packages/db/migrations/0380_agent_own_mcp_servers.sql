-- Which of the computer owner's MCP servers the agent's Claude Code loads, each with its Vault keys (ADR 0032,
-- addendum 2026-12-02); null = every server the computer reports.
ALTER TABLE "agents" ADD COLUMN "own_mcp_servers" jsonb;
