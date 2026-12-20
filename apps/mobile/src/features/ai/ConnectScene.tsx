import { WORKSPACE_COMPUTER_KIND } from "@agenteschat/client/lib/computer";
import { planMark, SCENE_PLANS } from "@agenteschat/client/lib/no-ai";
import { rightHandOf, sceneTeam } from "@agenteschat/client/lib/right-hand";
import { teamGround, teamTones } from "@agenteschat/ui/sky/team";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { ComputerPortrait } from "@/computer/ComputerPortrait";
import type { ComputerState, PortraitKind } from "@/computer/cells";
import { Dither } from "@/sky/Dither";
import { ProviderLogo, useTheme } from "@/ui";
import { CoverParallax } from "@/ui/cover";
import { AgentFace } from "../shared/Face";
import { useDirectory } from "../shared/hooks";
import { FocusLive } from "../shared/parts";

const TRAIL = [0, 1, 2];
/** The web's `--on-dark-danger`: a refused key's red, read on the night in either theme. */
const ON_SKY_DANGER = "#ff9a90";

/**
 * What connecting came to, on the sky (the web's, ADR 0160, addendum of 2026-12-13): `day`, it thinks, the day is up
 * and so is the team; `failed`, the provider refused the key, the night stays and the trail breaks in red.
 */
export type SceneEnd = { day?: boolean; failed?: boolean };

/** A few pixels between two of the scene's figures, as on the web's: lit once done, broken in red when refused. */
function Trail({ day = false, failed = false }: SceneEnd) {
  const color = failed ? ON_SKY_DANGER : day ? "#ffffff" : undefined;
  return (
    <View style={styles.trail}>
      {TRAIL.map((n) => (
        <View
          key={n}
          style={[styles.pixel, color ? { backgroundColor: color } : null, failed && n === 1 ? styles.gap : null]}
        />
      ))}
    </View>
  );
}

/**
 * The cover over "Conectar uma IA" (the web's `ConnectScene`): two of the team asleep under the night, the workspace's
 * computer and the AIs' marks, a few pixels between them. Edge to edge and up behind the clear bar, as the agent's
 * sky on its profile: the night lags behind the scroll and stretches on a pull (`CoverParallax`), the scene stays at
 * its foot. Decoration: the screen's words say what it shows. Its night and sleepers hold still while the next page
 * is over it. `day`, `failed`: what connecting came to (`SceneEnd`).
 */
export function ConnectScene({
  y,
  height,
  day = false,
  failed = false,
}: { y: SharedValue<number>; height: number } & SceneEnd) {
  const { colors: c } = useTheme();
  const agents = useDirectory().agents;
  const lead = rightHandOf(agents);
  const team = sceneTeam(agents, lead).slice(0, 2);
  const trail = <Trail day={day} failed={failed} />;
  return (
    <FocusLive>
      <View style={{ height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <CoverParallax y={y} style={StyleSheet.absoluteFill}>
          <Dither kind="sky" tones={teamTones(day ? 1 : 0, c.raised)} pixel={4} style={StyleSheet.absoluteFill} />
        </CoverParallax>
        <View style={styles.row}>
          <View style={styles.cast}>
            {team.map((a) => (
              <AgentFace
                key={a.id}
                agentId={a.id}
                size={a.id === lead?.id ? 56 : 42}
                mode={day ? "idle" : "sleep"}
                expression={day ? "happy" : undefined}
                framed={false}
                ground={teamGround(day ? 1 : 0)}
              />
            ))}
          </View>
          {team.length > 0 ? trail : null}
          <ComputerPortrait kind={WORKSPACE_COMPUTER_KIND} state={day ? "online" : "paused"} />
          {trail}
          <View style={styles.marks}>
            {SCENE_PLANS.map((plan, i) => (
              <View key={plan} style={[styles.plate, { backgroundColor: c.raised }, i > 0 ? styles.over : null]}>
                <ProviderLogo id={planMark(plan)} size="sm" />
              </View>
            ))}
          </View>
        </View>
      </View>
    </FocusLive>
  );
}

/**
 * The cover over one agent's own step (its plan's sign-in, its API key), as `ConnectScene` draws the team: that agent
 * awake under the night, the computer the account goes on (none for a key, which thinks through the API), then the
 * AI's mark on its plate (`mark`), a few pixels between them. Decoration: the step's words say what it shows. Once it
 * thinks (`day`) it is happy under the day; a refused key (`failed`) puts it back to sleep, the trail broken.
 */
export function AgentScene({
  y,
  height,
  agentId,
  computer,
  mark,
  day = false,
  failed = false,
}: {
  y: SharedValue<number>;
  height: number;
  agentId: string;
  computer?: { kind: PortraitKind; state: ComputerState } | null;
  mark: ReactNode;
} & SceneEnd) {
  const { colors: c } = useTheme();
  return (
    <FocusLive>
      <View style={{ height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <CoverParallax y={y} style={StyleSheet.absoluteFill}>
          <Dither kind="sky" tones={teamTones(day ? 1 : 0, c.raised)} pixel={4} style={StyleSheet.absoluteFill} />
        </CoverParallax>
        <View style={styles.row}>
          <AgentFace
            agentId={agentId}
            size={56}
            mode={failed ? "sleep" : "idle"}
            expression={day ? "happy" : undefined}
            framed={false}
            ground={teamGround(day ? 1 : 0)}
          />
          <Trail day={day} failed={failed} />
          {computer ? (
            <>
              <ComputerPortrait kind={computer.kind} state={computer.state} />
              <Trail day={day} failed={failed} />
            </>
          ) : null}
          <View style={[styles.plate, { backgroundColor: c.raised }, failed ? styles.refused : null]}>{mark}</View>
        </View>
      </View>
    </FocusLive>
  );
}

const styles = StyleSheet.create({
  row: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  cast: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  trail: { flexDirection: "row", gap: 5 },
  pixel: { width: 6, height: 6, backgroundColor: "#ffffff66" },
  // The broken link of a refused key's trail.
  gap: { opacity: 0 },
  refused: { borderWidth: 2, borderColor: ON_SKY_DANGER },
  marks: { flexDirection: "row" },
  plate: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  over: { marginLeft: -8 },
});
