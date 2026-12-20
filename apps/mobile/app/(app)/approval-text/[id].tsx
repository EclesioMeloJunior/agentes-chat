import { useLocalSearchParams } from "expo-router";
import { ApprovalTextScreen } from "@/features/approvals/RequestScreens";

/** The whole of what a request will change, a sheet over the request's own ("See the whole text ›"). */
export default function ApprovalTextRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApprovalTextScreen id={id ?? ""} />;
}
