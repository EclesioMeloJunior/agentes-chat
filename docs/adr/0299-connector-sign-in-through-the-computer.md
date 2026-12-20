# 0299. Connector sign-in through the computer

- Status: Proposed
- Date: 2026-12-12
- Amends: 0016 (MCP-native OAuth: the return address of a sign-in), 0297 (its relay section)
- Code: `packages/engine/src/connectors/oauth-return.ts` (`RELAY_PORT`, `relayRedirectUri`, `RELAY_TAB_RETURN`),
  `oauth-mcp.ts` (`ensureOAuthClient`'s `relay`), `custom.ts` (`beginMcpOAuth`), `connections.ts` (`pendingRelay`,
  `relayReady`, `relayArmAgain`, `openOnComputer`, `relayDone`), `presets.ts` (`returnsToComputer`, `computerReturn`,
  `closedToGateways`), `listing.ts` (`viaComputer`); routes `POST /api/app/connectors/oauth/relay-ready`,
  `POST …/connectors/oauth/relay-open`, `POST …/connectors/oauth/relay-arm`, and
  `oauth/complete`, the callback and `view/connect/*` (`apps/server/src/routes/app/connectors.ts`, `views.ts`);
  `personTopic` (`packages/adapters/src/pubsub.ts`, `apps/server/src/realtime/ws.ts`); desktop
  `apps/desktop/src-tauri/src/oauth_relay.rs` (`this_mac` `relayArm`, `relayOpen`); web `ViaComputer.tsx`,
  `ConnectFlow.tsx`, `ConnectView.tsx`, `/conectado`; phone `ComputerHandoff.tsx`; shared
  `packages/client/src/lib/relay.ts` (`parseRelayReturn`, `useRelayWatch`, `connectOnWebLink`)

## Context

Several vendors' MCP servers let in only the apps they listed, and every app on a person's own computer: they accept
an `http://127.0.0.1` or `http://localhost` return address (RFC 8252 loopback) from anyone and refuse our https
callback. Checked 2026-12-12 by registering a client with each address: Intercom (US and EU), Square, Vercel, Mercado
Pago and Semrush refuse the https callback at registration ("not in the allowlist") and take both loopback spellings;
Canva registers anyone and refuses the https callback later, at `/authorize`; HeyGen hands every registration one
shared client and checks the return address in its consent page against the AI apps it lists. They sat at "Em breve"
or showed the vendor's own error page. A registration that takes an address isn't a sign-in that works: no consent
page, token exchange or tool call has gone through any of them with the loopback address yet. Dropbox and RevenueCat refuse registration altogether (CIMD, ADR 0297, is their way), Gamma refuses the
loopback addresses too, Figma refuses every registration, Asana has neither registration nor CIMD: those stay as they
were. Meta Ads binds the return address to the workspace's own Meta app, so this changes nothing there.

The product decision is to offer this way to every such vendor, each going live once a real sign-in proves it.

## Decision

1. **The return address.** `http://127.0.0.1:47823/api/app/connectors/oauth/callback`, fixed (authorization servers
   match return addresses exactly; RFC 8252 §7.3's "any port" isn't honoured everywhere). Every new client is
   registered with the https callback, the server's own loopback one (ADR 0265 §5) where it has one, then this address
   in both spellings, `127.0.0.1` and `localhost`, so a sign-in through the computer never needs a client registered
   again. A registration refused with all of them (any 4xx: some servers answer an address they won't take with 401,
   403 or 422 rather than RFC 7591's 400) is asked once with the https callback alone, as before; for a sign-in
   through the computer, once more with the two loopback ones alone, which gives a client for the computer only. A
   client an active connection uses is never registered again (refresh tokens); one from before that lacks the address
   can't be signed in this way, which is said as "not approved" (or, for a vendor known to need it, as
   `connector.closed_to_gateways`). Our CIMD document (ADR 0297) keeps the https callback alone: a public client whose
   hosted document lists a loopback address lets any local program start a sign-in that shows our name.
2. **Which sign-ins.** A preset marked `returnsToComputer` (`true`, or `"localhost"` where a vendor takes only that
   spelling), by its server's host (`computerReturn`, so an address typed for it counts), a sign-in the person asked
   to take this way (`viaComputer`, from "Conectar pelo computador"), and any sign-in whose client lists no https
   callback. A vendor that lists the AI apps it lets in (`closedToGateways`: HeyGen, by its server's or its sign-in's
   host) is said as `connector.closed_to_gateways` up front, and goes through the computer only when the person asks. An admin's own app (`provided_by_person`) always returns where
   they registered it. No automated probe of a vendor's pages decides it.
