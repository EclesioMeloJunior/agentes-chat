# 0210. Agents at work in the iPhone's Dynamic Island

- Status: Accepted
- Date: 2026-11-18
- Code: `apps/mobile/src/features/live-activity/*` (the Live Activity, its faces and its registration),
  `packages/engine/src/live-activity.ts` (what the island shows and when it is sent),
  `packages/engine/src/live-activity-channels.ts` (its broadcast channels), `packages/adapters/src/push-apns.ts`
  (the Live Activity push), `apps/server/src/routes/app/push.ts` (the registration). "Live activity" in code: the app's
  "island" is already its in-app notice island (ADR 0071).

## Context

A person asks an agent for something and goes on with their day. While the agent works they had to open the app to
know where it stood. The iPhone has a place for exactly this: a Live Activity, shown in the Dynamic Island and on the
Lock Screen, which the system draws from the app's layout and which a server can update with the app closed.

## Decision

1. **One Live Activity per person, never one per agent.** It shows the agents working on what that person asked
   (their runs, as `authority.ts` tells who is behind one, in every workspace they are in; routines stay out) and
   the requests waiting for them: the waiting rows of their inbox (ADR 0172) for an approval, a question or a secret,
   so a request shows for whoever is notified of it, and marking it done or snoozing it takes it off. Up to three
   agents, a request waiting first, then the most recent. What an agent does is its status line (ADR 0084) when it
   belongs to that run, else "working" or "in line". It says "done" ("Pronto") for a few minutes once nothing is left,
   then the system removes it.
2. **The layout is the app's, in iOS's own components** (`expo-widgets`, Expo's package; `@expo/ui`'s SwiftUI
   views). The faces are PNGs the app writes to the app group's widgets directory (`faces/<agentId>.png`); the
   layout reads them by path. No animation of ours runs there: a face, words and the system's own timer.
   The system's timer takes all the width it is offered, so every timer stands in a box of its own size against the
   trailing edge, and the words keep to the leading edge: the closed island stays as small as the system's others
   (face | camera | time), the open one has the face, the name and where on top with the time across from them and
   what it does under them, and the Lock Screen keeps every agent's time in one column.
