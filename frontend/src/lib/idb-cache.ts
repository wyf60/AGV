import { createStore, get, set, del, clear, keys } from 'idb-keyval';

const store = createStore('agv-cache', 'query-cache');

export const idbCache = {
  get: <T>(key: string) => get<T>(key, store),
  set: (key: string, val: unknown) => set(key, val, store),
  delete: (key: string) => del(key, store),
  clear: () => clear(store),
  keys: () => keys(store),

  async deleteByPrefix(prefix: string) {
    const allKeys = await keys(store);
    const toDelete = allKeys.filter((k) => typeof k === 'string' && k.startsWith(prefix));
    await Promise.all(toDelete.map((k) => del(k, store)));
  },
};
