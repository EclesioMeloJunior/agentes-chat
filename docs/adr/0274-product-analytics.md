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
  `productAnalytics`, `me`'s `productAnalytics`, `PUT /me/product-analytics`); sender
  `packages/adapters/src/product-analytics.ts` (`createProductAnalyticsSender`: `forward`, `send`); the workspaces'
  events `packages/engine/src/product-events.ts` (`productEvent`, `firstIn`, `sendProductEvents`, job
  `product_analytics.track`); config `packages/config/src/schema.ts` (`ANALYTICS_API_URL`, `ANALYTICS_API_KEY`,
  `ANALYTICS_COOKIE_PREFIX`, `ANALYTICS_COOKIE_DOMAIN`) and `index.ts` (`productAnalyticsOf`); column
  `users.product_analytics` (migration 0401); tests `packages/analytics/test/*`, `apps/mobile/test/screen-path.test.ts`,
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
   queued, `auth-config`'s `productAnalytics` is null, and the apps neither track nor show the switch. The key is the
   server's alone; the apps learn only the cookies' names. Independent of `TELEMETRY`.
6. **On by default for each person, said once, turned off in two places.** `users.product_analytics` is true for every
   account. The onboarding's first step (the workspace's and the member's on the web, the first run's on the phone)
   says it in one line, with Turn off; Settings › Your account (the phone's Account) keeps the switch. Nowhere else: not on the
   sign-in or sign-up pages, not on every step. The switch belongs to the account and holds on every device: turned
   off, the app stops its tracker at once, the route drops their calls, and the job drops what was queued for them.
7. **The workspaces' events go through the outbox, never in a request.** `productEvent` queues after the thing it
   describes (a failure to queue is swallowed); with no collector at boot nothing is queued (`enableProductEvents`).
   `once` keys an event (a member joining a workspace counts once); `first` adds a workspace's first of its kind
   (`first_connector_connected`, `first_skill_added`, …), queued once per workspace through the outbox's dedupe key.
   The job posts them to `ANALYTICS_API_URL` as one JSON batch in the Segment spec's shape (`identify` with e-mail and
   language before a person's first events in this process, then `track`), checks the person's switch when it sends,
   drops a refusal for good (a 4xx other than 408 and 429) and retries anything else.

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
