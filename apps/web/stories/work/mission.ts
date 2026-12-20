import type { ApiClient, MachineTask, Mission } from "@agenteschat/client";
import type { FakeState } from "../../test/fake-api";
import { ADA_ID, ENG_ID, NOW, ORG_ID } from "../app";
import { said } from "../chat/said";

/** The mission's thread: Walter's message in #eng that started it. */
export const MISSION_THREAD = "m-mission";

const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

/** Walter asks Ada for the mobile app in #eng; the thread under it holds her work, and one task refused commands. */
export function missionMessages(s: FakeState) {
  const ada = { type: "agent", id: ADA_ID } as const;
  s.messages.push(
    said(
      MISSION_THREAD,
      { type: "person", id: "u-walter" },
      "@ada build the mobile app: sign-in, home and photos",
      130,
    ),
    said("m-mission-1", ada, "On it. The plan has three items: screens, sign-in, photos.", 125, {
      threadId: MISSION_THREAD,
    }),
    said("m-mission-2", ada, "", 20, {
      threadId: MISSION_THREAD,
      meta: {
        bodyCode: "machine_task_failed",
        bodyParams: { title: "iOS build", seconds: 240, computer: "MacBook" },
        machineTask: {
          id: "t-ios",
          title: "iOS build",
          status: "failed",
          missionId: "mission-app",
          blocked: [
            { tool: "Bash", command: "python3 scripts/icons.py --all" },
            { tool: "Bash", command: "python3 -m pip install pillow" },
            { tool: "Bash", command: "zsh -c 'xcodebuild -scheme App -destination generic/platform=iOS build'" },
            { tool: "Read", command: "~/.ssh/config" },
          ],
        },
      },
    }),
  );
  return s;
}

const session = (id: string, status: MachineTask["status"], title: string, minutes: number): MachineTask => ({
  id,
  agentId: ADA_ID,
  machineId: "machine_1",
  channelId: ENG_ID,
  threadId: MISSION_THREAD,
  missionId: null,
  title,
  executor: "claude",
  status,
  exitCode: status === "failed" ? 1 : status === "done" ? 0 : null,
  seconds: minutes * 60,
  lastLine:
    status === "running"
      ? "Running the tests"
      : status === "failed"
        ? "Signing failed: no certificate for the team"
        : "Done",
  files: status === "done" ? ["app/index.tsx", "app/home.tsx"] : [],
  branch: null,
  cwd: null,
  resumedFromId: null,
  resumedTaskId: null,
  startedAt: ago(minutes + 2),
  endedAt: status === "running" ? null : ago(2),
  lastEventAt: ago(1),
  createdAt: ago(minutes + 2),
});

const MISSION_MD = `# Mobile app

Goal: an app for iPhone and Android with sign-in, a home screen and photo upload.

## Plan
- [x] First screens
- [ ] Sign-in with email
- [ ] Photo upload

## Done so far
- The home screen and its tabs, with the workspace's colours.
`;

/**
 * Ada's mission in #eng's thread `MISSION_THREAD`, started two hours ago: one of three items done, one session running,
 * one done, one failed; João takes part and decides. `patch` changes what every read of it answers.
 */
export async function startMission(api: ApiClient, patch: Partial<Mission> = {}) {
  const made = await api.missions.create(ORG_ID, {
    agentId: ADA_ID,
    goal: "An app for iPhone and Android with sign-in, a home screen and photo upload",
    title: "Mobile app",
    channelId: ENG_ID,
    threadId: MISSION_THREAD,
  });
  await api.missions.control(ORG_ID, made.id, "start");
  await api.missions.setParticipant(ORG_ID, made.id, "u-joao", "decide");
  const live = (m: Mission): Mission => ({
    ...m,
    startedAt: ago(120),
    createdAt: ago(130),
    branch: "mission/mobile-app",
    baseBranch: "main",
    plan: {
      version: 1,
      done: 1,
      total: 3,
      waiting: 0,
      doing: 1,
      items: [
        { id: "i1", title: "First screens", status: "done" },
        { id: "i2", title: "Sign-in with email", status: "doing" },
        { id: "i3", title: "Photo upload", status: "todo" },
      ],
    },
    ...patch,
  });
  const { get, list } = api.missions;
  // Its notice in the thread names it by a fixed id: every read answers this one mission.
  api.missions.get = async (orgId) => live(await get(orgId, made.id));
  api.missions.ofThread = async (orgId) => live(await get(orgId, made.id));
  api.missions.list = async (orgId, query) => {
    const out = await list(orgId, query);
    return { ...out, missions: out.missions.map((m) => (m.id === made.id ? live(m) : m)) };
  };
  const tasks = [
    session("t-signin", "running", "Sign-in with email", 12),
    session("t-screens", "done", "First screens", 35),
    session("t-ios", "failed", "iOS build", 4),
  ].map((x) => ({ ...x, missionId: made.id }));
  api.missions.threadTasks = async () => structuredClone(tasks);
  const files = api.missions.files;
  api.missions.files = async (orgId, missionId) => {
    const out = await files(orgId, missionId);
    return {
      ...out,
      files: out.files.map((f) =>
        f.name === "mission.md" ? { ...f, content: MISSION_MD, updatedAt: ago(15), writtenAt: ago(15) } : f,
      ),
    };
  };
  return made;
}
