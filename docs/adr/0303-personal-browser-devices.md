# 0303. A browser profile as a personal device

- Status: Proposed
- Date: 2026-12-12
- Builds on ADR 0025 (connected computers), ADR 0040 (the agent's browser), ADR 0110 (shared profiles) and ADR 0250 (who wrote a message)
- Amended by: ADR 0304, addendum of 2026-12-14 (§5: every site is the installation's own, and local origin approval
  only asks for a site the person keeps from the extension in the browser)

## Context

A person wants help with a tab in the browser where they already signed in. Copying the profile would expose
unrelated accounts. Giving the extension a computer token would also give a browser access to operations designed
for a runner. The person may have several browser profiles or use a different device to ask for help.

## Decision

1. Each installation pairs with one workspace as a personal browser. A member with `pair_computers` creates a
   five-minute single-use code in Settings › Devices. The browser exchanges it for its own bearer credential.
   Both secrets are random and only their hashes are stored by the server. A new browser has no agent grants.
   Only its owner can see it, give it agents or disconnect it. Leaving the workspace deletes the browser.
   Deleting an agent revokes its grants and cancels its pending browser actions. A workspace reset
   ([ADR 0201](0201-resetting-a-workspace.md)) keeps the owner's pairing and clears all agent grants and calls.
2. The person asks an authorized agent in their direct conversation in the app. The browser credential gives
   no access to messages, account settings, files, terminals, runners or the model API. The extension handles
   tab sharing, approvals and taking control back. The agent uses `personal_browser` through the Tool Gateway
   with `browser:use`, only on the owner's request in that DM. A routine, a shared channel, another person's
   request or a relayed message cannot borrow the profile. Ordinary `browser_*` tools stay on the agent's computer.
3. One authenticated long poll at a time reports presence. An action has a random id, a two-minute deadline and
   a single transition from pending to offered, then to started after local checks. A rejection can end the
   offer directly. The extension needs fresh server authorization before every action. Cancellation, expiry,
   disconnection, pausing and removing the agent invalidate pending work. An ambiguous failure does not trigger
   automatic replay. The browser may already have acted before a cancellation arrived.
4. Replicas exchange wake-ups by id. The command and reply are sealed separately with a purpose-specific key
   and the workspace, browser, agent, run, call and direction as associated data. The unlogged mailbox holds one
   call per browser. Its row is removed on completion, with the grant or by the expiry sweep. The usual tool
   transcript and audit rules still apply. Text from a page is untrusted. A requested screenshot is a tool image.
5. The extension limits each agent to the tabs the owner shared with it or allowed it to open. The agent's site
   list and local origin approval both apply. Page code is packaged with the extension. There is no remote script
   or general browser protocol command in the contract. The person sees which agent is acting and can take over.
   The sharing gesture authorizes routine actions in that tab, subject to the checks in
   [ADR 0304](0304-browser-autonomy.md).

## Consequences

The browser must be running and able to reach the server. A local install can use a loopback server. Other
connections require HTTPS. The browser keeps the site's login. Content the person authorizes the agent to read
may reach the workspace backend and its configured AI provider. A person who wants to keep a page private
leaves that tab unshared.
