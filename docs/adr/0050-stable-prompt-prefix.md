# 0050. A stable prompt prefix per conversation: frozen sections, updates as messages, an anchored history

- Status: Accepted (2026-12-13)
- Date: 2026-10-21
- Revises: prompt assembly in `buildRunContext` (`packages/engine/src/context.ts`) and the extras added in `executor.ts`
- Related: ADR 0043 (tools and context on demand), ADR 0051 (compaction)

## Context

Within one run, caching works: system blocks marked `cache` get a breakpoint and top-level automatic caching covers the growing tool loop (`packages/providers/src/anthropic.ts`). Across runs of the same agent in the same conversation, almost nothing is reused:

- **History is a sliding window** of the last `AGENT_CONTEXT_MESSAGES` (30). Every new message shifts the start, so the conversation prefix differs on every run.
- **Per-run blocks sit in the middle:** "# Where you are", "# Your team", capabilities and skills are rebuilt each run; "# What you know (memory)", "# Organization wiki" and "# Earlier in this thread (summary)" are pushed by the executor after "# Now", which changes every run.
- Measured: cache reads were 0 on one agent's runs.
- Claude Code and Codex sessions are resumed with their original system prompt, so memory, "Where you are" and "Now" go stale.

## Decision

### Frozen sections per agent and thread

- New table `prompt_snapshots`: `(org_id, agent_id, thread_root_id)` → `epoch`, and per section `{ text, sha256 }`. Sections: `org`, `instructions`, `how_you_work`, `capabilities`, `skills`, `team`, `where`, `memory`, `wiki`, `summary`.
- The first run in a thread renders every section and stores the snapshot. Later runs of the same agent there send the stored text byte for byte, in a fixed order, stable blocks first.
- The snapshot is rebuilt only when the thread's epoch changes (compaction, ADR 0051), when the agent's instructions or brain change, or when it is older than 24 h.

### Changes travel as an update message

- Each run re-renders the sections and compares hashes with the snapshot.
- A changed section produces an `# Update` block appended at the end of the conversation, before the trigger message: "Memory, new since earlier: …", "Team: @iris joined.", "Where you are: this thread is now in #ops." Only the difference: new or removed lines, at most 2,000 chars, else "Memory changed: use search_context".
- The snapshot isn't rewritten until the next epoch, so the next run sends the same prefix and the same update (marked "Already told: …" so the model doesn't react twice).
- **Claude Code / Codex:** the same update block is prepended to the prompt of a resumed session. This fixes the stale system prompt of a resumed session without restarting it.

### Anchored history

- The history starts at the thread's anchor: the last message covered by the thread summary (ADR 0051), or the thread's first message. It no longer slides by one on every message.
- When the history from the anchor passes 60 messages (or the token budget), compaction moves the anchor and bumps the epoch.

### "Now" really last

Order: frozen sections (cache breakpoint after `where`) → history from the anchor (automatic caching) → `# Update` → `# Now` → the trigger message.

### Measure

- `model_call` step: `cache_read_tokens / input_tokens`, the epoch, and the sections whose hash changed (`prefix_changed`).
- Target: above 70% cache reads on the second and later runs of an active conversation.

## Consequences

- Cheaper and faster replies in long conversations, with every provider that caches prefixes.
- An agent may see memory "as of" its last compaction plus updates, never silently stale: every change is either in the frozen section or in an update.
- New migration for `prompt_snapshots`. The snapshot is cache, not truth: deleting it only costs one cold run.

## Amendment (2026-12-13): measured first, then one fix

Accepted with what production showed: most of this ADR had already landed by other routes, so the snapshot table and the `# Update` block were not built.

**Already in place before this amendment.** The per-run blocks this ADR wanted moved out of the prefix ("# Where you are", memory, wiki, the rules a run acts under, the local time, open tasks, teammates) follow the trigger's text under "# This turn" (ADR 0043, token trim of 2026-11-02), so "Now" is last and, but for a long thread's summary (below), nothing that changes on every run sits before the history. The history starts at an anchor (`historyStart`) instead of sliding by one message, the trigger carries a breakpoint so the next run reads this run's history, the stable tools come first with their own breakpoint, the prompt is cached for an hour (`cacheTtl`), and a run keeps the tool groups its previous run in the conversation listed while that cache lives (ADR 0043 addenda of 2026-11-21). `prompt-cache.test.ts` holds each call's request to the previous one's cached part, byte for byte.

**Measured** (a day of `usage_records`; reuse = cache reads / (uncached input + cache reads + cache writes)): agent prompts already passed the 70% target on every provider but Gemini, the plan brains (Claude Code, Codex) and the providers that cache prefixes by themselves highest. The lowest were Gemini's agent calls and the one-off summary and judge calls on Haiku. On Claude's own API, the cache writes that remain are most of what agent calls cost (1-hour writes cost twice the input price, reads a twentieth of it), so they are where the money is.

**Built: the thread summary stays put while the anchor does.** In a thread longer than the history window, the run shows "# Earlier in this thread (summary)" before the history, and writes a newer version beside the turn. Showing the newest version changed that block on every run, so every run of a long thread wrote its whole history to the cache again (on Claude's API at the write price, elsewhere as uncached input). A run now shows the oldest version of the summary that still covers every reply before its history's first one (`anchoredThreadSummary`; the history's start is `stats.keptFrom`), so consecutive runs send the same bytes until the anchor moves, and then the summary moves with it. Nothing the agent needs is lost: the version shown covers everything the history leaves out, and the rest is in the history itself. The newest version is shown, as before, when it is no longer active itself (a confidential mark archives it) or a message of the thread was edited or deleted after the older one was written. When such a version exists the run no longer waits for the new one either, which is written beside the turn as before. Saving a proxy from its card hides the password in the summaries and notes written since, as it does in the messages (`saveProxyFromCard`), since an older version can stay the one shown. No new model call, no new table, no switch. Tested in `memory.test.ts` and `agent-proxies.test.ts`.

Expected saving: per run of a long thread, the history after the summary (often 10k to 30k tokens) is read instead of written: about US$0.16 a run at 20k tokens on Opus 5.5, US$0.08 on Sonnet 5.5, and the uncached-input share of the same history on providers that cache prefixes by themselves.

**Not built, and why.** `prompt_snapshots` and the `# Update` block: the blocks they would freeze already sit after the trigger, so there is little left for them to freeze. A task's or mission's brief before the history (its status, checked criteria and linked pull requests) still changes the prefix when the work moves; it is the next candidate if task conversations on Claude's API grow. Gemini's low reuse is a small share of spend and would need its explicit cache API; the summary and judge calls on Haiku are one-off prompts. Measuring per call (the epoch and the changed sections on the `model_call` step) is left to the run trace's per-turn system hashes (ADR 0043).
