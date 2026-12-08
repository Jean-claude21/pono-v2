import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Where a gesture comes from, beyond its channel (088): `chat:<assistant's name>`, `agent` (the
 * agent Pono launched, through its job), `loop:<loop>`. Carried through the request or the cycle so
 * every journal line written inside it says so, without threading it through each call.
 */
const store = new AsyncLocalStorage<string>();

export function withOrigin<T>(origin: string, run: () => T): T {
  return store.run(origin, run);
}

export function currentOrigin(): string | null {
  return store.getStore() ?? null;
}
