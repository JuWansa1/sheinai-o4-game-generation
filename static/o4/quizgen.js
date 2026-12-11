/* Browser port of app/ai/quizgen.py: themed quiz banks, one sentence in, a quiz out.
 *
 * The quiz engine in play.js is fixed (3 two-pole dimensions -> 8 personas, 6 questions, 4 bars,
 * 8 duo cards); only the content changes per activity. With a key the model writes a bank for the
 * occasion and it is validated against the same structure the page expects. Without one we fall
 * back to the preset shopper-persona bank, re-titled for the occasion, exactly as the server does.
 *
 * One deliberate difference: Python ids a generated bank by sha1 of the sentence, which the browser
 * has no synchronous equivalent for, so this uses an FNV-1a hash. Generated banks only ever live in
 * this browser's localStorage, so the two never need to agree on an id.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;
  var Q = {};
  var PRESET = D.PRESET_BANK;

  function bankError(msg) { var e = new Error(msg); e.bankError = true; return e; }

  Q.themeFor = function (text, event) {
    var s = [event || "", text || ""].filter(function (x) { return x; }).join(" ");
    for (var i = 0; i < D.THEMES.length; i++) {
      var th = D.THEMES[i];
      if (new RegExp(th[0], "i").test(s)) {
        var title = th[1];
        if (title === "大促购物人格测试" && event) title = event + "购物人格测试";
        return { title: title, en: th[2], hook: th[3] };
      }
    }
    var ev = String(event || "").trim();
    return { title: ev ? ev + "穿搭人格测试" : "穿搭人格测试", en: "style type",
             hook: "6 道情景题测出你的穿搭人格，拿到角色卡再开盒盒" };
  };

  Q.bankIdFor = function (text) {
    var s = String(text || ""), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    var hex = ("0000000" + h.toString(16)).slice(-8);
    return "gen_" + hex + ("0" + (s.length % 256).toString(16)).slice(-2);
  };

  function bi(x, what, limit) {
    limit = limit || 160;
    if (x === null || typeof x !== "object" || Array.isArray(x)) throw bankError(what + " needs en and zh");
    var out = {};
    ["en", "zh"].forEach(function (k) {
      var v = x[k];
      if (typeof v !== "string" || !v.trim()) throw bankError(what + "." + k + " missing");
      out[k] = v.trim().slice(0, limit);
    });
    return out;
  }

  function itemPool() {
    var pool = [];
    [PRESET, "bf_redflags_v1"].forEach(function (name) {
      var b = (window.O4_DATA.banks || {})[name];
      if (!b || !b.personas) return;
      Object.keys(b.personas).forEach(function (k) {
        var it = JSON.parse(JSON.stringify(b.personas[k].item || {}));
        delete it.url;   // never link real product pages
        if (it.id && !pool.some(function (x) { return x.id === it.id; })) pool.push(it);
      });
    });
    return pool;
  }

  /* Turn the model's JSON into the bank format play.js reads, or throw a bank error. */
  Q.normalize = function (raw, bankId) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw bankError("not an object");
    var dims = raw.dimensions;
    if (!Array.isArray(dims) || dims.length !== 3) throw bankError("need exactly 3 dimensions");
    var dimensions = {}, keymap = {}, order = [];
    dims.forEach(function (d, i) {
      d = d || {};
      var k = String(d.key || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20) || ("d" + i);
      if (dimensions[k]) k = k + i;
      var en = d.en, zh = d.zh, codes = d.codes;
      if (!(Array.isArray(en) && Array.isArray(zh) && en.length === 2 && zh.length === 2)) {
        throw bankError("dimension " + k + " needs two poles");
      }
      codes = Array.isArray(codes) ? codes.map(function (c) { return String(c).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12); }) : [];
      if (codes.length !== 2 || !codes[0] || !codes[1] || codes[0] === codes[1]) codes = [k + "_a", k + "_b"];
      dimensions[k] = { en: en.map(function (x) { return String(x).slice(0, 24); }),
                        zh: zh.map(function (x) { return String(x).slice(0, 12); }), codes: codes };
      keymap[String(d.key)] = k;
      order.push(k);
    });
    dimensions[order[0]].tie = "last";

    var qs = raw.questions;
    if (!Array.isArray(qs) || qs.length !== 6) throw bankError("need exactly 6 questions");
    var questions = [], used = {};
    order.forEach(function (k) { used[k] = 0; });
    qs.forEach(function (q, i) {
      q = q || {};
      var opts = q.options;
      if (!Array.isArray(opts) || opts.length !== 2) throw bankError("question " + (i + 1) + " needs 2 options");
      var dk = keymap[String(opts[0].dim)] || String(opts[0].dim);
      if (!dimensions[dk]) throw bankError("question " + (i + 1) + " uses an unknown dimension");
      used[dk] += 1;
      var outOpts = opts.map(function (o) {
        var pole = [1, "1", "B", "b"].indexOf(o.pole) >= 0 ? 1 : 0;
        var scores = {};
        scores[dk] = pole === 0 ? -2 : 2;
        return { emoji: String(o.emoji || "•").slice(0, 4), text: bi(o.text, "option"),
                 scores: scores, reaction: bi(o.reaction, "reaction", 80) };
      });
      if (outOpts[0].scores[dk] === outOpts[1].scores[dk]) outOpts[1].scores[dk] = -outOpts[0].scores[dk];
      questions.push({ id: "q" + (i + 1), emoji: String(q.emoji || "✨").slice(0, 4),
                       text: bi(q.text, "question"), options: outOpts });
    });
    if (order.some(function (k) { return used[k] === 0; })) throw bankError("every dimension needs at least one question");

    var ps = raw.personas;
    if (!Array.isArray(ps) || ps.length !== 8) throw bankError("need exactly 8 personas");
    var pool = itemPool(), personas = {}, seen = {};
    ps.forEach(function (p, i) {
      p = p || {};
      var poles = p.poles;
      if (!(Array.isArray(poles) && poles.length === 3 && poles.every(function (x) { return x === 0 || x === 1; }))) {
        throw bankError("persona " + (i + 1) + " needs poles like [0,1,0]");
      }
      var sig = poles.join("");
      if (seen[sig]) throw bankError("two personas share the same poles");
      seen[sig] = 1;
      var name = bi(p.name, "persona name", 40);
      var code = [0, 1, 2].map(function (j) { return dimensions[order[j]].codes[poles[j]]; });
      var key = name.en.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || ("p" + i);
      if (personas[key]) key = key + "_" + i;
      personas[key] = { code: code, emoji: String(p.emoji || "✨").slice(0, 4),
                        color: D.BANK_COLORS[i % D.BANK_COLORS.length], name: name,
                        praise: bi(p.praise, "praise"), roast: bi(p.roast, "roast") };
      if (pool.length) personas[key].item = pool[i % pool.length];
    });

    var attributes = [];
    (raw.attributes || []).slice(0, 4).forEach(function (a, i) {
      a = a || {};
      var dk = keymap[String(a.dim)] || String(a.dim);
      if (!dimensions[dk]) return;
      var w = {};
      w[dk] = [-1, "-1"].indexOf(a.sign) >= 0 ? -1 : 1;
      attributes.push({ key: "a" + i, label: bi(a.label, "attribute", 16), weights: w });
    });
    if (attributes.length < 3) {
      attributes = order.map(function (k, i) {
        var w = {};
        w[k] = 1;
        return { key: "a" + i, label: { en: dimensions[k].en[1], zh: dimensions[k].zh[1] }, weights: w };
      });
    }

    var rel = raw.relations || {}, relations = {};
    D.REL_KEYS.forEach(function (k) {
      var r = rel[k];
      if (r === null || typeof r !== "object" || Array.isArray(r)) throw bankError("relation " + k + " missing");
      relations[k] = { emoji: String(r.emoji || "✨").slice(0, 4), name: bi(r.name, "relation name", 24),
                       line: bi(r.line, "relation line", 100) };
    });

    return { id: bankId, generated: true, title: bi(raw.title, "title", 40), theme: String(raw.theme || "").slice(0, 240),
             note: "AI-generated for this activity; structure checked by static/o4/quizgen.js; products are fictional samples.",
             dimensions: dimensions, attributes: attributes,
             relations_note: "Key = same (S) / different (D) on each dimension, in the order of `dimensions`.",
             relations: relations, questions: questions, personas: personas, ui: D.GENERIC_UI };
  };

  /* No AI: the preset shopper-persona bank, re-titled for the occasion (content unchanged). */
  Q.fallback = function (text, event, bankId) {
    var b = JSON.parse(JSON.stringify((window.O4_DATA.banks || {})[PRESET] || {}));
    var th = Q.themeFor(text, event);
    Object.keys(b.personas || {}).forEach(function (k) { if (b.personas[k].item) delete b.personas[k].item.url; });
    b.id = bankId;
    b.generated = false;
    b.title = { zh: th.title, en: th.en.replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + " Quiz" };
    b.theme = "Preset shopper-persona questions (rules mode, no AI), re-titled for: " + th.en;
    b.note = "Rules mode: preset bank re-titled for this activity; with an API key the questions are written for the occasion.";
    return b;
  };

  /* Two attempts, the second told what was wrong. Rejects with AIUnavailable so the pipeline
     falls back to the preset bank instead of failing the request. */
  Q.generate = function (text, event, calls) {
    var bid = Q.bankIdFor(text), th = Q.themeFor(text, event);
    var user = "Operator request: " + text + "\nOccasion: " + (event || "not stated") +
               "\nSuggested theme: " + th.title + " (" + th.en + ")";
    var err = null;

    function attempt(n) {
      var msg = user + (err ? "\n\nYour previous answer was rejected: " + err + ". Fix it and output the full JSON again." : "");
      return O4.llm.jsonCall(O4.llm.systems.BANK, msg, "quiz_bank", calls).then(function (raw) {
        try { return Q.normalize(raw, bid); }
        catch (e) {
          if (!e.bankError) throw e;
          err = e.message;
          if (n >= 2) throw O4.llm.AIUnavailable("bank generation failed: " + err);
          return attempt(n + 1);
        }
      }, function (e) {
        if (O4.llm.isBadJson(e) && n < 2) { err = e.message; return attempt(n + 1); }
        throw e;
      });
    }
    return attempt(1);
  };

  O4.quizgen = Q;
})(window.O4 = window.O4 || {});
