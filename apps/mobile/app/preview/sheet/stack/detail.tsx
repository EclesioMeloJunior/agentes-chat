import { PushedLargeTitle } from "@/features/shared/PushedLargeTitle";
import { GroupedList, GroupedRow } from "@/ui";

/** Measuring builds only: a screen pushed inside the preview's sheet (the system's back in its bar). */
export default function PreviewSheetDetail() {
  return (
    <PushedLargeTitle title="Um serviço" grouped>
      <GroupedList>
        {Array.from({ length: 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows that stand for a list, in order
          <GroupedRow key={i} icon="plug" label={`Ferramenta ${i + 1}`} />
        ))}
      </GroupedList>
    </PushedLargeTitle>
  );
}
