import { useTrueSheetNavigation } from "@lodev09/react-native-true-sheet/navigation/expo-router";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Platform, ScrollView, type ScrollViewInstance, StyleSheet } from "react-native";
import { SheetLists } from "./Grouped";
import { SHEET_X } from "./rhythm";
import { useRouteSheetScrollable, useSheetBody } from "./Sheet";
import { SheetSurface } from "./SheetSurface";

export interface SheetScreenProps {
  children?: ReactNode;
  /** For a sheet sized to its content (`"auto"`): the sheet ends where the content does on every screen size. */
  fit?: boolean;
  /** Its lists lie plain on the sheet on iOS too (`SheetLists`' `flat`): a sheet that reads as one page. */
  flat?: boolean;
}

/**
 * The content of a route sheet (`useRouteSheetOptions`): the system draws the sheet, its grabber, the drag to dismiss
 * and the dimmed screen behind. This is the scrolling body, the sheet's own scroll view (dragging at its top edge moves
 * the sheet, the keyboard insets it), filling a sheet of fixed heights, or sized to its rows with `fit`; its padding
 * and the room between its blocks are every sheet's (`useSheetBody`), and on Android its lists lie flat on the sheet
 * from edge to edge (`SheetLists`).
 */
export function SheetScreen({ children, fit, flat = false }: SheetScreenProps) {
  const body = useSheetBody();
  const scroll = useRef<ScrollViewInstance>(null);
  useRouteSheetScrollable(scroll);
  const navigation = useTrueSheetNavigation();
  // Android can settle at the height of the skeleton if the data arrives during the opening animation.
  // Remove a single physical pixel from the scroll view's margin once presented to measure the final rows.
  // An extra child here would also add SHEET_GAP and make the whole sheet jump.
  const [measureAgain, setMeasureAgain] = useState(Platform.OS === "android" && fit === true);
  useLayoutEffect(() => {
    if (measureAgain) return navigation.addListener("sheetDidPresent", () => setMeasureAgain(false));
  }, [navigation, measureAgain]);
  return (
    <SheetSurface fit={fit}>
      <ScrollView
        ref={scroll}
        style={!fit ? styles.fill : measureAgain ? styles.opening : undefined}
        keyboardShouldPersistTaps="handled"
        // A sheet with a field (Novo canal, Nova página): a drag down the content puts the keyboard away, as every
        // screen's scroll does.
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={body}
      >
        <SheetLists inset={SHEET_X} flat={flat}>
          {children}
        </SheetLists>
      </ScrollView>
    </SheetSurface>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  opening: { marginBottom: StyleSheet.hairlineWidth },
});
