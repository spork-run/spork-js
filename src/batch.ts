export interface BatchOptions {
  /** Max concurrent in-flight operations. Default 8. */
  concurrency?: number;
  signal?: AbortSignal;
}

/**
 * Run an async worker across items with bounded concurrency while preserving input order.
 * Stops pulling new items immediately if any worker throws or the caller signal aborts.
 */
export async function batch<TItem, TOut>(
  items: readonly TItem[],
  worker: (item: TItem, index: number) => Promise<TOut>,
  options: BatchOptions = {}
): Promise<TOut[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
  const results = new Array<TOut>(items.length);
  let nextIndex = 0;
  let failed = false;
  let firstError: unknown = null;

  const runWorker = async (): Promise<void> => {
    while (!failed) {
      if (options.signal?.aborted) {
        if (!failed) {
          failed = true;
          firstError = options.signal.reason ?? new Error('Aborted');
        }
        return;
      }
      const i = nextIndex++;
      if (i >= items.length) return;
      try {
        results[i] = await worker(items[i] as TItem, i);
      } catch (err) {
        if (!failed) {
          failed = true;
          firstError = err;
        }
        return;
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
  await Promise.all(workers);
  if (failed) throw firstError;
  return results;
}

/**
 * Run an async worker across items with bounded concurrency, preserving every item's
 * fulfilled value or rejection reason so a single failure never discards paid results.
 */
export async function batchSettled<TItem, TOut>(
  items: readonly TItem[],
  worker: (item: TItem, index: number) => Promise<TOut>,
  options: BatchOptions = {}
): Promise<PromiseSettledResult<TOut>[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
  const results = new Array<PromiseSettledResult<TOut>>(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (true) {
      const i = nextIndex++;
      if (i >= items.length) return;
      if (options.signal?.aborted) {
        results[i] = { status: 'rejected', reason: options.signal.reason ?? new Error('Aborted') };
        continue;
      }
      try {
        const value = await worker(items[i] as TItem, i);
        results[i] = { status: 'fulfilled', value };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}
