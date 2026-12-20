/** The picker belongs to the whole app. A second hold must never replace its source or open a second sheet. */
let downloading = false;

/** Report only a slow preparation. Once Files is on screen the person can take as long as they like. */
export async function saveDownload<Copy>(
  prepare: () => Promise<Copy>,
  choose: (copy: Copy) => Promise<boolean>,
  waiting: () => void,
): Promise<boolean> {
  if (downloading) return false;
  downloading = true;
  const timer = setTimeout(waiting, 500);
  try {
    const copy = await prepare();
    clearTimeout(timer);
    return await choose(copy);
  } finally {
    clearTimeout(timer);
    downloading = false;
  }
}
