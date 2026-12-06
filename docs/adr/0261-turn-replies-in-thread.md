# 0261. In a channel, the rest of an agent's turn goes in its first message's thread

- Status: Accepted
- Date: 2026-11-27
- Extends: 0214 (agents reply in threads: `reply_in_thread`, `joinsRun`, `askedBy`, `placeAfter`), 0207 (`say_now`),
  0121 (moving a run mid-way: `adoptWork`, `moveRun`)
- Code: engine `turn-thread.ts` (`openTurnThread`, `openTurnThreadAfterWork`, `closeEmptyTurnThread`,
  `closeDoneTurnThread`), `executor.ts` (`post`, `placeTurn`,
  `adoptWork`, `finished`), `say-now.ts`, `run-scope.ts` (`askedBy`), `works.ts` (`moveRun`), `chat-tools.ts`
  (`post_message`'s `move_here`); tests `packages/engine/test/turn-thread.test.ts`, `apps/web/test/turn-thread.test.tsx`

## Context

In a channel whose agents answer in the main timeline (the setting off, ADR 0214), one turn often posts a short line
first ("Certo, vou levantar os números do mês.", `say_now` or text between steps) and later its long answer as a second
message in the channel. Long agent text fills the channel that everyone reads.

## Decision

1. **The first words stay; the rest goes under them.** A run a person asked in a regular channel's main timeline
   (`kind = 'channel'`, its trigger a person's message, not long work, not a routine's background run, not confidential)
   moves under its first message of its own there: `agent_runs.thread_root_id` becomes that message and
   `reply_in_thread` true (`openTurnThread`). A `say_now` line moves it at once, in the line's transaction, since work
   always follows it. The executor's own words (its `post` that is not a server note) move it on its second message:
   the first is kept on the transcript (`turnLine`), and the second goes under it in the same transaction as the move,
   so a run whose one message is its answer costs no statement more. From then on `replyThreadOf` puts everything the
   run posts in that thread: its answer, more lines, files, cards, notes, and its live events. A person's new message
   the run reads before its second message starts over (`oweAnswer` clears `turnLine`): the answer to it is a message
   of its own in the channel, as ADR 0112 has it. DMs, task, file and code conversations are never moved; a run asked
   in a thread already answers there.
2. **Who asked keeps the run.** The message carries `meta.turnThread.askedBy` (the trigger's author), and `askedBy`
   reads it when the thread's root is an agent's message, so the asker's next message in the main timeline still joins
   the run (the floor, the active-run join) instead of starting a second one. The asker follows the thread
   (`thread_follows`), so its replies count as unread for them; the answer's `agent_reply` names the thread, so the
   inbox and the push open it.
3. **One message stays as before.** A run whose only message was its answer never moves. One that a `say_now` line moved
   and that posted nothing under it goes back to the main timeline at a terminal end (`closeEmptyTurnThread`), so
   Continuar, a retry or a hand-on from it are placed as they always were.
4. **Live rows follow.** `say_now`'s move sends `agent.idle` in the main timeline and `agent.thinking` in the thread (as
   `moveRun` does) and tells the executor holding the run on any replica (`run-work:{runId}`, read by `adoptWork`, which
   now reads `reply_in_thread` too). The apps show "Ada está respondendo na thread" under the line until the thread's
   own line ("1 resposta") takes its place, with no app change: the same rule as ADR 0214 §8 (`repliesUnder`).
5. **Posts by choice are unaffected.** `post_message` to another channel posts at its top level as before. A run under
   its own line was asked in a main timeline, so `move_here` still takes it elsewhere (only a run whose root is a
   person's message in a channel that replies in threads is refused), and `moveRun` clears `reply_in_thread`.

## Consequences

- A channel reads as the agents' first lines, each with one thread line under it.
- No migration: two columns of ADR 0214 and a key in the message's meta.
- A question or approval card a run asks after its first line is in the thread, as everything else of the turn; the
  thread line shows that it needs someone, and the card notifies as before.

## Addendum (2026-12-02): a card in the thread follows the people it waits on

A question or approval a run asks in a thread under an agent's message waited on a person who didn't follow that
thread, so it never counted on their Threads tile. Now the people a card waits on follow its thread
(`followThread`), as the asker does here, and an explicit mute stays. ADR 0029's addendum of 2026-12-02 has the rest.

## Addendum (2026-12-02): calmer threads, inline by default

Every channel message opened a thread: channels replied in threads by default (ADR 0214), and a `say_now` line moved
its run under it at once. Short answers became one-message threads, follow-ups opened threads of their own, and
nothing ever closed them, so the Threads tile only grew.

1. **Inline by default.** `channels.reply_in_threads` defaults to off, and migration 0387 turns it off for every
   existing channel (the reverse of 0325). A channel that wants every answer in a thread turns the switch on. With it
   off, a one-message answer lands in the channel, and so does the answer to a follow-up from the same person to the
   agent that just answered (its run starts on that message, in the main timeline). `createChannel` and
   `createOrganization` no longer write the value: the default is what they wrote. Test databases now match
   production (the override in `packages/db/test/pglite.ts` is gone).
2. **A thread only for a turn with steps.** A turn opens its thread under its first line only when it has more than one
   step: a second message (its own, or a second `say_now` line on long work), or work still going
   `TURN_THREAD_AFTER_MS` (30 s) after the line. A `say_now` line no longer moves the run at once: the line is the
   turn's first line (`Transcript.turnLine`, from `saidNow[].main`), and an in-process timer set when it goes out
   calls `openTurnThreadAfterWork`, which moves the run, moves its live row and tells the executor (`run.moved`). A
   timer lost to a restart only delays the move to the second message. `openTurnThread` answers true when the run
   already answers under that message, so the timer and the second message may race.
3. **A turn's thread closes itself.** A run that answered in a thread of its own (`reply_in_thread`: under its first
   line here, or under the message that asked it in a channel that replies in threads) and ends `done` closes that
   thread when nothing there waits: no other run queued, at work or waiting, no open question, no pending approval, no
   open request to another agent and no return (`follow_up`) still to come (`closeDoneTurnThread`, from the
   executor's `finished`). The row says `closed` with `closed_by` null, and `thread.updated` tells the apps. A person's
   reply reopens it as before, and so does an agent's reply in a thread that closed by itself. A thread a person
   started with "Responder" is never closed this way: runs there answer in it without `reply_in_thread`. A failed or
   stopped run leaves its thread open, since a retry or Continuar may follow.
4. **The apps.** On the web a thread that closed by itself keeps its first message in the channel, with the existing
   "Thread fechada" line under it in place of its replies' line (`closedByItself`, client `lib/threads.ts`); one a
   person closed still becomes that line alone. The phone already keeps the root and marks its thread link closed.

## Addendum (2026-12-05): with the switch off, agents answer in the channel

Superseded in part. Turn threads overrode the channel's own setting: with "Agentes respondem em threads" off, every turn
that posted a `say_now` line, a progress line or a second message of its own still moved its answer into a thread, and
each follow-up in the channel opened another one. People turned the switch off precisely to keep answers in the
channel, and the agent could not choose otherwise.

1. **Off means the channel.** A run asked in the main timeline stays there: its `say_now` lines, its own words, its
   answer, files, cards and live events. `openTurnThread`, `openTurnThreadAfterWork`, `closeEmptyTurnThread`,
   `TURN_THREAD_AFTER_MS`, `Transcript.turnLine` and `SaidNow.main` are gone.
2. **Threads where asked.** A person who writes inside a thread still gets the answer there, and a channel with the
   switch on still answers under the message that asked (ADR 0214).
3. **Kept.** `closeDoneTurnThread` still closes a run's own thread in a channel with the switch on (§3 of the addendum
   of 2026-12-02). `askedBy`'s read of `meta.turnThread.askedBy`, `post_message`'s `move_here` check and the apps'
   `closedByItself` stay for the threads turn threads already opened.