3. **The server is the one that knows, and it sends everything.** A job (`live-activity.refresh`, coalesced, by
   person or by run: a run's hooks enqueue its id and the job finds its person) computes what the island shows
   whenever a run of theirs starts, waits, moves on or ends and whenever their inbox changes (`publishCounts`), only
   when some phone on the server registered, and pushes it to Apple with the Live Activity push type (`apns-push-type: liveactivity`, topic
   `<bundle id>.push-type.liveactivity`), straight with `APNS_KEY` or through the push relay, as the other iPhone
   pushes (`PUSH_SENDER`).
   - With no activity on the phone, a **push-to-start** (iOS 17.2+) starts it, with the system's alert the first time.
   - With one, an **update** carries the new content, only when it changed and at most every 5 seconds unless what
     it says turns (a request, done); it goes stale after 30 minutes and is sent again every 20 while still right.
     When nothing is left, a last update says "done" and an **end** with a dismissal date 4 minutes on removes it.
   - Two jobs never send to one phone at once: each takes the device's row by compare-and-set first.
4. **The phone tells the server where to send.** The app registers, per install (`installId`), the push-to-start
   token, the running activity's id and push token, its widgets directory, its bundle id, whether it is a sandbox
   build and its language (`POST /api/app/push/live-activity`); it removes them when the person turns it off
   (`DELETE /api/app/push/live-activity`). A push-started activity's own token reaches the app only when the app runs
   (`expo-widgets` hands it over through the activity's instance), so the app registers its activities every time it
   comes to the foreground and every 15 seconds while it is open, keeping one activity (a second one, from a start
   sent again before the first one's token arrived, ends). Until then the server cannot update that one activity;
   a start goes stale after 10 minutes so the system dims it instead of showing old news as current, and the start is
   sent again only after those 10 minutes. Signing out of a server removes the registration and ends the activities.
5. **The content** is the activity's `name` (`AgentsActivity`) and its `props`, a JSON string (the shape
   `expo-widgets` reads):

   ```ts
   interface IslandProps {
     v: 1;
     /** "working": agents at work; "waiting": a request waits for the person; "done": nothing left. */
     tone: "working" | "waiting" | "done";
     /** The first line: an agent's name, "Iris pede aprovação", "2 trabalhando", "Pronto". */
     headline: string;
     /** What stands at the closed island's end instead of the first agent's timer ("Aprovar?", "Pronto"); null: the timer, also with several at work. */
     trailing: string | null;
     /** Up to three, a request waiting first, then the most recent. */
     agents: {
       id: string;
       name: string;
       /** file:// path of its face in the widgets directory, or null. */
       face: string | null;
       /** What it is doing now, or the request in one line. */
       step: string;
       /** Since when (ms since the epoch): the system's timer counts from it. */
       since: number;
       state: "working" | "waiting" | "done";
       /** "#channel", a DM's name or the workspace. */
       where: string;
     }[];
     /** Agents working beyond the three shown. */
     more: number;
     /** Where a tap goes: agenteschat://island?org=…&channel=…[&thread=…][&message=…]. */
     url: string;
   }
   ```

   The words are the person's language (`locale`), made on the server as the other push texts (`push-messages.ts`).
6. **A switch, on by default:** Você › Notificações › "Agentes na ilha". Off, the app removes its registration and
   ends its activities.

## Consequences

- The iPhone app gains a widget extension (`chat.agentes.app.ExpoWidgetsTarget`, in the app group
  `group.chat.agentes.app`), so it needs a new native build, and the App Store build signs a third target.
- iOS 17.2 or later to start with the app closed; on older versions the island stays off.
- The Live Activity push budget is Apple's: updates are coalesced per person and only sent when what shows changes.
  Through the push relay each token gets 720 an hour, counted in the installation's share.
- A self-hosted server reaches the store's app through the push relay (`POST /api/push-relay/v1/live-activities`); a
  relay that predates it answers 404 and the island stays off there.
- Android has no equivalent here; its ongoing notification is a separate decision.

## Addendum (2026-11-29): a timer past an hour, and an agent paused on its plan

An agent's time read "20:00:" over "40" on the Lock Screen and "20:0…" in the closed island. Two things were wrong.

- **A timer past an hour broke.** Every timer stood in a box as wide as "59:59". Past an hour the system's timer shows
  the hours too, and it wrapped or was cut. The box is now as wide as what the timer shows when the system draws the
  layout (each push), measured from `since`: "59:59" under an hour, "9:59:59" under ten, "99:59:59" past that, in ems
  of the font's digits (all one width). It keeps to one line (`lineLimit(1)`), and a timer that crosses an hour before
  the next push shrinks its figures a little (`minimumScaleFactor`) instead of wrapping.
- **An agent waiting for its plan counted as at work.** That 20-hour timer was a run waiting for its AI plan's window
  to reset: every run the island showed counted as working, from the run's start. A run waiting for its plan's or its
  budget's limit to reset (the limit itself, `plan_limit` or `budget`, or long work paused near one, `usage_pause`,
  ADR 0118) is now `paused` (`pausedOf`, `packages/engine/src/live-activity.ts`), and nothing counts time for it. In
  the open island and on the Lock Screen its line ends with when it runs again, "runs at 9:30 PM":
  the server sends the word (`resumeWord`, `liveActivityResumesAt` in the push words, in the person's language like
  the others) and the phone draws the time itself (a `Text` with the `time` date style), in its own zone and format.
  The time is the wait's reset (`waitingForBrain.resetsAt`, an ISO time) when it is known and still ahead; without
  one there is no time, as the line already says what it waits for ("Esperando o plano"). In the closed island a
  paused first agent shows an hourglass in amber instead of a timer. A wait for a computer, an answer, an approval or
  the AI (an outage) is no pause and shows as before.
- **The content (§5).** `agents[].state` gains `"paused"`, and a paused agent carries `resumesAt` (ms since the epoch,
  or null when unknown). `resumeWord` stands once at the top next to `trailing`, only when an agent shown has a time:
  the word is the same on every line. A paused agent's `since` still orders the agents and never feeds a timer. It
  counts among the agents at work in the headline ("2 trabalhando"), as one waiting for its computer does, and the
  tone stays `working`: alone it is not a "done", and a request waiting for the person still comes first with its
  word. "Done" drops `resumesAt`.
- **Older apps** draw a timer only for `working` and a mark only for `done`, and ignore fields they don't know: a
  paused agent shows its face, its name and its line with nothing at the end, and the closed island nothing beside the
  face.

## Addendum (2026-12-01): the end always reaches the phone, on a broadcast channel

An activity stayed on the Lock Screen with its agent "working" long after the agent was done. The server starts the
activity with a push-to-start, and only that activity's own push token can update or end it. That token reaches the
server only through the app, and the app looked for it only while it was open (on coming to the foreground and every
15 seconds there). So a person who asked from the web or the desktop, or who locked the phone right after asking, left
the server with no way to reach the activity: no "done", no end, until the system removed it 8 hours on. Ten minutes
after the first start, the next work could even start a second activity beside the stuck one.

1. **On iOS 18 and later the activity starts on a broadcast channel of its own.** Right before the start, the server
   opens a channel at Apple (channel management, `POST /1/apps/<bundle id>/channels` on
   `api-manage-broadcast.push.apple.com:2196`, or the sandbox's on 2195, with message storage policy 1 so a phone that
   was away gets the latest), and the push-to-start names it (`input-push-channel`) instead of asking for a token
   (`input-push-token`). Updates, "done" and the end then go as broadcasts to that channel (`POST
   /4/broadcasts/apps/<bundle id>` on the usual APNs hosts, `apns-channel-id`), which need nothing back from the
   phone: they reach the activity with the app suspended, closed or swiped away. Since the server can update it from
   the first moment, a channel's start goes stale after 30 minutes like an update, and is sent again every 20 while
   still right. The app says whether the phone takes this (`broadcast` in its registration, from the system version);
   the device row keeps the activity's channel (`live_activity_devices.channel_id`).
2. **One channel per activity, always closed.** Apple keeps 10,000 channels per app, for the Cloud and every
   installation through the push relay together. `live_activity_channels` records each channel opened with the time it
   is closed (`close_at`): an hour after its activity's end (a phone away for a while still gets the end), at once when
   the start didn't go, when another refresh started the activity first, when the phone hands over an activity of its
   own, signs out or is dropped as the eleventh, and 12 hours after opening at the latest (an activity's 8 hours plus
   its 4 on the Lock Screen), whatever happens to the phone's row. A sweep in the worker (every 5 minutes, in the
   process that sweeps) deletes the due ones at Apple (`DELETE /1/apps/<bundle id>/channels`); one Apple doesn't know
   counts as closed, and a failure that may pass is tried again 15 minutes on. A channel's activity past 8 hours ended
   by itself: it is forgotten, its channel closed, and work still going starts a new one on a new channel. A channel
   Apple answers as unknown is forgotten like an ended activity's token.
