import { useLocalSearchParams } from "expo-router";
import { ApprovalDetailsScreen } from "@/features/approvals/RequestScreens";

/**
 * A request's details, a sheet over the request's own ("Request details ›"): the values it runs with, where it came
 * from, who may decide and until when, when its agent asks, its run's steps.
 */
export default function ApprovalDetailsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApprovalDetailsScreen id={id ?? ""} />;
}
