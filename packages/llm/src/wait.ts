/** ms だけ待つ。止められたら、すぐに投げる */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(function (resolve, reject) {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    function stop(): void {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    }
    const timer = setTimeout(function done() {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
