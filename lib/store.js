"use strict";
// Small persistent store. Uses Upstash Redis (free, for hosting) when configured, else a local JSON file.

const fs = require("node:fs");
const path = require("node:path");

const empty = () => ({ alerts: [], history: {}, cache: {}, usage: { day: "", count: 0 } });

function createStore(env = process.env) {
  const file = path.resolve(env.DATA_FILE || path.join(__dirname, "..", "data", "db.json"));
  const remote = env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN;
  let db = empty();
  let timer = null;
  let writing = Promise.resolve();

  async function redis(command) {
    const res = await fetch(env.UPSTASH_REDIS_REST_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + env.UPSTASH_REDIS_REST_TOKEN },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error("Database request failed: " + res.status);
    return (await res.json()).result;
  }

  async function write() {
    if (remote) {
      // The search cache is large and can be rebuilt, so it stays in memory.
      await redis(["SET", "bestdeals:db", JSON.stringify({ ...db, cache: {} })]);
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(db));
    fs.renameSync(file + ".tmp", file);
  }

  return {
    get data() { return db; },
    async load() {
      let text = null;
      if (remote) text = await redis(["GET", "bestdeals:db"]);
      else if (fs.existsSync(file)) text = fs.readFileSync(file, "utf8");
      if (text) db = { ...empty(), ...JSON.parse(text) };
    },
    save() {
      clearTimeout(timer);
      timer = setTimeout(() => this.flush(), 300);
      timer.unref?.();
    },
    flush() {
      clearTimeout(timer);
      writing = writing.then(write).catch((e) => console.error("Save failed:", e.message));
      return writing;
    }
  };
}

module.exports = { createStore };
