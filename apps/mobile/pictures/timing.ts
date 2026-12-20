/**
 * Simulator log streaming can skip lines under load, including the end of a walk. Keep the JS
 * measurements in memory until the last measured step, then write them in one go. The two-opening
 * recording stops early so it doesn't include the sheet tour. Other launches collect nothing.
 */
export function timingReport(target: unknown, save: (report: string) => void) {
  if (target !== "tour.done" && target !== "tour.back2") return;
  const lines: string[] = [];
  const end = `[perf] ${target} `;
  let finished = false;
  return (line: unknown) => {
    if (finished || typeof line !== "string" || !line.startsWith("[perf] ")) return;
    lines.push(line);
    if (!line.startsWith(end)) return;
    finished = true;
    save(`${lines.join("\n")}\n`);
  };
}
