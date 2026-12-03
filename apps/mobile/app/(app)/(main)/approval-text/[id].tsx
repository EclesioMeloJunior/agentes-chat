import { useLocalSearchParams } from "expo-router";
import { ApprovalTextScreen } from "@/features/approvals/RequestScreens";

/** The whole text a request will write, pushed from its screen ("See the whole text"). */
export default function ApprovalTextRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApprovalTextScreen id={id ?? ""} />;
}
