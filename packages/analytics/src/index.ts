/**
 * Product analytics' tracker (ADR 0274): one SDK for the web app and the phone app. Each app posts every call to its own
 * server (`POST /api/app/t/<call>`, cookie session), which checks it and forwards it at once to the collector its
 * operator set (`ANALYTICS_API_URL`, at `<url>/t/<call>`). No app talks to anyone else, loads anyone else's code or
 * holds a key.
 *
 * `./protocol` is what both ends share: the calls and their bodies, the events an app may name, the limits the server
 * checks. `./tracker` is the tracker itself, one state machine for both apps, with its two homes: `./web` (cookies or
 * the browser's storage, the tab's visibility) and `./native` (the phone's storage, a queue while it is offline).
 * `./analytics` is what the screens call, before and after the app knew whether it sends anything.
 */

export * from "./analytics";
export * from "./protocol";
export * from "./tracker";
