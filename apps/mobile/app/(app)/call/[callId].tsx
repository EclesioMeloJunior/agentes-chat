import { useLocalSearchParams } from "expo-router";
import { CallScreen } from "@/features/calls/CallScreen";

/**
 * A call over every screen (ADR 0297): it rings, it is on, or it ended. A ringing call's push opens it here, and its
 * Answer button with `answer=1`: answered as it opens.
 */
export default function CallRoute() {
  const { callId, answer } = useLocalSearchParams<{ callId: string; answer?: string }>();
  return <CallScreen callId={callId ?? ""} answer={answer === "1"} />;
}
