// mobile/store.ts without a browser. Values are copied, as IndexedDB does.
export function memoryStore() {
  const tables = { rides: new Map(), logs: new Map(), library: new Map() };
  return {
    get: async (table, key) => structuredClone(tables[table].get(key)),
    all: async (table) => structuredClone([...tables[table].values()]),
    keys: async (table) => [...tables[table].keys()].sort(),
    async write(changes) {
      for (const { table, key, value } of structuredClone(changes))
        if (value === undefined) tables[table].delete(key);
        else tables[table].set(key, value);
    },
  };
}
