import { SheetRoot } from "@/features/dock/SectionSheet";
import { PushedLargeTitle } from "@/features/shared/PushedLargeTitle";
import { GroupedList, GroupedRow } from "@/ui";

/**
 * Measuring builds only: the first screen of the stack inside the preview's sheet, as a section sheet's first screen
 * (`SheetRoot`): the sheet's close leading the bar, the bar's "+" on the right.
 */
export default function PreviewSheetRoot() {
  return (
    <SheetRoot>
      <PushedLargeTitle
        title="Conectores"
        grouped
        actions={[{ icon: "plus", sf: "plus", label: "Adicionar", onPress: () => {} }]}
      >
        <GroupedList>
          {Array.from({ length: 14 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows that stand for a list, in order
            <GroupedRow key={i} icon="plug" label={`Serviço ${i + 1}`} chevron onPress={() => {}} />
          ))}
        </GroupedList>
      </PushedLargeTitle>
    </SheetRoot>
  );
}
