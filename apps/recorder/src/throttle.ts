/** A fetch that runs one request at a time with a minimum gap, to stay under public RPC limits. */
export function throttledFetch(minGapMs: number, base: typeof fetch = fetch): typeof fetch {
  let chain: Promise<unknown> = Promise.resolve();
  let last = 0;
  return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const run = async () => {
      const wait = last + minGapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      return base(input, init);
    };
    const p = chain.then(run, run);
    chain = p.catch(() => undefined);
    return p;
  }) as typeof fetch;
}
