/**
 * Runs the browser build's ported modules (docs/o4/*.js) under Node, so the Python
 * pipeline and the JS pipeline can be compared on the same inputs.
 *
 * Not used by the site itself -- only by tools/test_static_parity.py.
 * Reads a JSON array of cases on stdin, writes a JSON array of results on stdout:
 *
 *   {"op": "extract", "text": "..."}
 *   {"op": "create",  "text": "...", "currency": "USD", "locale": null, "slots": {...}}
 *   {"op": "modify",  "base": {config}, "text": "..."}
 *   {"op": "reuse",   "base": {config}, "text": "..."}
 *   {"op": "engine",  "config": {config}, "script": [["draw", "u1", "r1", "<iso>"], ["me", "u1", "<iso>"], ...]}
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, "docs");
const FILES = ["data.js", "o4/sites.js", "o4/configkit.js", "o4/engine.js", "o4/offline.js", "o4/llm.js",
               "o4/quizgen.js", "o4/store.js", "o4/pipeline.js"];

for (const f of FILES) {
  const p = path.join(OUT, f);
  if (!fs.existsSync(p)) {
    console.error("missing " + p + " -- run tools/build_static.py first");
    process.exit(2);
  }
}

globalThis.window = globalThis;          // the modules hang everything off window
const mem = new Map();                   // stand-in for the browser's localStorage
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => void mem.set(k, String(v)),
  removeItem: (k) => void mem.delete(k),
};
for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(OUT, f), "utf8"), { filename: f });

const O4 = globalThis.O4;
const cases = JSON.parse(fs.readFileSync(0, "utf8"));
const out = [];
for (const c of cases) {
  let r;
  if (c.op === "extract") r = O4.offline.extract(c.text);
  else if (c.op === "create") r = await O4.pipeline.create(c.text, { currency: c.currency, locale: c.locale, slots: c.slots, budget: c.budget });
  else if (c.op === "modify") r = await O4.pipeline.modify(c.base, c.text, { live: !!c.live });
  else if (c.op === "reuse") r = await O4.pipeline.reuse(c.base, c.text);
  else if (c.op === "engine") r = engine(c.config, c.script);
  else throw new Error("unknown op " + c.op);
  out.push(r);
}
process.stdout.write(JSON.stringify(out));

/** Replays a scripted scenario against the browser prize engine. */
function engine(config, script) {
  const rt = O4.engine.reset(config, true);
  const log = [];
  for (const step of script) {
    const [kind, ...args] = step;
    if (kind === "draw") {
      const [uid, rid, at] = args;
      const [status, body] = rt.draw(uid, rid, new Date(at));
      log.push({ step: kind, status, body });
    } else if (kind === "me") {
      log.push({ step: kind, body: rt.me(args[0], new Date(args[1])) });
    } else if (kind === "bonus") {
      const [uid, bkind, at] = args;
      const [granted, remaining] = rt.grantBonus(uid, bkind, new Date(at));
      log.push({ step: kind, body: { granted, remaining } });
    } else if (kind === "stats") {
      log.push({ step: kind, body: rt.stats() });
    } else if (kind === "window") {
      log.push({ step: kind, body: rt.windowStatus(new Date(args[0])) });
    } else throw new Error("unknown engine step " + kind);
  }
  return log;
}