3. **The start.** `beginMcpOAuth` stores the loopback address as the state's `redirect_uri` (the code is traded with
   it), answers `via: "computer"` and `pendingId` (the state's row), and publishes `connector.relay.arm` with
   `stateHash` (the state's SHA-256, as the server stores it; never the state) on the person's own topic. A web page's
   sign-in lands, in the tab it opened, on `/conectado`, a page that only says how it ended; the page that started it
   stays open. The phone's (`app:`), the desktop window's (`desktop:`) and a connect page's (`view:`) keep their own
   returns.
4. **The person's topic.** `personTopic(userId)` reaches every socket the person has open, whichever workspace it is
   for, so a desktop window showing another workspace still hears the arm. Every relay event goes there.
5. **The desktop app** (`oauth_relay.rs`). On `connector.relay.arm` its window asks `this_mac` `relayArm`; the app
   listens on `127.0.0.1:47823` and `[::1]:47823` while any sign-in is armed, then lets the port go. Another program on
   either is `busy` (a browser that resolves `localhost` to `::1` first would send it there); only a system without
   IPv6 listens on 127.0.0.1 alone. It keeps
   state hash → the window's own server origin (never anything in a request), each for 10 minutes and used once. A
   request whose `state` doesn't hash to one armed here gets a 404 whose one line, in the browser's language, says to
   paste the page's address in agentes.chat, and changes nothing: another program that binds the port first, or a page
   that sends someone here, gets nothing forwarded. A matching one is a 302 to that origin's callback with only
   `state`, `code`, `iss`, `error` and `error_description`, each bounded (200, 2000, 2000, 100, 300). Each connection
   has its own thread, at most 16 at once (more are closed unread), and 5 seconds for its whole request head (a
   browser's speculative connection sends nothing; a client that drips bytes is cut off too); the request line is
   capped at 8 KB, and every answer says `Connection: close`, `Cache-Control: no-store` and `Referrer-Policy:
   no-referrer`. The window then posts `relay-ready` with this computer's name (at most 64 UTF-16 units, else the
   system's kind) and the app's id for this run, or `busy` when another program holds the port; the server checks the
   sign-in is the caller's and publishes `connector.relay.ready`. The site knows the app does this by `connectorRelay` in
   `window.__agentesDesktop`; older apps say nothing and are never asked.
6. **The callback** is unchanged for these returns: RFC 9207 `iss` is checked as for any MCP sign-in (ADR 0297 §6),
   the state is single use, bound to its person and 10 minutes old at most. A sign-in it hands on to the desktop
   window (`desktop:`) or a connect page (`view:`) carries `iss` with it, and `oauth/complete` and
   `view/connect/complete` check it again for every sign-in through the computer, so a pasted address that leaves `iss`
   out can't skip the check. It also publishes `connector.relay.done`
   (the connection and outcome, or the `connector_error` reason) for a sign-in through the computer, so the dialog
   that waits closes, or stops waiting and says why.
7. **Pasting the address.** When no app caught the return, the page the vendor sent the person to doesn't load; its
   address carries the state and code. The web dialog and the connect page take it (`parseRelayReturn`: only this
   computer's return address, in either spelling) and send `state`, `code` and `iss` to `oauth/complete` (or
   `view/connect/complete`), which now takes a sign-in through the computer for its own person only (anyone else's
   reads as not found) and checks the `iss` it brings. What was pasted is never logged, kept or said back.
8. **Another device.** "Open on {{device}}" (the web on another computer, the phone) posts `relay-open` with the
   sign-in's page and the app's id. The server checks the sign-in is the caller's, in that workspace and still
   waiting, and that the page is its own (its state's hash, at its client's authorization endpoint), moves its return
   to the desktop window (`desktop:/org/<id>/connectors`, since that computer's browser has no session of ours) and
   publishes `connector.relay.open`; the app whose id it names arms and opens the page in its computer's browser, after
   checking the page carries the armed state. With its port taken it opens nothing (the return would go to the
   program that holds it) and answers `busy` through `relay-ready`, so the screen that asked says so and takes the
   pasted address. The phone, with no app answering, offers the link to the service in
   agentes.chat on the web, to copy or share.
9. **The screens.** Every entry point hands such a sign-in to the same flow: the connect dialog in all its modes (the
   straight one opens the dialog instead of leaving), presets, catalog connectors signing in with the server's own MCP
   OAuth, Reconectar, chat connect cards, the outside chat's connect page and the phone. Each state has its cause and
   one way on: the app ready on a named computer (never "this computer": the app that answered may be elsewhere), no
   app answering (open it, or download it, or Check again; coming back to the page asks again, through `relay-arm`,
   for an app opened since; the paste field is open), an app in the window from before this way (update it), no app
   for this system (paste first), the port taken (paste, said per computer beside the one that is ready), the vendor
   saying no or the sign-in expiring (start again, on the phone too), and "It didn't work" (the not-approved panel,
   with an admin's own app; never this way again). Where an app is ready on a named computer, "Open on {{device}}"
   comes first and this browser's way is "Continue in this browser", said to work only where an app runs. The connect
   page opens the vendor in a new tab after saying its last page may not load and to paste its address there. Back
   from a server's own page without connecting (Back from its error page; a sign-in the server said ended, connected
   or refused, isn't), one notice offers to connect through the computer; not for Composio's way. A server that
   refused our registration offers it too. The phone's link for a server by its address opens the web's connect
   dialog with that address (`?address=`).
10. **The presets.** Canva, Intercom (US and EU), Square, Vercel, Mercado Pago and Semrush are `returnsToComputer` and
    keep "Em breve" until a real sign-in through the computer (consent, token exchange, a tool call) passes for each;
    then each loses it in its own change. Where this server has Composio and a toolkit for the service, Composio's own
    app goes first, since it needs no app on a computer (as `ownAppOnly`). Figma is marked too and stays "Em breve":
    its registration refuses every return address. HeyGen stays out of the automatic way for the same reason.

## Consequences

- **Vendor terms.** The loopback return reaches a hosted service through an app on the person's computer, and the
  tokens live on our server, used by agents. A vendor may decide this isn't a client it lets in and revoke it; the
  message `connector.closed_to_gateways` stays for a vendor that lists the AI apps it lets in, and for one that takes
  neither address.
- **Consent phishing on the paste path.** Someone can start a sign-in in their own workspace, send its page to a
  victim and ask for "the address you ended on", then paste it under their own session: the victim's account would be
  connected to their workspace. On the https path that code is burned instead (the victim's browser reaches our
  callback as the wrong person). Every new client is registered with the loopback addresses and anyone can ask for
  this way for any server, so this covers every vendor that takes a loopback registration, not only the presets. The
  extra risk is small: an attacker can register a loopback client of their own at those vendors anyway. Not
  technically fixable; the paste field says to paste only a sign-in you started yourself.
- **Port squatting and local malware.** A program that binds the port first sees the state and code but can't trade
  the code (no verifier, and the state is bound to its person); it can show its own page or drop the return, which
  the paste path covers. Every loopback client is a public client, so local malware could start a sign-in under our
  client id; that is true of every native app's client.
- **Shared computers.** Another account on the same computer can bind the port too; the state-hash filter means it
  receives nothing the app would forward. On Windows the app's listener doesn't set `SO_EXCLUSIVEADDRUSE` (Rust's
  standard listener doesn't), so a program of the same user can bind on top of it and take returns while the app
  still says ready; that is the port-squatting case above, which the paste path covers.
- **Self-hosts.** Works with any `PUBLIC_URL`, plain http on a private network included: the app forwards to the
  window's own origin. A vendor that lists clients by address knows the loopback one for everyone, so self-hosts get
  in too.
- **The window's server.** A return through `relay-open` finishes in the desktop window showing that server; a window
  that moved to another server meanwhile hands the link to that one, which doesn't know the sign-in and says it expired.
- **Fixed port.** Another program on 47823 makes the app say so; the paste path covers it.
- **Older apps.** A desktop app without `connectorRelay` is never asked; in its own window the dialog says to update it.
  A phone build from before this sees a sign-in through the computer as an ordinary one and opens the vendor, which
  returns to a `127.0.0.1` address that doesn't load on the phone, while the person's desktop apps listen for nothing
  (no version gates). The phone release with this ships before or with the server.

## Considered

- **An in-app web view** that catches the return: Google sign-in refuses embedded web views, and the person's own
  sessions and password manager aren't there.
- **A preflight request to the vendor's authorize page** to detect a refused https return: misses checks made in the
  vendor's page and sends automated requests to vendors (ADR 0297). The preset flag and the person's "Conectar pelo
  computador" decide instead.
- **The loopback address in our CIMD document**: see Decision 1.
