export interface BatchOptions {
  /** Max concurrent in-flight operations. Default 8. */
  concurrency?: number;
  signal?: AbortSignal;
}

/**
 * Run an async worker across items with bounded concurrency while preserving input order.
 */
export async function batch<TItem, TOut>(
  items: readonly TItem[],
  worker: (item: TItem, index: number) => Promise<TOut>,
  options: BatchOptions = {}
): Promise<TOut[]> {
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
  const results = new Array<TOut>(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (true) {
      if (options.signal?.aborted) {
        throw options.signal.reason ?? new Error('Aborted');
      }
      const i = nextIndex++;
      if (i >= items.length) return;
      results[i] = await worker(items[i] as TItem, i);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}
