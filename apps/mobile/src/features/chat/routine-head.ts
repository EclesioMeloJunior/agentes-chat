/** A line of text's size and height (points). */
export interface LineMetrics {
  fontSize: number;
  lineHeight: number;
}

/**
 * The routine's tile at the top of the message it answers (`RoutineHead`): as tall as its name's line and beside it
 * alone, the word under the name starting where the name does. It grows with the text size, as the line does.
 */
export function routineTileSize(name: LineMetrics): number {
  return Math.round(name.lineHeight);
}
