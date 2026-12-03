/**
 * Writes `next` to the person's clipboard once it comes, the write started now, inside their key's own event: Safari
 * allows no later write. `done` hears the text and whether it is in their clipboard; nothing when none came.
 */
export function copyBack(next: Promise<string>, done: (text: string, written: boolean) => void) {
  const notWritten = () =>
    next.then(
      (text) => done(text, false),
      () => {},
    );
  try {
    const blob = next.then((text) => new Blob([text], { type: "text/plain" }));
    // Rejected when nothing is copied in time, which only fails the write.
    blob.catch(() => {});
    void navigator.clipboard
      .write([new ClipboardItem({ "text/plain": blob })])
      .then(() => next.then((text) => done(text, true)), notWritten);
  } catch {
    void notWritten();
  }
}
