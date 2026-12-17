export function runWhenIdle(tasks: readonly (() => void)[]): () => void {
  let handle: number | null = null;

  function schedule(index: number) {
    handle = null;
    if (index >= tasks.length) return;
    handle = requestIdleCallback(() => {
      tasks[index]();
      schedule(index + 1);
    });
  }

  schedule(0);
  return () => {
    if (handle !== null) cancelIdleCallback(handle);
  };
}

export function runWhenIdleAfter(delayMs: number, task: () => void): () => void {
  let stopTask = () => {};
  const waiting = setTimeout(() => {
    stopTask = runWhenIdle([task]);
  }, delayMs);
  return () => {
    clearTimeout(waiting);
    stopTask();
  };
}

export function nextIdleMoment(): Promise<void> {
  return new Promise((resolve) => requestIdleCallback(() => resolve()));
}
