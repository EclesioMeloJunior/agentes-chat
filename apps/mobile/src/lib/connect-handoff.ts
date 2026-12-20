/**
 * Switching servers remounts the providers and the connect screen under them. Let that screen
 * observe the one sign-in the person already approved, even if it completed during the remount.
 * No credentials are persisted. A different link cannot take or start the existing request.
 */
export function connectHandoff(lifetime: number) {
  type Pending = { server: string; token: string; result: Promise<boolean> };
  let pending: Pending | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    pending = null;
    clearTimeout(timer);
  }
  return {
    start(server: string, token: string, connect: () => Promise<boolean>) {
      clear();
      // Publish before connect can switch the provider tree.
      const result = Promise.resolve().then(connect);
      pending = { server, token, result };
      timer = setTimeout(clear, lifetime);
      return result;
    },
    take(server: string, token: string) {
      if (pending?.server !== server || pending.token !== token) return null;
      const result = pending.result;
      clear();
      return result;
    },
  };
}
