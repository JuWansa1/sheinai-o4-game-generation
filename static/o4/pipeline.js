/* Browser port of app/ai/pipeline.py: the one-sentence configuration pipeline.
 *
 * Who does what, unchanged from the server (PRD 3.3):
 *   extract slots ............ AI   (only what the sentence says; everything else null)
 *   block / clarify .......... code (multi-site, probabilities over 100%, contradictions)
 *   defaults + localisation .. code (site table, event calendar; every fill goes into `assumptions`)
 *   copy, tier names, theme .. AI   (re-asked with the exact errors when the copy check fails)
 *   validation ............... code
 *   modify ................... AI proposes a change list, code merges and re-validates
 *   approval / publish ....... code + human, AI not involved
 *
 * The AI steps are promises here (the browser has no blocking HTTP), so create / modify / reuse
 * return promises. Without a key every AI step falls through to offline.js, same as the server.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;
  var P = {};

  function ck() { return O4.ck; }
  function off() { return O4.offline; }
  function clone(x) { return x === undefined ? x : JSON.parse(JSON.stringify(x)); }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function isInt(x) { return isNum(x) && x % 1 === 0; }
  function isObj(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
  function uniq(list) { var o = []; (list || []).forEach(function (x) { if (o.indexOf(x) < 0) o.push(x); }); return o; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtNum(v) { return v === null || v === undefined ? "" : String(v); }

  /* Python's round(): half-to-even, which the default sizing relies on. */
  function pyRound(x) {
    var f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }

  P.useAi = function () { return O4.llm.available(); };
  P.mode = function () { return P.useAi() ? "ai" : "rules"; };

  function tryAi(aiFn, rulesFn) {
    if (!P.useAi()) return Promise.resolve(rulesFn());
    var started;
    try { started = aiFn(); } catch (e) { started = Promise.reject(e); }
    return Promise.resolve(started).catch(function (e) {
      if (O4.llm.isUnavailable(e)) return rulesFn();
      throw e;
    });
  }

  // --------------------------------------------------------------------- helpers
  function eventOf(slotsEvent) {
    if (!slotsEvent) return null;
    var key = String(slotsEvent).replace(/\s+/g, "");
    var keys = Object.keys(D.EVENTS);
    for (var i = 0; i < keys.length; i++) {
      if (key.indexOf(keys[i]) >= 0) {
        var v = D.EVENTS[keys[i]];
        return { name: keys[i], slug: v[0], en: v[1], start: v[2], end: v[3] };
      }
    }
    return { name: key, slug: key.toLowerCase().replace(/[^a-z0-9]+/g, "") || "promo", en: key, start: null, end: null };
  }
  P.eventOf = eventOf;

  var REF_RE = /[A-Za-z]+\d+|这个|这场|那个|那场|上次|之前|原活动|该活动|的|转盘|刮刮|签到|拼团|测试|盲盒|日历|助力|wheel|scratch|quiz|box/i;
  var EVENT_TAIL_RE = /(节|日|季|促|庆|周|购|清仓|倒计时|sale|day|week|festival|season)$/i;

  function reuseEvent(value) {
    var ev = eventOf(value);
    if (!ev || D.EVENTS[ev.name]) return ev;
    if (REF_RE.test(ev.name) || !EVENT_TAIL_RE.test(ev.name)) return null;
    return ev;
  }

  function nice(n) {
    if (n <= 10) return Math.max(1, pyRound(n));
    var mag = Math.pow(10, String(Math.trunc(n)).length - 2);
    return pyRound(n / mag) * mag;
  }

  /* Nearest coupon-like face value: 1, 2, 3, 5 x 10^n. */
  function face(n) {
    var mag = Math.pow(10, Math.max(0, String(Math.trunc(Math.max(n, 1))).length - 1));
    var best = null;
    [Math.floor(mag / 10) || 1, mag, mag * 10].forEach(function (m) {
      [1, 2, 3, 5].forEach(function (k) {
        var v = k * m;
        if (best === null || Math.abs(v - n) < Math.abs(best - n)) best = v;
      });
    });
    return best;
  }

  function rateNote(src, dst) {
    return "1 " + src + " ≈ " + fmtNum(Math.round(D.USD_RATE[dst] / D.USD_RATE[src] * 10000) / 10000) + " " + dst;
  }

  function convert(amount, src, dst) {
    if (!isNum(amount) || !src || src === dst) return amount;
    if (D.USD_RATE[src] === undefined || D.USD_RATE[dst] === undefined) return null;
    return nice(amount / D.USD_RATE[src] * D.USD_RATE[dst]);
  }

  function prizeId(i, r) {
    r = r || {};
    var t = r.type || "prize", v = r.value;
    var tag = { coupon: "COUPON", product: "PRODUCT", points: "POINTS", free_shipping: "FREESHIP", gift: "GIFT" }[t] || "PRIZE";
    if (["coupon", "product", "points"].indexOf(t) >= 0 && v !== null && v !== undefined) {
      return "T" + (i + 1) + "_" + tag + "_" + fmtNum(v).split(".").join("_");
    }
    return "T" + (i + 1) + "_" + tag;
  }

  function localeNorm(code) {
    if (typeof code !== "string" || !code.trim()) return null;
    var parts = code.trim().replace(/_/g, "-").split("-");
    return [parts[0].toLowerCase()].concat(parts.slice(1).map(function (p) { return p.length === 2 ? p.toUpperCase() : p; })).join("-");
  }

  /* A changed start/end keeps the wall-clock time asked for, with the offset the zone really has. */
  function fixOffsets(base, next) {
    var tw = next.time_window || {}, old = base.time_window || {}, tz = tw.timezone;
    if (!O4.sites.validTz(tz)) return;
    ["start", "end"].forEach(function (k) {
      var v = tw[k];
      if (typeof v !== "string" || (v === old[k] && tz === old.timezone)) return;
      var m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/.exec(v);
      if (m) tw[k] = O4.sites.localIso(m[1], m[2], tz);
    });
  }

  /* Keep every assumption's `value` equal to the config's current value (needed after edits). */
  P.refreshAssumptionValues = function (cfg) {
    var tw = cfg.time_window || {}, tiers = cfg.tiers || [];
    (cfg.assumptions || []).forEach(function (a) {
      var p = a.path, m;
      if (p === "tiers[*].probability") a.value = tiers.map(function (t) { return fmtNum(t.probability); }).join(" / ");
      else if (p === "tiers[*].stock_total") a.value = tiers.map(function (t) { return fmtNum(t.stock_total); }).join(" / ");
      else if (p === "tiers[*].reward.min_spend") {
        a.value = tiers.map(function (t) {
          var ms = (t.reward || {}).min_spend;
          return ms === null || ms === undefined ? "—" : fmtNum(ms);
        }).join(" / ");
      } else if (p === "time_window") a.value = tw.start + " ~ " + tw.end + "（" + tw.timezone + "）";
      else if (p === "time_window.timezone") a.value = String(tw.timezone);
      else if (p === "locales") a.value = (cfg.locales || []).join(", ");
      else if (["default_locale", "region", "gameplay"].indexOf(p) >= 0) a.value = String(cfg[p]);
      else if (p.indexOf("limits.") === 0) {
        var v = ck().getPath(cfg, p);
        a.value = (v === null || v === undefined) ? "null（不限）" : fmtNum(v);
      } else if (p.indexOf("gameplay_rules.") === 0) a.value = fmtNum(ck().getPath(cfg, p));
      else {
        m = /^tiers\[(\d+)\]\.(probability|stock_total)$/.exec(p);
        if (m && Number(m[1]) < tiers.length) a.value = fmtNum(tiers[Number(m[1])][m[2]]);
        m = /^tiers\[(\d+)\]\.reward$/.exec(p);
        if (m && Number(m[1]) < tiers.length) a.value = ck().rewardLabelZh(tiers[Number(m[1])].reward);
        m = /^tiers\[(\d+)\]$/.exec(p);
        if (m && Number(m[1]) < tiers.length) {
          var t = tiers[Number(m[1])];
          a.value = ck().rewardLabelZh(t.reward) + "，库存 " + fmtNum(t.stock_total) + "，概率 " + fmtNum(t.probability);
        }
      }
    });
    return cfg;
  };

  // --------------------------------------------------------------------- AI steps
  P.extract = function (text, calls) {
    return tryAi(function () { return O4.llm.jsonCall(O4.llm.systems.EXTRACT, "需求：" + text, "extract_slots", calls); },
                 function () { return off().extract(text); });
  };

  P.directions = function (text, calls) {
    return tryAi(function () {
      return O4.llm.jsonCall(O4.llm.systems.DIRECTIONS, "需求：" + text, "directions", calls).then(function (out) {
        var picks = [], fits = {};
        ((out || {}).directions || []).forEach(function (d) {
          if (!isObj(d)) return;
          var k = String(d.id || "").trim().toLowerCase();
          if (D.LIBRARY[k] && picks.indexOf(k) < 0) {
            picks.push(k);
            if (typeof d.fit === "string" && d.fit.trim()) fits[k] = d.fit.trim().slice(0, 60);
          }
        });
        return off().pickDirections(text, picks, fits);
      });
    }, function () { return off().directions(text); });
  };

  P.route = function (text, calls) {
    return tryAi(function () {
      return O4.llm.jsonCall("判断运营这句话是“修改原活动”还是“把活动复制到另一个站点或节点（复用）”。只输出 JSON：{\"kind\": \"modify\" 或 \"reuse\"}",
                             text, "route_intent", calls).then(function (out) { return (out || {}).kind === "reuse" ? "reuse" : "modify"; });
    }, function () { return off().route(text); });
  };

  // --------------------------------------------------------------------- checks before defaults
  P.precheck = function (slots) {
    var issues = [], questions = [], regions = [];
    (slots.sites || []).forEach(function (s) {
      var r = O4.sites.normRegion((s || {}).region);
      if (r && regions.indexOf(r) < 0) regions.push(r);
    });
    if (regions.length > 1) {
      var names = regions.map(function (r) { return (O4.sites.site(r) || {}).name_zh || r; }).join("、");
      var curs = regions.map(function (r) {
        var s = O4.sites.site(r) || {};
        return (s.name_zh || r) + " " + (s.currency || "?");
      }).join("、");
      issues.push({ path: "region", type: "ambiguous",
                    message: "需求同时点名了 " + names + "。一个活动只能对应一个站点，需要拆成 " + regions.length + " 场活动分别配置" });
      questions.push("要拆成 " + names + " 共 " + regions.length + " 场活动分别配置吗？两边币种不同（" + curs + "），奖品面值是否分别按当地币种设置？");
    } else if (!regions.length) {
      issues.push({ path: "region", type: "ambiguous", message: "需求没有说明活动上在哪个站点" });
      questions.push("这场活动上在哪个站点？");
    }
    var tiers = slots.tiers || [];
    var probs = tiers.filter(function (t) { return isNum(t.probability); }).map(function (t) { return t.probability; });
    if (probs.some(function (p) { return p < 0 || p > 1; })) {
      issues.push({ path: "tiers[*].probability", type: "invalid", message: "概率必须在 0%–100% 之间" });
    }
    var total = probs.reduce(function (a, b) { return a + b; }, 0);
    if (total > 1 + 1e-9) {
      var detail = tiers.filter(function (t) { return isNum(t.probability); })
        .map(function (t, i) { return (t.label || "第" + (i + 1) + "档") + " " + ck().pct(t.probability); }).join(" + ");
      issues.push({ path: "tiers[*].probability", type: "invalid",
                    message: "各档中奖概率合计 " + ck().pct(total) + "（" + detail + "），超过 100%，配置无法成立" });
      questions.push("各档中奖概率合计不能超过 100%。请重新给出头奖、二等奖、三等奖的概率（例如 1% / 5% / 20%，其余为未中奖）。");
    }
    var pud = slots.per_user_draws, puw = slots.per_user_wins;
    if (isInt(pud) && isInt(puw) && puw > pud) {
      issues.push({ path: "limits.per_user_wins", type: "invalid",
                    message: "每人最多中 " + puw + " 次，但只有 " + pud + " 次参与机会" });
    }
    var st = slots.start || {}, en = slots.end || {};
    if (st.date && en.date && st.date > en.date) {
      issues.push({ path: "time_window", type: "invalid", message: "开始日期晚于结束日期" });
    }
    if (issues.length) {
      if (tiers.length && tiers.every(function (t) { return !t.reward_type; })) {
        issues.push({ path: "tiers[*].reward", type: "ambiguous", message: "需求没有说明各档奖品是什么" });
        questions.push("各档奖品分别是什么（券面值、免邮或积分）？各准备多少份？");
      } else if (!tiers.length) {
        issues.push({ path: "tiers", type: "ambiguous", message: "需求没有给出奖品档位、内容、库存和概率（“一模一样”没有可参照的配置）" });
        questions.push("奖品分几档？每档的内容、库存和中奖概率分别是多少？如果要沿用某场已有活动，请告诉我是哪一场。");
      }
      if (!st.date && !en.date) {
        var ev = eventOf(slots.event);
        var hint = (ev && ev.slug === "blackfriday") ? "（例如黑五当天 11-27，还是黑五周 11-27 至 11-30）" : "";
        questions.push("活动从哪天开始、到哪天结束" + hint + "？");
      }
    }
    var status = null;
    if (issues.some(function (i) { return i.type === "invalid"; })) status = "blocked";
    else if (issues.length) status = "clarification_required";
    return { status: status, issues: issues, questions: questions, regions: regions };
  };

  P.currencyChoice = function (text, slots, regions) {
    var mentioned = [];
    (slots.tiers || []).forEach(function (t) {
      var c = String((t || {}).currency || "").trim().toUpperCase();
      if (c && mentioned.indexOf(c) < 0) mentioned.push(c);
    });
    var squashed = String(text || "").replace(/\s+/g, "");
    D.CURRENCIES.forEach(function (pair) {   // longest words first; a matched word is blanked out
      if (squashed.indexOf(pair[0]) >= 0) {
        squashed = squashed.split(pair[0]).join("#");
        if (mentioned.indexOf(pair[1]) < 0) mentioned.push(pair[1]);
      }
    });
    var re = /(^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/g, m;
    while ((m = re.exec(String(text || ""))) !== null) {
      if (D.USD_RATE[m[2]] !== undefined && mentioned.indexOf(m[2]) < 0) mentioned.push(m[2]);
      if (m[0].length === 0) re.lastIndex++;
    }
    var sup = "支持的 " + D.ALLOWED_CURRENCIES.length + " 种币种";
    function out(value, source, note) {
      var labels = {};
      D.ALLOWED_CURRENCIES.forEach(function (c) { labels[c] = D.CURRENCY_ZH[c] || c; });
      return { value: value, source: source, mentioned: mentioned, options: D.ALLOWED_CURRENCIES.slice(),
               labels: labels, note: note };
    }
    function zh(c) { return (D.CURRENCY_ZH[c] || c) + "（" + c + "）"; }
    if (mentioned.length > 1) {
      return out(null, "multiple", "需求里出现了多个币种（" + mentioned.map(zh).join("、") + "），一场活动只能用一个币种，请手动选择");
    }
    if (mentioned.length) {
      var c = mentioned[0];
      if (D.ALLOWED_CURRENCIES.indexOf(c) >= 0) return out(c, "said", "按需求原文：" + zh(c));
      return out(null, "unsupported", "需求里的 " + zh(c) + " 不在网站" + sup + "里，请手动选择");
    }
    var s = regions.length === 1 ? O4.sites.site(regions[0]) : null;
    if (s && D.ALLOWED_CURRENCIES.indexOf(s.currency) >= 0) {
      return out(s.currency, "site", "需求没说币种，按" + s.name_zh + "币种 " + zh(s.currency) + " 预选，请确认");
    }
    if (s) {
      return out(null, "unsupported", "需求没说币种，" + s.name_zh + "的币种 " + zh(s.currency) + " 不在网站" + sup + "里，请手动选择");
    }
    return out(null, "none", "需求没说币种，请手动选择");
  };

  P.localeChoice = function (slots, regions) {
    var mentioned = [];
    (slots.locales || []).forEach(function (l) {
      var c = localeNorm(l);
      if (c && mentioned.indexOf(c.split("-")[0]) < 0) mentioned.push(c.split("-")[0]);
    });
    var sup = "支持的语言（" + D.ALLOWED_LOCALES.map(function (l) { return D.LOCALE_ZH[l] || l; }).join("、") + "）";
    function out(value, source, note) {
      var labels = {};
      D.ALLOWED_LOCALES.forEach(function (l) { labels[l] = D.LOCALE_ZH[l] || l; });
      return { value: value, source: source, mentioned: mentioned, options: D.ALLOWED_LOCALES.slice(), labels: labels, note: note };
    }
    function zh(l) { return (D.LOCALE_ZH[l] || l) + "（" + l + "）"; }
    if (mentioned.length) {
      var bad = mentioned.filter(function (l) { return D.ALLOWED_LOCALES.indexOf(l) < 0; });
      if (bad.length) {
        return out(null, "unsupported", "需求里的 " + bad.map(zh).join("、") + " 暂不在页面" + sup + "里，请手动选择");
      }
      return out(mentioned[0], "said", "按需求原文：" + zh(mentioned[0]));
    }
    var s = regions.length === 1 ? O4.sites.site(regions[0]) : null;
    var main = s ? s.main_locale.split("-")[0] : null;
    if (D.ALLOWED_LOCALES.indexOf(main) >= 0) {
      return out(main, "site", "需求没说语言，按" + s.name_zh + "主语言 " + zh(main) + " 预选，请确认");
    }
    if (s) {
      return out(null, "unsupported", "需求没说语言，" + s.name_zh + "的主语言 " + zh(main) + " 暂不在页面" + sup + "里，请手动选择");
    }
    return out(null, "none", "需求没说语言，请手动选择");
  };

  // --------------------------------------------------------------------- defaults
  P.buildConfig = function (text, slots, region, currency, locale) {
    var s = O4.sites.site(region);
    if (currency) { s = JSON.parse(JSON.stringify(s)); s.currency = currency; }
    var A = [];
    function assume(path, value, reason) { A.push({ path: path, value: value, reason: reason }); }

    var gameplay = slots.gameplay || "quiz";
    if (!slots.gameplay) {
      assume("gameplay", gameplay, "需求没说玩法，默认用已实现完整链路的“购物人格测试 + 开盒”");
    }
    var ev = eventOf(slots.event);
    var locs = (slots.locales || []).map(localeNorm).filter(function (l) { return l; });
    var dl;
    if (locale) {
      var said = uniq(locs.map(function (l) { return l.split("-")[0]; }));
      locs = [locale];
      dl = locale;
      if (!(said.length === 1 && said[0] === locale)) {
        var why = said.length ? "需求要求 " + said.join("、") + "，页面暂不支持"
                              : "需求没说语言，" + s.name_zh + "主语言 " + s.main_locale;
        assume("locales", locale, why + "；按运营在控制台选定的 " + locale + " 设置");
        assume("default_locale", locale, "按运营在控制台选定的语言");
      }
    } else if (locs.length) {
      locs = uniq(locs);
      dl = localeNorm(slots.default_locale);
      if (!dl || locs.indexOf(dl) < 0) {
        dl = locs.indexOf(s.main_locale) >= 0 ? s.main_locale : locs[0];
        if (locs.length > 1) {
          assume("default_locale", dl, "需求要求 " + locs.join("、") + " 多语言，未指定默认语言，按站点主语言 " + dl + " 补全");
        }
      }
    } else {
      locs = [s.main_locale];
      dl = s.main_locale;
      assume("locales", locs.join(", "), "需求没说语言，按" + s.name_zh + "主语言补全");
      assume("default_locale", dl, "按" + s.name_zh + "主语言补全");
    }
    var tz = slots.timezone, tzGiven = !!(tz && O4.sites.validTz(tz));
    if (!tzGiven) tz = s.default_timezone;
    var st = slots.start || {}, en = slots.end || {}, filled = [];
    if (!tzGiven) {
      filled.push("时区按" + s.name_zh + "默认时区 " + tz +
                  (s.multi_timezone ? "（该站点横跨多个时区，以站点主时区为准）" : ""));
    }
    var sd;
    if (st.date) sd = st.date;
    else {
      sd = (ev && ev.start) ? "2026-" + ev.start : new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      filled.push("开始日期按" + (ev ? ev.name : "近期") + "档期取 " + sd);
    }
    var ed;
    if (en.date) ed = en.date;
    else {
      ed = (ev && ev.end && !st.date) ? "2026-" + ev.end : O4.sites.addDays(sd, 6);
      filled.push("结束日期取 " + ed);
    }
    var stime = st.time || "00:00:00", etime = en.time || "23:59:59";
    if (!st.time) filled.push("开始时刻按当地 00:00:00");
    if (!en.time) filled.push("结束时刻按当地 23:59:59");
    var timeWindow = { start: O4.sites.localIso(sd, stime, tz), end: O4.sites.localIso(ed, etime, tz), timezone: tz };
    if (filled.length) {
      assume("time_window", timeWindow.start + " ~ " + timeWindow.end + "（" + tz + "）",
             "需求" + (st.date ? "给了日期，但" : "") + "未说明：" + filled.join("；"));
    }
    var pud = slots.per_user_draws;
    if (!isInt(pud) || pud < 1) {
      pud = 3;
      assume("limits.per_user_draws", "3", "需求没说每人几次机会，按 3 次（足够体验又不至于刷屏）");
    }
    var scope = slots.draws_scope, reset = scope === "daily" ? "daily" : "none";
    if (["daily", "whole"].indexOf(scope) < 0) {
      assume("limits.reset_period", "none", "需求说“每人 " + pud + " 次”但没说“每天”，按整场活动累计");
    }
    var puw;
    if (slots.wins_unlimited) puw = null;
    else if (isInt(slots.per_user_wins)) puw = slots.per_user_wins;
    else {
      puw = 1;
      assume("limits.per_user_wins", "1", "需求没说中奖上限；为控制成本、让更多人中奖，每人整场最多中 1 次");
    }
    var limits = { per_user_draws: pud, per_user_wins: puw, reset_period: reset };
    var rules = {};
    Object.keys(slots.gameplay_rules || {}).forEach(function (k) {
      var v = slots.gameplay_rules[k];
      if (isNum(v)) rules[k] = v;
    });
    if (D.RULE_DEFAULTS[gameplay]) {
      var rd = D.RULE_DEFAULTS[gameplay];
      if (rules[rd[0]] === undefined) { rules[rd[0]] = rd[1]; assume("gameplay_rules." + rd[0], String(rd[1]), rd[2]); }
    }
    if (gameplay === "quiz") {
      var bank = slots.quiz_bank || (new RegExp(D.REDFLAG_RE, "i").test(text || "") ? D.QUIZ_BANKS.redflags : null);
      var bankValues = Object.keys(D.QUIZ_BANKS).map(function (k) { return D.QUIZ_BANKS[k]; });
      var ok = bankValues.indexOf(bank) >= 0 || (typeof bank === "string" && bank.indexOf("gen_") === 0);
      if (rules.quiz_bank === undefined) rules.quiz_bank = ok ? bank : "bf_persona_v1";
    }
    var tiers = P.buildTiers(slots, s, pud, assume);
    var slug = ev ? ev.slug : "promo";
    var cfg = {
      schema_version: "o4-team-1",
      activity_id: s.region.toLowerCase() + "_" + slug + "_" +
                   (rules.quiz_bank === D.QUIZ_BANKS.redflags ? "redflags" : gameplay) + "_2026",
      source_prompt: text,
      gameplay: gameplay,
      region: s.region,
      locales: locs,
      default_locale: dl,
      time_window: timeWindow,
      limits: limits,
      tiers: tiers,
      gameplay_rules: rules,
      assumptions: A,
      compliance: { show_probabilities: true, share_rewards: !!rules.share_bonus_draws },
      meta: { event: ev ? ev.name : null, event_en: ev ? ev.en : null, style_hint: slots.style === undefined ? null : slots.style }
    };
    if (currency) cfg.meta.currency = currency;
    return cfg;
  };

  P.buildTiers = function (slots, s, pud, assume) {
    var raw = (slots.tiers || []).filter(function (t) { return isObj(t); });
    var count = isInt(slots.tier_count) ? slots.tier_count : null;
    var cur = s.currency, rate = D.USD_RATE[cur] === undefined ? 1.0 : D.USD_RATE[cur];
    var scale = D.COUPON_SCALE[cur] || ((rate >= 0.5 && rate <= 2) ? [20, 5] : [face(20 * rate), face(5 * rate)]);
    var hi = scale[0], lo = scale[1];
    var tiers = raw.map(function (t) {
      return { _r: { type: t.reward_type, value: t.value === undefined ? null : t.value },
               _label: t.label === undefined ? null : t.label,
               stock_total: t.stock_total === undefined ? null : t.stock_total,
               probability: t.probability === undefined ? null : t.probability,
               _min: t._min === undefined ? (t.min_spend === undefined ? null : t.min_spend) : t._min,
               _given_reward: !!t.reward_type };
    });
    var nNamed = tiers.length, target = count || nNamed || 3;
    var defaults = [{ type: "coupon", value: hi }, { type: "coupon", value: lo }, { type: "free_shipping", value: 1 },
                    { type: "points", value: 100 }, { type: "points", value: 50 }];
    while (tiers.length < target) {
      tiers.push({ _r: JSON.parse(JSON.stringify(defaults[Math.min(tiers.length, defaults.length - 1)])),
                   _label: null, stock_total: null, probability: null, _min: null, _given_reward: false });
    }
    var missingReward = [];
    tiers.forEach(function (t, i) { if (!t._given_reward) missingReward.push(i); });
    tiers.forEach(function (t) {
      var r = t._r;
      if (["free_shipping", "gift"].indexOf(r.type) >= 0) r.value = 1;
      if (!isNum(r.value)) r.value = ["free_shipping", "gift"].indexOf(r.type) >= 0 ? 1 : (r.type === "points" ? 100 : lo);
      if (["coupon", "product"].indexOf(r.type) >= 0) r.currency = cur;
      else delete r.currency;
    });
    if (missingReward.length) {
      if (missingReward.length === tiers.length) {
        assume("tiers[*].reward", tiers.map(function (t) { return ck().rewardLabelZh(t._r); }).join(" / "),
               "需求没有点名奖品，按“大额券少量、小额券和免邮多一些”的不亏本基础版补全");
      } else {
        missingReward.forEach(function (i) {
          assume("tiers[" + i + "]", ck().rewardLabelZh(tiers[i]._r),
                 "需求写了 " + tiers.length + " 档但没说第 " + (i + 1) + " 档是什么，按递减原则补全");
        });
      }
    }
    var probs = tiers.map(function (t) { return isNum(t.probability) ? t.probability : null; });
    var stocks = tiers.map(function (t) { return isInt(t.stock_total) ? t.stock_total : null; });
    if (probs.every(function (p) { return p === null; })) {
      var why;
      if (stocks.every(function (x) { return x !== null; }) && stocks.reduce(function (a, b) { return a + b; }, 0) > 0) {
        var S = stocks.reduce(function (a, b) { return a + b; }, 0);
        probs = stocks.map(function (x) { return Math.max(0.0005, Math.round(D.TARGET_WIN_RATE * x / S * 10000) / 10000); });
        why = "需求没给概率：总中奖率按 " + Math.trunc(D.TARGET_WIN_RATE * 100) +
              "% 设定，按各档库存占比分配，这样各档会在相近的时间发完、不会头奖先空";
      } else {
        var dft = D.DEFAULT_PROBS[String(tiers.length)];
        probs = dft ? dft.slice() : tiers.map(function () { return Math.round(0.3 / tiers.length * 10000) / 10000; });
        why = "需求没给概率：按“头奖稀有、低档常见”的递减梓度补全，整体中奖率 " +
              ck().pct(probs.reduce(function (a, b) { return a + b; }, 0));
      }
      assume("tiers[*].probability", probs.map(fmtNum).join(" / "), why);
    } else if (probs.some(function (p) { return p === null; })) {
      var known = probs.filter(function (p) { return p !== null; }).reduce(function (a, b) { return a + b; }, 0);
      var rest = Math.max(0, 1 - known);
      var missing = [];
      probs.forEach(function (p, i) { if (p === null) missing.push(i); });
      var each = Math.round(Math.min(0.3, rest) / missing.length * 10000) / 10000;
      missing.forEach(function (i) {
        probs[i] = each;
        assume("tiers[" + i + "].probability", fmtNum(each), "需求没给这一档的概率，在剩余概率内按均分补全");
      });
    }
    if (stocks.every(function (x) { return x === null; })) {
      stocks = probs.map(function (p) { return Math.max(1, nice(p * D.DRAWS_ESTIMATE)); });
      assume("tiers[*].stock_total", stocks.join(" / "),
             "需求没给库存：按预估 " + D.DRAWS_ESTIMATE + " 次参与 × 各档概率估算，库存与概率匹配");
    } else {
      stocks.forEach(function (x, i) {
        if (x === null) {
          stocks[i] = Math.max(1, nice(probs[i] * D.DRAWS_ESTIMATE));
          assume("tiers[" + i + "].stock_total", String(stocks[i]), "需求没给这一档库存，按预估参与次数 × 概率估算");
        }
      });
    }
    var minFilled = false, out = [];
    tiers.forEach(function (t, i) {
      var r = t._r;
      if (r.type === "coupon") {
        if (isNum(t._min)) r.min_spend = t._min;
        else { r.min_spend = Math.trunc(r.value) * 2 - (r.value >= 5 ? 1 : 0); minFilled = true; }
      }
      out.push({ prize_id: prizeId(i, r), probability: probs[i], stock_total: stocks[i], reward: r });
    });
    if (minFilled) {
      assume("tiers[*].reward.min_spend",
             out.map(function (t) { var ms = t.reward.min_spend; return (ms === null || ms === undefined) ? "—" : fmtNum(ms); }).join(" / "),
             "需求没说券的使用门槛；按“面值约一半”的有门槛券设置，带动下单、控制成本（PRD 成本推荐）");
    }
    if (slots.tier_order === "unspecified" && out.length > 1) {
      assume("tiers", "顺序：" + out.map(function (t) { return ck().rewardLabelZh(t.reward); }).join(" > "),
             "需求只罗列了奖品、没说档次，按同类面值从高到低排列");
    }
    return out;
  };

  // --------------------------------------------------------------------- copy
  function facts(cfg) {
    var s = O4.sites.site(cfg.region), meta = cfg.meta || {}, tw = cfg.time_window;
    var rules = {};
    Object.keys(cfg.gameplay_rules || {}).forEach(function (k) { if (k !== "quiz_bank") rules[k] = cfg.gameplay_rules[k]; });
    var theme = null;
    if ((cfg.gameplay_rules || {}).quiz_bank === D.QUIZ_BANKS.redflags) {
      theme = "3 Red Flags: modeled on the popular social-media red flag filter, reveals 3 light, relatable shopping habits that feel too accurate. Playful, never insulting; share_text must contain the literal placeholder {persona}";
    } else if (meta.quiz_theme) {
      theme = "Quiz written for this activity: " + meta.quiz_theme + ". The page title is set to the quiz title; keep subtitle and share_text on the same theme; share_text must contain the literal placeholder {persona}";
    }
    return { site: s.name_en, region: cfg.region, event: meta.event_en || meta.event,
             gameplay: cfg.gameplay, gameplay_meaning: D.GAMEPLAY_EN[cfg.gameplay] || cfg.gameplay,
             locales: cfg.locales, default_locale: cfg.default_locale,
             dates_local: tw.start.slice(0, 10) + " to " + tw.end.slice(0, 10) + " (" + tw.timezone + ")",
             chances_per_user: cfg.limits.per_user_draws,
             chances_reset: cfg.limits.reset_period === "daily" ? "daily" : "whole event",
             win_cap: cfg.limits.per_user_wins === null ? "unlimited" : cfg.limits.per_user_wins,
             gameplay_rules: rules, quiz_theme: theme,
             tiers: cfg.tiers.map(function (t) {
               return { prize_id: t.prize_id, reward: t.reward, label_en: ck().rewardLabelEn(t.reward),
                        stock: t.stock_total, odds: ck().pct(t.probability) };
             }),
             style_hint: meta.style_hint };
  }

  P.templateCopy = function (cfg) {
    mergeCopy(cfg, off().copyFor(cfg));
    ck().checkCopy(cfg).forEach(function (e) { dropText(cfg, e.path); });
    var extra = cfg.locales.filter(function (l) { return ["en", "zh", "es"].indexOf(l.split("-")[0]) < 0; });
    return ["文案使用系统模板（规则模式，未调用 AI）" +
            (extra.length ? "；" + extra.join("、") + " 暂用英文模板，上线前需翻译" : "")];
  };

  P.makeBank = function (text, slots, calls) {
    var bid = O4.quizgen.bankIdFor(text);
    return tryAi(function () { return O4.quizgen.generate(text, slots.event, calls); },
                 function () { return O4.quizgen.fallback(text, slots.event, bid); })
      .then(function (bank) { O4.store.saveBank(bank); return bank; });
  };

  P.writeCopy = function (cfg, calls) {
    if (!P.useAi()) return Promise.resolve(P.templateCopy(cfg));
    return writeCopyAi(cfg, calls).catch(function (e) {
      if (O4.llm.isUnavailable(e)) return P.templateCopy(cfg);
      throw e;
    });
  };

  var MAX_COPY_RETRIES = 2;

  function writeCopyAi(cfg, calls) {
    var f = facts(cfg);
    var base = "FACTS:\n" + JSON.stringify(f, null, 1);
    var msg = base, notes = [], last = null;

    function attempt(n) {
      return O4.llm.jsonCall(O4.llm.systems.COPY, msg, n === 0 ? "write_copy" : "write_copy_retry_" + n, calls).then(function (out) {
        last = out;
        var trial = clone(cfg);
        mergeCopy(trial, out);
        var errs = ck().checkCopy(trial);
        if (!errs.length) {
          Object.keys(cfg).forEach(function (k) { delete cfg[k]; });
          Object.keys(trial).forEach(function (k) { cfg[k] = trial[k]; });
          return notes;
        }
        notes.push("第 " + (n + 1) + " 次文案校验未通过：" + errs.slice(0, 5).map(function (e) { return e.message; }).join("；"));
        if (n >= MAX_COPY_RETRIES) {
          mergeCopy(cfg, last);
          ck().checkCopy(cfg).forEach(function (e) { dropText(cfg, e.path); });
          notes.push("重试后仍有问题的文案已改用系统模板文字");
          return notes;
        }
        msg = base + "\n\nYour previous answer failed validation. Fix exactly these problems and return the full JSON again:\n- " +
              errs.map(function (e) { return e.path + ": " + e.message; }).join("\n- ");
        return attempt(n + 1);
      });
    }
    return attempt(0);
  }

  function mergeCopy(cfg, out) {
    var locs = cfg.locales, copy = {};
    locs.forEach(function (loc) {
      var c = ((out || {}).copy || {})[loc];
      if (!isObj(c)) return;
      var kept = {};
      Object.keys(c).forEach(function (k) { if (typeof c[k] === "string" && c[k].trim()) kept[k] = c[k]; });
      copy[loc] = kept;
    });
    cfg.copy = copy;
    var np = {};
    Object.keys(((out || {}).no_prize) || {}).forEach(function (loc) {
      var v = (out.no_prize || {})[loc];
      if (locs.indexOf(loc) >= 0 && typeof v === "string") np[loc] = { text: v };
    });
    cfg.no_prize = { i18n: np };
    var names = (out || {}).tier_names || {};
    cfg.tiers.forEach(function (t) {
      var n = names[t.prize_id] || {}, i18n = {};
      Object.keys(n).forEach(function (loc) {
        if (locs.indexOf(loc) >= 0 && typeof n[loc] === "string" && n[loc].trim()) i18n[loc] = { name: n[loc] };
      });
      t.i18n = i18n;
    });
    var th = (out || {}).theme || {}, theme = {};
    ["primary", "secondary", "background", "text"].forEach(function (k) {
      if (typeof th[k] === "string" && /^#[0-9A-Fa-f]{6}$/.test(th[k])) theme[k] = th[k];
    });
    var fallback = { primary: "#111111", secondary: "#F2C94C", background: "#FFF8E7", text: "#1B1B1B" };
    Object.keys(fallback).forEach(function (k) { if (theme[k] === undefined) theme[k] = fallback[k]; });
    theme.style = typeof th.style === "string" ? th.style : "bold-playful";
    theme.motifs = (th.motifs || []).filter(function (m) { return typeof m === "string"; }).slice(0, 4);
    theme.font_hint = typeof th.font_hint === "string" ? th.font_hint : "";
    theme.rtl = D.RTL_LANGS.indexOf(cfg.default_locale.split("-")[0]) >= 0;
    cfg.theme = theme;
  }

  function dropText(cfg, path) {
    var m = /^copy\.([^.]+)\.(\w+)/.exec(path);
    if (m) {
      var c = (cfg.copy || {})[m[1]];
      if (c) delete c[m[2]];
      return;
    }
    m = /^tiers\[(\d+)\]\.i18n\.([^.]+)\.name$/.exec(path);
    if (m) {
      var t = cfg.tiers[Number(m[1])];
      t.i18n[m[2]].name = ck().rewardLabelEn(t.reward);
      return;
    }
    m = /^no_prize\.i18n\.([^.]+)\.text$/.exec(path);
    if (m) delete cfg.no_prize.i18n[m[1]];
  }

  /* After a change to `locales`: drop text for removed languages, write copy for added ones. */
  function syncLocales(base, next, calls) {
    var oldL = (base.locales || []).slice(), newL = (next.locales || []).slice();
    if (!newL.length || JSON.stringify(newL) === JSON.stringify(oldL)) return Promise.resolve([]);
    if (newL.indexOf(next.default_locale) < 0) next.default_locale = newL[0];
    var kept = { copy: {}, no_prize: {}, tiers: [] };
    Object.keys(next.copy || {}).forEach(function (l) { if (newL.indexOf(l) >= 0) kept.copy[l] = next.copy[l]; });
    Object.keys(((next.no_prize || {}).i18n) || {}).forEach(function (l) { if (newL.indexOf(l) >= 0) kept.no_prize[l] = next.no_prize.i18n[l]; });
    (next.tiers || []).forEach(function (t) {
      var keep = {};
      Object.keys(t.i18n || {}).forEach(function (l) { if (newL.indexOf(l) >= 0) keep[l] = t.i18n[l]; });
      kept.tiers.push(keep);
    });

    function finish(notes) {
      next.copy = Object.assign({}, next.copy || {}, kept.copy);
      if (!next.no_prize) next.no_prize = {};
      next.no_prize.i18n = Object.assign({}, (next.no_prize || {}).i18n || {}, kept.no_prize);
      (next.tiers || []).forEach(function (t, i) { t.i18n = Object.assign({}, t.i18n || {}, kept.tiers[i] || {}); });
      var copyOut = {};
      Object.keys(next.copy).forEach(function (l) { if (newL.indexOf(l) >= 0) copyOut[l] = next.copy[l]; });
      next.copy = copyOut;
      var npOut = {};
      Object.keys(next.no_prize.i18n).forEach(function (l) { if (newL.indexOf(l) >= 0) npOut[l] = next.no_prize.i18n[l]; });
      next.no_prize.i18n = npOut;
      (next.tiers || []).forEach(function (t) {
        var out = {};
        Object.keys(t.i18n || {}).forEach(function (l) { if (newL.indexOf(l) >= 0) out[l] = t.i18n[l]; });
        t.i18n = out;
      });
      return notes;
    }
    if (newL.some(function (l) { return kept.copy[l] === undefined; })) {
      var theme = clone(next.theme);
      return P.writeCopy(next, calls).then(function (notes) {
        if (theme) {
          theme.rtl = D.RTL_LANGS.indexOf(next.default_locale.split("-")[0]) >= 0;
          next.theme = theme;
        }
        return finish(notes);
      });
    }
    return Promise.resolve(finish([]));
  }

  function finishCfg(cfg, calls) {
    var usedAi = !!calls.length;
    cfg.ai = { generated_by: "O4 one-sentence console" + (usedAi ? "" : "（规则模式，未调用 AI）"),
               model: usedAi ? O4.llm.model() : "rules",
               editable_fields: ["tiers", "limits", "copy", "theme", "time_window", "gameplay_rules"],
               notes: usedAi ? "非中英文文案由 AI 生成，上线前建议请母语同事看一眼"
                             : "槽位与文案由内置规则和模板生成" };
    P.refreshAssumptionValues(cfg);
    return cfg;
  }

  // --------------------------------------------------------------------- public flows
  P.create = function (text, opts) {
    opts = opts || {};
    var calls = [];
    var slotsIn = opts.slots;
    return Promise.resolve(slotsIn === undefined || slotsIn === null ? P.extract(text, calls) : slotsIn).then(function (slots) {
      var pre = P.precheck(slots);
      if (pre.status) {
        return { status: pre.status, config: null, issues: pre.issues, questions: pre.questions, calls: calls,
                 slots: slots, mode: calls.length ? "ai" : "rules",
                 validation: { passed: false, errors: pre.issues.map(function (i) { return i.message; }) } };
      }
      var bankStep = slots.quiz_bank === "ai"
        ? P.makeBank(text, slots, calls).then(function (bank) {
            slots = Object.assign({}, slots, { quiz_bank: bank.id, gameplay: "quiz" });
            return bank;
          })
        : Promise.resolve(null);
      return bankStep.then(function (bank) {
        var cfg = P.buildConfig(text, slots, pre.regions[0], opts.currency, opts.locale);
        if (bank) {
          if (!cfg.meta) cfg.meta = {};
          cfg.meta.quiz_bank_title = bank.title;
          cfg.meta.quiz_theme = bank.theme;
          cfg.meta.quiz_bank_generated = !!bank.generated;
        }
        return P.writeCopy(cfg, calls).then(function (notes) {
          if (bank) {
            Object.keys(cfg.copy || {}).forEach(function (loc) {
              if (bank.title[loc] && isObj(cfg.copy[loc])) cfg.copy[loc].title = bank.title[loc];
            });
            if (!bank.generated) {
              notes = (notes || []).concat(["规则模式：题目沿用通用购物人格题库，只按本场主题改了标题；配置 AI key 后会按主题现写题目"]);
            }
          }
          finishCfg(cfg, calls);
          var v = ck().validate(cfg, { budget: opts.budget });
          return { status: "generated", config: cfg, issues: [], questions: [], calls: calls, slots: slots,
                   mode: calls.length ? "ai" : "rules", notes: notes,
                   validation: { passed: v.ok, errors: v.errors.map(function (e) { return e.message; }),
                                 warnings: v.warnings.map(function (w) { return w.message; }) }, check: v };
        });
      });
    });
  };

  P.modify = function (base, text, opts) {
    opts = opts || {};
    var liveStats = opts.live_stats || null, live = !!opts.live;
    var calls = [];
    var view = {};
    ["activity_id", "gameplay", "region", "locales", "default_locale", "time_window", "limits", "gameplay_rules"]
      .forEach(function (k) { view[k] = base[k] === undefined ? null : base[k]; });
    view.tiers = (base.tiers || []).map(function (t, i) {
      return { index: i, prize_id: t.prize_id, label: ck().rewardLabelZh(t.reward), probability: t.probability,
               stock_total: t.stock_total, reward: t.reward };
    });
    view.copy_keys = {};
    Object.keys(base.copy || {}).forEach(function (loc) { view.copy_keys[loc] = Object.keys(base.copy[loc] || {}).sort(); });
    if (liveStats) {
      view.live_issued = {};
      (liveStats.tiers || []).forEach(function (t) { view.live_issued[t.prize_id] = t.issued; });
    }
    return tryAi(function () {
      return O4.llm.jsonCall(O4.llm.systems.MODIFY,
                             "当前配置：\n" + JSON.stringify(view) + "\n\n修改需求：" + text,
                             "change_list", calls);
    }, function () { return off().modifyOps(base, text); }).then(function (out) {
      var ops = (out || {}).ops || [];
      if ((out || {}).questions && out.questions.length && !ops.length) {
        return { status: "clarification_required", config: null, calls: calls, questions: out.questions,
                 issues: out.questions.map(function (q) { return { path: "", type: "ambiguous", message: q }; }),
                 validation: { passed: false, errors: out.questions } };
      }
      var applied = ck().applyOps(base, ops);
      var next = applied.config;
      fixOffsets(base, next);
      return syncLocales(base, next, calls).then(function (copyNotes) {
        P.refreshAssumptionValues(next);
        var changes = ck().diff(base, next);
        var v = ck().validate(next, { live_stats: liveStats });
        var errors = applied.errors.map(function (e) { return e.message; })
          .concat(v.errors.map(function (e) { return e.message; }));
        return { status: "modified", config: next, changes: changes, ops: applied.applied, summary: (out || {}).summary_zh,
                 notes: copyNotes, risk: ck().classifyRisk(changes, live), calls: calls, issues: [], questions: [],
                 validation: { passed: !errors.length, errors: errors, warnings: v.warnings.map(function (w) { return w.message; }) },
                 check: v };
      });
    });
  };

  P.reuse = function (base, text) {
    var calls = [];
    var tw0 = base.time_window;
    var user = "原活动：" + base.activity_id + "（活动节点 " + ((base.meta || {}).event || "未知") +
               "，站点 " + base.region + "，" + base.gameplay + "，" + tw0.start + " ~ " + tw0.end +
               "，时区 " + tw0.timezone + "，语言 " + (base.locales || []).join(",") + "）\n\n复用需求：" + text;
    return tryAi(function () { return O4.llm.jsonCall(O4.llm.systems.REUSE, user, "reuse_params", calls); },
                 function () { return off().reuseParams(base, text); }).then(function (out) {
      out = out || {};
      var regions = uniq((out.target_sites || []).map(function (x) { return O4.sites.normRegion((x || {}).region); })
        .filter(function (r) { return r; }));
      if (regions.length !== 1 || !O4.sites.site(regions[0])) {
        var q = "要复用到哪一个站点？（一次只能复用到一个站点）";
        return { status: "clarification_required", config: null, calls: calls, questions: [q],
                 issues: [{ path: "region", type: "ambiguous", message: "目标站点不明确：" + (regions.length ? regions.join(",") : "未识别") }],
                 validation: { passed: false, errors: [q] } };
      }
      var target = O4.sites.site(regions[0]);
      var next = clone(base);
      next.source_prompt = text;
      next.region = target.region;
      if (next.meta) delete next.meta.currency;   // reused activity uses the target site's currency
      var A = (next.assumptions || []).filter(function (a) {
        return ["time_window", "time_window.timezone", "locales", "default_locale"].indexOf(a.path) < 0;
      });
      var dst = target.currency, want = String(out.currency || "").trim().toUpperCase();
      if (D.USD_RATE[want] !== undefined && want !== dst) {
        var q2 = "需求要求用 " + want + "，但" + target.name_zh + "的币种是 " + dst +
                 "，活动只能用站点币种。按 " + dst + " 设置奖品可以吗？";
        return { status: "clarification_required", config: null, calls: calls, questions: [q2],
                 issues: [{ path: "tiers[*].reward.currency", type: "conflict", message: q2 }],
                 validation: { passed: false, errors: [q2] } };
      }
      for (var i = 0; i < next.tiers.length; i++) {
        var t = next.tiers[i], r = t.reward || {}, src = r.currency;
        if (["coupon", "product"].indexOf(r.type) < 0 || !src || src === dst) continue;
        var nv = convert(r.value, src, dst), nm = convert(r.min_spend, src, dst);
        if (nv === null) {
          var q3 = "没有 " + src + "→" + dst + " 的参考汇率，第 " + (i + 1) + " 档奖品在" +
                   target.name_zh + "应该是多少 " + dst + "？";
          return { status: "clarification_required", config: null, calls: calls, questions: [q3],
                   issues: [{ path: "tiers[" + i + "].reward", type: "ambiguous", message: q3 }],
                   validation: { passed: false, errors: [q3] } };
        }
        var before = ck().rewardLabelZh(r);
        r.value = nv;
        r.currency = dst;
        if (r.min_spend !== null && r.min_spend !== undefined) r.min_spend = nm;
        t.prize_id = prizeId(i, r);
        A = A.filter(function (a) { return a.path !== "tiers[" + i + "].reward"; });
        A.push({ path: "tiers[" + i + "].reward", value: ck().rewardLabelZh(r),
                 reason: "复用到" + target.name_zh + "，币种由 " + src + " 换成 " + dst +
                         "：原「" + before + "」按参考汇率（" + rateNote(src, dst) + "）换算" +
                         ((r.min_spend !== null && r.min_spend !== undefined) ? "面值和门槛" : "面值") +
                         "并取整，请运营确认" });
      }
      var locs = (out.locales || []).map(localeNorm).filter(function (l) { return l; });
      if (locs.length) {
        next.locales = uniq(locs);
        if (next.locales.indexOf(next.default_locale) < 0) {
          next.default_locale = next.locales.indexOf(target.main_locale) >= 0 ? target.main_locale : next.locales[0];
        }
        if (next.locales.length > 1) {
          A.push({ path: "default_locale", value: next.default_locale,
                   reason: "需求要求 " + next.locales.join("、") + "，未指定默认语言，按" + target.name_zh + "主语言补全" });
        }
      } else {
        var prim = target.locales.map(function (l) { return l.split("-")[0]; });
        if (!(next.locales || []).every(function (l) { return prim.indexOf(l.split("-")[0]) >= 0; })) {
          next.locales = [target.main_locale];
          next.default_locale = target.main_locale;
          A.push({ path: "locales", value: target.main_locale,
                   reason: "原活动语言不适用于" + target.name_zh + "，按站点主语言替换" });
        }
      }
      var tzGiven = !!(out.timezone && O4.sites.validTz(out.timezone));
      var tz = tzGiven ? out.timezone
        : (tw0.timezone === target.default_timezone ? tw0.timezone : target.default_timezone);
      var st = out.start || {}, en = out.end || {}, filled = [];
      if (!tzGiven) filled.push("时区按" + target.name_zh + "默认时区 " + tz);
      var sd, ed, stime, etime;
      if (st.date || en.date) {
        sd = st.date || tw0.start.slice(0, 10);
        ed = en.date || tw0.end.slice(0, 10);
        stime = st.time || tw0.start.slice(11, 19);
        etime = en.time || tw0.end.slice(11, 19);
        if (!st.time) filled.push("开始时刻沿用原活动的当地 " + stime);
        if (!en.time) filled.push("结束时刻沿用原活动的当地 " + etime);
      } else {
        sd = tw0.start.slice(0, 10);
        ed = tw0.end.slice(0, 10);
        stime = tw0.start.slice(11, 19);
        etime = tw0.end.slice(11, 19);
        filled.push("日期与时刻沿用原活动的当地时间");
      }
      next.time_window = { start: O4.sites.localIso(sd, stime, tz), end: O4.sites.localIso(ed, etime, tz), timezone: tz };
      if (!tzGiven || !(st.time && en.time)) {
        A.push({ path: "time_window", value: "", reason: "复用时：" + filled.join("；") });
      }
      var ev = reuseEvent(out.event);
      if (!next.meta) next.meta = {};
      var meta = next.meta;
      if (ev) { meta.event = ev.name; meta.event_en = ev.en; }
      var slug = ev ? ev.slug : (String(base.activity_id || "").indexOf("_") >= 0 ? String(base.activity_id).split("_")[1] : "promo");
      next.activity_id = target.region.toLowerCase() + "_" + slug + "_" +
        ((next.gameplay_rules || {}).quiz_bank === D.QUIZ_BANKS.redflags ? "redflags" : next.gameplay) + "_2026";
      if (next.activity_id === base.activity_id) next.activity_id += "_copy";
      next.assumptions = A;
      meta.reused_from = base.activity_id;
      return P.writeCopy(next, calls).then(function (notes) {
        finishCfg(next, calls);
        var changes = ck().diff(base, next);
        var v = ck().validate(next);
        return { status: "reused", config: next, changes: changes, calls: calls, issues: [], questions: [], notes: notes,
                 risk: ck().classifyRisk(ck().scoredChanges(changes)),
                 validation: { passed: v.ok, errors: v.errors.map(function (e) { return e.message; }),
                               warnings: v.warnings.map(function (w) { return w.message; }) }, check: v };
      });
    });
  };

  O4.pipeline = P;
})(window.O4 = window.O4 || {});
