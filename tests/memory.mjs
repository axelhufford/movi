// A small Firestore in memory for the tests, holding what the website asks of it: it
// filters, sorts and cuts like the real one, and counts the documents read.
class Time {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
}
export const at = ms => new Time(ms);

const NOW = Symbol("now"), ID = Symbol("id");
const plain = v => (v instanceof Time ? v.ms : v);
const clone = v => (Array.isArray(v) ? v.map(clone) : v && typeof v === "object" && !(v instanceof Time) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v);

export function memory(start = {}) {
  const docs = new Map(Object.entries(clone(start)));
  const asked = []; // { path, filters, read }, one for each query or document
  const world = { docs, asked, clock: 1_000_000, before: null, beforeCommit: null };
  const stamp = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === NOW ? at(++world.clock) : clone(v)]));
  const refuse = code => { throw Object.assign(new Error(code), { code }); };
  const snapOf = path => {
    const data = clone(docs.get(path));
    return { id: path.split("/").pop(), exists: !!data, ref: doc(path), data: () => data };
  };
  const doc = path => ({
    path, id: path.split("/").pop(),
    collection: name => query(`${path}/${name}`),
    async get() {
      if (world.before) await world.before({ path, filters: {} });
      asked.push({ path, filters: {}, read: 1 });
      return snapOf(path);
    },
    async update(data) { write.update(path, data); },
  });
  function query(path, q = { filters: [], order: null, end: null, most: Infinity }) {
    const more = change => query(path, { ...q, ...change });
    return {
      doc: id => doc(`${path}/${id}`),
      where: (field, op, value) => more({ filters: [...q.filters, [field, op, value]] }),
      orderBy: (field, way = "asc") => more({ order: [field, way === "desc" ? -1 : 1] }),
      endAt: value => more({ end: { value, included: true } }),
      endBefore: value => more({ end: { value, included: false } }),
      limit: most => more({ most }),
      async get() {
        const filters = Object.fromEntries(q.filters.map(([f, , v]) => [f === ID ? "id" : f, v]));
        const find = () => {
          const valueOf = (id, data, field) => plain(field === ID ? id : field.split(".").reduce((o, k) => (o ? o[k] : undefined), data));
          let found = [...docs].filter(([p]) => p.slice(0, p.lastIndexOf("/")) === path).map(([p, data]) => [p.split("/").pop(), data]);
          found = found.filter(([id, data]) => q.filters.every(([f, op, v]) => (op === "in" ? v.includes(valueOf(id, data, f)) : valueOf(id, data, f) === plain(v))));
          if (q.order) {
            const [field, way] = q.order;
            found.sort((a, b) => way * (valueOf(...a, field) - valueOf(...b, field)));
            if (q.end) found = found.filter(d => { const past = way * (valueOf(...d, field) - plain(q.end.value)); return q.end.included ? past <= 0 : past < 0; });
          }
          return found.slice(0, q.most).map(([id]) => snapOf(`${path}/${id}`));
        };
        // `before` can hold an answer up, after it has been worked out, or refuse it.
        const answer = find();
        if (world.before) await world.before({ path, filters });
        asked.push({ path, filters, read: Math.max(1, answer.length) });
        return { docs: answer, size: answer.length, empty: !answer.length };
      },
    };
  }
  const write = {
    set(path, data, merge) { docs.set(path, { ...(merge ? docs.get(path) : {}), ...stamp(data) }); },
    update(path, data) { if (!docs.has(path)) refuse("not-found"); docs.set(path, { ...docs.get(path), ...stamp(data) }); },
    delete(path) { docs.delete(path); },
  };
  // Writes gathered up and made together, or not at all.
  function gather() {
    const list = [];
    return {
      list,
      set: (ref, data, options) => list.push(["set", ref.path, data, !!(options && options.merge)]),
      update: (ref, data) => list.push(["update", ref.path, data]),
      delete: ref => list.push(["delete", ref.path]),
      async commit() {
        if (world.beforeCommit) await world.beforeCommit(list);
        if (list.some(([kind, path]) => kind === "update" && !docs.has(path))) refuse("not-found");
        list.forEach(([kind, ...rest]) => write[kind](...rest));
      },
    };
  }
  world.db = {
    collection: query, collectionGroup: query, batch: gather,
    // Again from the start when something read has changed meanwhile, as Firestore does.
    async runTransaction(work) {
      for (let turn = 0; turn < 5; turn++) {
        const tx = gather(), read = new Map();
        await work({ ...tx, get: async ref => { read.set(ref.path, docs.get(ref.path)); return ref.get(); } });
        if (world.beforeCommit) await world.beforeCommit(tx.list);
        if ([...read].some(([path, data]) => docs.get(path) !== data)) continue;
        if (tx.list.some(([kind, path]) => kind === "update" && !docs.has(path))) refuse("not-found");
        tx.list.forEach(([kind, ...rest]) => write[kind](...rest));
        return;
      }
      refuse("aborted");
    },
  };
  world.firebase = { firestore: { FieldValue: { serverTimestamp: () => NOW }, FieldPath: { documentId: () => ID } } };
  // How many documents were read since the last time this was asked.
  world.reads = (match = () => true) => asked.splice(0).filter(match).reduce((n, a) => n + a.read, 0);
  return world;
}

// A promise to be settled from outside.
export function gate() {
  let open;
  const opened = new Promise(resolve => { open = resolve; });
  return { open, opened };
}
