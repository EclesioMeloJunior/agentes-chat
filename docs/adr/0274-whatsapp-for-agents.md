# 0274. WhatsApp for agents

- Status: Accepted
- Date: 2026-11-27
- Extends: ADR 0005 (optional services behind an env var), ADR 0173 (approvals), ADR 0085 (who manages connectors)
- Code: the service `deploy/whatsapp/` (`src/http.ts`, `src/sessions.ts`, `src/main.ts`, its `Dockerfile` and
  `NOTICE`), the compose file's `whatsapp` profile; adapter `packages/adapters/src/whatsapp.ts`
  (`WhatsAppGateway`, `createHttpWhatsApp`, `createFakeWhatsApp`); engine `packages/engine/src/whatsapp.ts`
  (`whatsAppStatus`, `addWhatsAppAccount`, `connectWhatsAppAccount`, `renameWhatsAppAccount`,
  `removeWhatsAppAccount`, `createWhatsAppToolSource`), table `whatsapp_accounts`; routes
  `apps/server/src/routes/app/whatsapp.ts`; web `apps/web/src/components/WhatsAppPanel.tsx` in Settings › Connectors

## Context

People asked for agents that send WhatsApp messages: a reminder to a customer, a note to a supplier, a summary to a
phone. WhatsApp's business API needs a Meta business account, a verified number and paid templates, which a small
team or a self-hosted server rarely has. The other way is to link a phone's own account as a companion device, the
way WhatsApp Web does, by scanning a QR. zapo-js (MIT) speaks that protocol in TypeScript.

## Decision

1. **A service of its own.** The protocol runs in `deploy/whatsapp`, a small Node service over zapo-js, not in the
   server's process: its sockets, keys and reconnects stay out of the core, and the core stays on Postgres alone.
   The service is the compose file's `whatsapp` profile and is on only when the server has `WHATSAPP_URL` (and
   `WHATSAPP_API_KEY`, the bearer both share). Without it nothing about WhatsApp shows.
2. **One phone per workspace.** The service keeps one session per workspace, named by its id, with its keys in a
   SQLite file on its own volume; a session that paired reconnects when the service restarts. It keeps no messages,
   chats or contacts.
3. **Linked in Settings › Connectors.** Whoever may manage connectors sees whether the workspace's phone is linked
   and which number it is. When it is not, "Connect" asks the service for a session and the card shows its QR, a PNG
   the service draws, renewed while it waits; the server passes only a PNG data URL and the app draws nothing it
   didn't check. "Disconnect" logs the companion device out. Both are in the audit log.
4. **A scope and a tool.** `whatsapp:send` gives an agent `send_whatsapp {to, text}`: a number with its country code
   and up to 4096 characters of text. It is in no default set and not in "all tools": a person grants it per agent.
   The tool is sensitive, so each message is an approval request that shows the number and the text, except for an
   agent whose approvals are "Never ask" or a kind of action approved for good (ADR 0173). A confidential thread's
   lock refuses it, as it refuses every tool not on its list (ADR 0190).
5. **Send only.** Agents don't read the phone's chats and nothing that arrives on it reaches an agent. Reading is a
   larger decision (whose conversations, which agent, what is untrusted text) for a later ADR.

## Consequences

- WhatsApp's terms apply to the linked account, and an unofficial client can get a number limited or banned; the
  card and the NOTICE say so, and approvals keep a person in front of every message by default.
- The QR and the keys never reach a client but the person linking the phone, and the service answers only the
  server, on its own network, with the bearer.
- One number per workspace is a limit: a team that wants a number per agent asks for it later, as sessions named
  `<org>-<agent>` with the same service.
- The service's image is built from this repository and CI publishes it on the server's tags
  (`ghcr.io/agentes-chat/whatsapp`). It is optional like the speech image: a platform whose build fails leaves its
  tags where they were and publishes the server without it.

## Addendum of 2026-11-27: groups

People asked for agents that post to a WhatsApp group and watch one (a routine that greets whoever joined). The
phone's groups are a narrower thing to read than its chats: what is said there is said before everyone in it, and the
workspace chose to put its number there.

1. **Sending to a group.** `send_whatsapp` takes `to` (a number) or `group` (a group's name or address), never both.
   A name is matched among the groups the phone is in, accents, case and extra spaces aside; a name two groups share is
   refused with their addresses, and a name or address of a group the phone is not in is refused with its groups'
   names. Both are refused before anyone is asked, and checked again when the approved call runs. The approval names
   the group.
2. **Reading groups, never chats.** `whatsapp:read` gives an agent `read_whatsapp {group?, after?}`: without `group`
   it lists the phone's groups (name, address, size, whether only admins send); with one it returns what was said
   there, oldest first, with a cursor that reads only what came next. Private chats are never kept or read. The scope
   only reads, so a routine may use it; it is in no default set and not in "all tools". What it returns, group names
   included, is outside text (`untrustedBlock`).
3. **In memory only.** The service keeps each group's messages, joins and leaves in memory as they arrive
   (`deploy/whatsapp/src/inbox.ts`: 300 per group, 100 groups per session, 3 days, 2000 characters each), forgotten
   when the phone is unlinked or the service restarts. A cursor of an earlier start reads the whole window again, and
   a read says since when the window holds what was said. Point 2 of the decision ("It keeps no messages") now reads:
   it keeps no chats or contacts, and its groups' recent messages only in memory. Point 5 ("Send only") is replaced by
   this addendum for groups; reading private chats stays out.
4. **The service's routes.** `GET /v1/sessions/{id}/groups` and `GET /v1/sessions/{id}/groups/{group}/messages?after`,
   both 409 while the phone is not linked; `POST …/messages` takes a group's address as `to`.

## Addendum of 2026-11-27: pictures

People asked agents to post a listing's photo with its description, which text alone couldn't do.

1. **A picture from the Drive.** `send_whatsapp` takes `image`, a Drive file's id, with `text` as its caption (then
   optional). The file is read as the run's agent, under the same check as any file it opens (`readPictureFile`), so
   an agent sends only a picture it may read: one posted in its conversation, uploaded or saved to the Drive. Agents
   never pass bytes or an address: a picture from the web is saved to the Drive first (`show_image`, `add_image`).
