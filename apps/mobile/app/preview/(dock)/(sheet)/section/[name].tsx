import { useLocalSearchParams } from "expo-router";
import { isSheetSection } from "@/features/dock/logic";
import { PreviewSection } from "@/features/preview/PreviewScreens";
import { LandOn } from "@/ui/navigation";

/** Measuring builds only: a section's first screen in the preview's sheet (`../_layout`), as the app's. */
export default function PreviewSectionRoute() {
  const { name } = useLocalSearchParams<{ name?: string }>();
  return isSheetSection(name) ? <PreviewSection key={name} name={name} /> : <LandOn href="/preview" />;
}
