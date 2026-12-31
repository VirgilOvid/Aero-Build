/** Runs jobs one after another. */
export class Mutex {
  jobs = 0;
  tail: Promise<unknown> = Promise.resolve();
  get locked() {
    return this.jobs > 0;
  }
  run<T>(fn: () => Promise<T>): Promise<T> {
    this.jobs++;
    const result = this.tail.then(fn).finally(() => {
      this.jobs--;
    });
    this.tail = result.catch(() => {});
    return result;
  }
}

export function timedOut() {
  const e = new Error("Timed out");
  e.name = "TimeoutError";
  return e;
}

export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), ms);
  });
  return Promise.race([work, expiry]).finally(() => clearTimeout(timer));
}

/** Rejects as soon as the signal aborts, without waiting for the work. */
export function unless<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  const aborted = new Promise<never>((_, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  return Promise.race([work, aborted]);
}