3. **A token of its own stays the fallback, and now reaches the server in the background.** On iOS 17.2 to 17.x, or
   when Apple opens no channel (the app's Broadcast capability off, its channels all taken, an outage), the activity
   asks for its own token as before, and the server logs that at most once an hour. iOS wakes the app in the
   background to hand over the token of an activity that a push started, but only an observer of
   `Activity.activityUpdates` hears of that activity, and `expo-widgets` 58.0.29 has none. A patch
   (`patches/expo-widgets@58.0.29.patch`) adds one to its module: it forwards every activity's token, running or
   started later, as the module's `onExpoWidgetsTokenReceived` (`addActivityPushTokenListener`), and the app registers
   it at once, also while in the background. An app the person swiped away may not be woken for it, which the channel
   covers on iOS 18 and later.
4. **Through the push relay.** `POST /api/push-relay/v1/live-activities/channels` opens one at Apple for the
   installation and records it as that installation's; `POST …/live-activities/channels/close` closes it. A broadcast
   to a channel the relay doesn't hold for that installation is answered gone and a start naming one is refused, and
   neither reaches Apple. Each installation opens at most 600 an hour and holds at most 300 at once, and the relay
   closes any of them 12 hours after it opened them, whatever the installation does. A relay from before this answers
   404, and that installation's activities get a token of their own.
5. **For whoever runs the app's APNs key.** Broadcast is a capability of the bundle id, turned on only on Apple's
   developer site (Certificates, Identifiers & Profiles › Identifiers › the app › Push Notifications › Broadcast), not
   from Xcode, and needs no change to the app's entitlements. Turning it off later deletes all of the app's channels at
   Apple. Until it is on, every start falls back to a token (point 3).

- **The app** needs a new build: the registration's `broadcast`, and the patched `expo-widgets`. Older builds register
  without `broadcast` and keep getting a token of their own.

## Addendum (2026-12-07): only for long work nobody is watching

The activity started 1.5 seconds after any run of the person's, a three-second answer included, with the system's
alert, said "done" and ended, and then the answer's own push came. A request waiting started one too, beside its
push. Every exchange lit the phone twice.

1. **Long work starts it.** A push-to-start goes only when a run of the person's has been at work for
   `LIVE_ACTIVITY_START_AFTER_MS` (one minute): not queued, not paused on its plan or budget
   (`liveActivityStartable`). Before that the refresh asks to be run again when the minute is up. A quick answer
   reaches the person as its push alone.
2. **A request alone never starts it.** It already rang as a push (ADR 0071). Once an activity is on, it shows
   requests first, as before.
3. **Not while they are watching.** No start while the person has an app open in any of their workspaces (a realtime
   connection, the same signal that holds pushes, ADR 0071 §7; the phone's socket stops in the background). It is
   looked at again every `LIVE_ACTIVITY_LOOKING_RECHECK_MS` (30 seconds), so leaving the app with work still going
   starts it.
4. **"Done" stays, then the end.** With nothing left, one update says "done" and the end follows
   `LIVE_ACTIVITY_LINGER_MS` (two minutes) later, removing it at once. Work that comes back meanwhile updates the same
   activity, so back-to-back work is one activity with one alert. An app open when "done" would be said, or while it
   shows, ends it at once.
5. **Fewer updates.** Content changes go at most every `LIVE_ACTIVITY_UPDATE_EVERY_MS`, now 15 seconds; a change of
   tone (a request came or went, the work ended) still goes at once.

Consequences: a person with the web or desktop app open on a computer gets no activity on the phone while it is open,
as their pushes already wait for them there. Work made of several short runs handed from agent to agent, each under a
minute, starts none. No change to the app or to the relay.
