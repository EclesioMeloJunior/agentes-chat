import { Sheet } from "@lodev09/react-native-true-sheet/navigation/expo-router";
import { useMemo } from "react";
import { useRouteSheetOptions } from "@/ui/Sheet";

/** A link straight to a sheet still has the preview's tabs under it, as the app's sheets have its screens. */
export const unstable_settings = { anchor: "(tabs)" };

/**
 * Measuring builds only: the preview's tabs (`(tabs)`) and, presented over them as the app presents its own
 * (`app/(app)/_layout.tsx`: TrueSheet's navigator, full height), a section's sheet with its stack (`(sheet)`), so the
 * pictures show the iPhone's toolbar opening each section where the app opens it. "New" and "Share" come up at the
 * app's heights (`new`, `share`), so their bars are pictured beside a section's, and a section at New's height (`mid`)
 * shows the system's own bar in a sheet that stands in from the screen's sides.
 */
export default function PreviewSheets() {
  const sheet = useRouteSheetOptions();
  const full = useMemo(() => sheet([1]), [sheet]);
  // The app's heights for "New" and "Share" (`app/(app)/_layout.tsx`).
  const o = useMemo(() => ({ newMessage: sheet([0.66, 1]), shareTo: sheet([0.72, 1]) }), [sheet]);
  return (
    <Sheet screenOptions={full}>
      <Sheet.Screen name="(tabs)" />
      <Sheet.Screen name="(sheet)" options={full} />
      <Sheet.Screen name="new" options={o.newMessage} />
      <Sheet.Screen name="share" options={o.shareTo} />
      <Sheet.Screen name="mid" options={o.newMessage} />
    </Sheet>
  );
}
