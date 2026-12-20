# 0274. Product analytics: one tracker of our own in every app, through this server to one collector, with the person's switch

- Status: Accepted
- Date: 2026-12-05
- Code: the tracker `packages/analytics` (`@agenteschat/analytics`): its calls, names and limits `src/protocol.ts`
  (`TRACKER_CALLS`, `ANALYTICS_EVENTS`, `ANALYTICS_STEPS`, `TRACKER_LIMITS`), the state machine `src/tracker.ts`
  (`createTracker`), the browser's `src/web.ts` (`createWebTracker`), the phone's `src/native.ts`
  (`createNativeTracker`), and who it tracks `src/analytics.ts` (`createAnalytics`, `settle`); the apps' call
  `api.account.track` (`packages/client`, `keepalive`) and the switch `useAnalyticsSwitch`; web
  `apps/web/src/lib/analytics/index.ts` and `root.ts` (`useAnalytics`: route templates, loaded only where the server
  collects), the note `pages/onboarding/UsageNote.tsx`, the switch in `components/AccountSettings.tsx`; phone
  `apps/mobile/src/lib/analytics.ts` (`useAnalytics`, the app's storage, `AppState`) and `screen-path.ts`
  (`screenPath`), the note `features/onboarding/UsageNote.tsx`, the switch in `features/me/AccountPage.tsx`; routes
  `apps/server/src/routes/app/tracker.ts` (`POST /api/app/t/{e,ce,i,b,h}`) and `account.ts` (`auth-config`'s
  `analytics`, `me`'s `productAnalytics`, `PUT /me/product-analytics`); sender
  `packages/adapters/src/product-analytics.ts` (`createProductAnalyticsSender`: `forward`, `send`); the workspaces'
  events `packages/engine/src/product-events.ts` (`productEvent`, `firstIn`, `sendProductEvents`, jobs
  `product_analytics.track` and `product_analytics.delete`); config `packages/config/src/schema.ts` (`ANALYTICS_API_URL`, `ANALYTICS_API_KEY`,
  `ANALYTICS_COOKIE_PREFIX`, `ANALYTICS_COOKIE_DOMAIN`) and `index.ts` (`productAnalyticsOf`); column
  `users.product_analytics` and `product_analytics_ask` (migrations 0401, 0406); who is asked first
  `apps/server/src/http/consent-region.ts` (`asksFirst`); tests `packages/analytics/test/*`, `apps/mobile/test/screen-path.test.ts`,
  `packages/adapters/test/product-analytics.test.ts`, `packages/engine/test/product-events.test.ts`,
  `apps/server/test/product-analytics.test.ts`, `packages/config/src/index.test.ts`

## Context

Whoever runs a server (the Cloud first) had no way to see where new people stop in the onboarding, which screens they
use, how long they stay, where they came from, or which first steps (an app connected, a skill added, an AI account, a
computer, a teammate) come before a workspace keeps going. The installation's usage report (ADR 0060 §5, `TELEMETRY`)
answers another question, how many installations run and how big they are, and must stay what it is: counts per
installation, nothing about a person. Product analytics is about people, so it needs its own switch, its own consent
and nothing in common with that report.

Where the events end up is a choice of whoever runs the server, and a self-host must be able to send to its own
collector or to none. A browser that loads someone else's analytics code hands that code the page, its cookies and the
person's clicks, and content blockers cut it off; a phone app that bundles it ships a vendor's code and keys in every
build. A payments integration on the collector's side finds the person by the address they pay with, so the person has
to be known there by their e-mail too.

## Decision

1. **One tracker, ours, the same in every app.** `@agenteschat/analytics` is the whole client: one state machine
   (`createTracker`) run by the web (`createWebTracker`: cookies or the browser's storage, the tab's visibility, clicks)
   and by the phone (`createNativeTracker`: the app's storage, `AppState`, a queue for calls made offline), and one
   facade (`createAnalytics`) that decides from what the app knows (does the server collect, who is signed in, did they
   turn it off) when a tracker runs, when it identifies, and when a new visitor starts (another account, a sign-out).
   It makes five calls: `e` a view (the visitor, the session, the view's id, its path and title, where the visit came
   from, the campaign, the screen and, on the phone, the platform and app version), `ce` an event, `i` the signed-in
   person, `b` a view's duration (1 to 3600 s, with its taps) and `h` a visit coming back. A view waits a moment
   (300 ms the first, 1 s after) so a screen passed through isn't one; events wait for the first view; the session ends
   after half an hour without anything.
2. **The apps tell this server; this server alone tells the collector.** Each call is `POST /api/app/t/<call>` on the
   app's own origin and session (CSRF as any app write, `keepalive` so a closing tab still sends). The route checks it
   (ids, sizes, a path that is a template, an event of the closed list, at most 20 small properties), keeps of a
   referrer its origin and path and of a query its `utm_*`, rate limits by address, and forwards it at once to
   `<ANALYTICS_API_URL>/t/<call>` with `ANALYTICS_API_KEY` as the bearer and the visitor's address and user agent
   (`x-visitor-ip`, `x-visitor-user-agent`: headers of their own, which no proxy on the way rewrites as they do
   `x-forwarded-for`, and which the collector takes from this server alone, by its key), without waiting (`202`). `i` is
   the exception: the server says who is signed in from the session (account id, e-mail, language; never from the app),
   waits for the collector and hands back only a visitor id to keep and whether to start a new session. No app talks to
   the collector or loads any analytics code but this package.
3. **Templates, never addresses.** A view is its route's template (`/org/$orgId/c/$channelId` on the web,
   `/c/[channelId]` on the phone, `screenPath`), with the template as its title: never an id, a name or anything
   anyone wrote. The first run's steps are views of their own (`ANALYTICS_STEPS`), its funnel.
4. **A visit before sign-up joins the account.** The web tracker keeps the visitor (a year), the session, the first
   referrer and the campaign in cookies named `ANALYTICS_COOKIE_PREFIX` on `ANALYTICS_COOKIE_DOMAIN`, so a website on
   that domain whose tracker uses the same names shares its visitor with the app; without a domain (or on a site not
   under it), the browser's own storage, for this site alone.
5. **Off unless the operator names a collector.** `ANALYTICS_API_URL` unset: every call is dropped (`204`), nothing is
   queued, `auth-config`'s `analytics` is null, and the apps neither track nor show the switch. The key is the
   server's alone; the apps learn only the cookies' names. Independent of `TELEMETRY`. Optional, so no `ANALYTICS_*`
   value ever stops the server: one that isn't valid, or set without `ANALYTICS_API_URL`, is left unused and named in
   a warning at start (`unusedAnalyticsSettings`).
6. **On by default for each person, said once, turned off in two places.** `users.product_analytics` is the person's
   choice, null until they make one. The onboarding's first step (the workspace's and the member's on the web, the first run's on the phone)
   says it in one line, with Turn off; Settings › Your account (the phone's Account) keeps the switch. Nowhere else: not on the
   sign-in or sign-up pages, not on every step. The switch belongs to the account and holds on every device: turned
   off, the app stops its tracker at once, the route drops their calls, and the job drops what was queued for them. The
   app also takes the visitor and the session off the device (the shared cookies too, with no new ones in their place),
   so a later visit to the website is a new visitor's, and not theirs.
7. **The workspaces' events go through the outbox, never in a request.** `productEvent` queues after the thing it
   describes (a failure to queue is swallowed); with no collector at boot nothing is queued (`enableProductEvents`).
   `once` keys an event (a member joining a workspace counts once); `first` adds a workspace's first of its kind
   (`first_connector_connected`, `first_skill_added`, …), queued once per workspace through the outbox's dedupe key.
   The job posts them to `ANALYTICS_API_URL` as one JSON batch in the Segment spec's shape (`identify` with e-mail and
   language before a person's first events in this process, then `track`), checks the person's switch when it sends,
   drops a refusal for good (a 4xx other than 408 and 429) and retries anything else.
8. **Where the law asks first, off until a yes.** In the EEA, the UK and Switzerland, and wherever the server can't tell
   the country (`CF-IPCountry` missing or unknown: a server not behind Cloudflare asks everyone), `asksFirst` holds. With
   nobody signed in, no tracker runs and nothing is kept on the device (`auth-config`'s `analytics.asks`). For an
   account with no choice, `me` says `productAnalytics: false` and `productAnalyticsAsk: true`, and the onboarding's line
   is a question (Allow, Don't allow, the privacy policy). The route drops calls by the same rule, whatever the app does.
   A choice wins anywhere. The workspaces' events have no request to place, so the account keeps what its apps last
   said (`product_analytics_ask`, set at sign-up and by `me`; true until known). Turning it on starts the tracker only
   once the server has the choice. The apps decide by a `me` the server answered since they started, never the device's
   snapshot of one (`useAnalyticsPerson`). `auth-config` says it as `analytics`, not the first version's
   `productAnalytics`: phones still on an app from before this rule see no collector, and track nothing.
9. **A browser's own signal.** Do Not Track (`"1"`) or Global Privacy Control: the web tracker never starts, so it sends
   and keeps nothing, whatever the choice. It says nothing about the account, so the workspaces' events follow the choice.
10. **A deleted account leaves the collector.** The transaction that deletes an account for good queues
   `product_analytics.delete`, whatever the person chose: a batch of one call to `ANALYTICS_API_URL`, tried again until
   the collector takes it (a refusal too, unlike the events), for about 30 days, with the same `messageId` each time. The collector deletes the person it knows
   by `userId`, or else by the address, and what it holds about them:

   ```json
   {
     "batch": [
       {
         "type": "delete",
         "messageId": "<uuid>",
         "userId": "<account id>",
         "timestamp": "<ISO 8601, when the account was deleted>",
         "context": { "traits": { "email": "ana@example.com" }, "library": { "name": "agentes.chat-server" } }
       }
     ],
     "sentAt": "<ISO 8601>"
   }
   ```

11. **An extra script, only for people who allow it.** `ANALYTICS_WEB_SCRIPT_URL` (with `ANALYTICS_API_URL`) names a
    script the web app adds to its page (`apps/web/src/lib/analytics/page-script.ts`), for a signed-in person with
    analytics on, once they open a workspace's page. When that changes, the page fires `productanalytics` on `window`
    (`detail.on`). Unset, or not an https address: nothing.

## Consequences

- An installation picks its collector with env vars alone, with no collector's code in the repository or the apps; a
  collector that takes these calls, or a relay of the installation's own in front of any other, is the whole
  integration. The Cloud does the same (ADR 0002).
- A self-host that sets nothing sends nothing.
- The visitor's network address goes to the collector (to place a visit, never stored here); the privacy policy has to
  say that the app records use with the account's e-mail and where it is from, and how to turn it off, before a server
  turns it on.
- The desktop app loads the site (ADR 0036), so it tracks as the web does.
- A call is an HTTP request to this server: lighter than a vendor's script, but one more write per view; the route's
  limit and the views' delays keep it small.

## Addendum 2026-12-08: activation after the onboarding, and the plan under who paid

A workspace's funnel goes on past its first agent: did the agent's welcome go out, did the person answer it, and did an
agent get something done for them with a connected app. Three events, each once per person and workspace (`once`), sent
from where the server already knows it happened, never from an app:

- `welcome_sent`, when the run woken by the person's first delivery (ADR 0264 addendum) posts its reply, in the post's
  transaction; under the person whose delivery it was.
- `welcome_replied`, when that person posts in a DM holding that run's reply, after it and at most 7 days after the
  delivery fired (`WELCOME_REPLY_DAYS`).
- `connector_tool_used`, when the Tool Gateway runs a connected app's tool (a `connector` on its definition: never one of
  the product's own) without an error, in a run a person is behind (`RunAuthority` kind `person`; a routine's or an
  unattended run sends nothing). Its `connector` is the key its usage counts under (ADR 0103), or `custom` for a server
  a workspace named itself, whose host may name a customer.

Each carries the workspace and the agent's id; nothing anyone wrote. A process remembers the runs and people it looked at
(at most 10,000 of each), so a busy run's calls and a person's messages read the database once, not per call.

`plan_started` went under the workspace's first owner, while an admin can buy the plan too: the billing service now says
who paid (`payer` on `PUT /orgs/{orgId}/billing-hold`), and the event goes under them when they are a member, else under
the first owner as before.