2. **JPEG or PNG, up to 5 MB.** WhatsApp shows those as photos; a WebP is a sticker and a GIF a video, so both are
   refused, and so is anything past 5 MB, which WhatsApp would recompress. The kind is read from the bytes, by the
   engine and again by the service.
3. **Checked before anyone is asked.** A file the agent can't read, that isn't a picture or is too large is refused
   before the approval card; the card's title says it is a picture. The approved call reads the file again.
4. **The service's route.** `POST …/messages` takes `image: { data: base64, mimetype }` (`invalid_image` when it is
   not what it says), and its body may be up to 8 MB. The service sends it as zapo-js's `image` message, uploaded to
   WhatsApp's media servers; the app waits up to 60 s for it.

## Addendum of 2026-11-29: pacing and holding sends

WhatsApp answered a phone that asked too often with 429 (`rate-overlimit`), and it bans numbers that send like a
bulk sender. An agent on a routine, or several at once, could ask the service for a burst no person would write.

1. **One queue per session, in memory.** Every send goes into its workspace's queue in the service
   (`deploy/whatsapp/src/outbox.ts`) and leaves it one at a time: 1.5 s apart, 6 s apart once more than 6 came in a
   minute. Nothing is written to disk: a restart loses what was waiting, and a message still waiting after 6 hours is
   dropped. A queue takes up to 500 messages or 128 MB; past that the service answers 429 `queue_full` with a
   `retryAfter`.
2. **Held past what reads as spam.** More than 20 asks in a minute, 150 in an hour or 10 to one chat in a minute holds
   the session's sends for 5 minutes, then 15, 30 and 60 when it happens again within 2 hours. What was asked stays
   queued and goes after the hold. WhatsApp's own refusal of a send holds the session the same way, the message kept
   at the head of the queue.
3. **What the app is told.** The request waits up to 8 s for its send: gone, it answers 200 with WhatsApp's id as
   before; still waiting, 202 with `queued`, its place, when it should leave and whether it is `held`. The agent reads
   that the message is on its way and not to send it again (`sentLine` in `packages/engine/src/whatsapp.ts`).
   `GET /v1/sessions/{id}/outbox` says how many wait, until when sends are held and how many came in the last minute
   and hour, never a number or words. A logout forgets the session's queue.
4. **Group lists.** The same refusal on the list of groups (which every send and read asks first) keeps the last list
   10 minutes, uses it while WhatsApp refuses and asks again after 1, 5, 15 and 30 minutes; without one, the service
   answers 503 `rate_limited`, which the agent reads as a reason to wait, not as the service being down.

## Addendum of 2026-11-29: several accounts

One phone per workspace made a team choose: the number that posts offers could not also be the one that watches
another group. A workspace now links up to 5 phones (`WHATSAPP_ACCOUNTS_MAX`), each an account with a name.

1. **The service stays as it is.** It already kept one session per name, each with its own socket, queue, pacing,
   holds and memory of groups. Only the name changes: it was the workspace's id, it is now the account's id.
2. **Accounts.** `whatsapp_accounts` (`org_id`, `label`, who added it) holds one row per linked phone. Its id is the
   session's name in the service. The label is the person's, 1 to 40 characters, once per workspace whatever its
   case and accents (`label_key`).
3. **A phone linked before this stays linked.** Its session is named by the workspace's id and no migration can ask
   the service about it, so the server adopts it the first time it looks: a workspace with no row whose id is its
   own asks the service for that session and, if it exists, writes the row with that same id and the label
   "WhatsApp". Nothing is paired again and the person may rename it. A new account gets a random id.
4. **Agents choose by name.** `send_whatsapp` and `read_whatsapp` take an optional `account`, the label. With one
   account it is never needed and the tools read as before. With several, `read_whatsapp` lists each account's
   groups under its name, a group given by name is looked for in every account and used when only one is in it, and
   anything else (a number, a group two accounts are in) is refused with the accounts' names so the agent asks
   again with one. An account the service can't list right now is named as not listed, never a reason to fail the
   others.
5. **Screens and routes.** `GET …/whatsapp` answers the accounts with each one's state, `POST …/whatsapp/accounts`
   adds one by its name and starts its QR, `POST …/accounts/{id}/connect` links it again, `PATCH` renames it and
   `DELETE` logs that phone out and forgets the account, the others untouched. The audit log records each
   (`whatsapp.connect_started`, `whatsapp.renamed`, `whatsapp.disconnected`) with the account's name. Settings ›
   Connectors lists the accounts, each with Rename and Unlink, and "Add account" asks the name before its QR.

Not decided here: which agents may use which account. Every agent with the WhatsApp scopes uses any of the
workspace's accounts.
