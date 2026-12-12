/* Browser port of app/core/configkit.py: validation, plain-language summary, cost, diff, risk.
 *
 * Kept line-for-line close to the Python so the two can be compared side by side. All the word
 * lists, currency tables and path patterns come from data.js (dumped out of configkit.py), so
 * only the logic lives here.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;
  var CK = {};

  var ARABIC_DIGITS = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5",
                        "٦": "6", "٧": "7", "٨": "8", "٩": "9",
                        "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5",
                        "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
  function latin(s) { return String(s).replace(/[٠-٩۰-۹]/g, function (c) { return ARABIC_DIGITS[c]; }); }
  function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function isInt(x) { return isNum(x) && x % 1 === 0; }
  function isObj(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
  function clone(x) { return x === undefined ? x : JSON.parse(JSON.stringify(x)); }
  CK.isNum = isNum; CK.isInt = isInt; CK.isObj = isObj; CK.clone = clone; CK.reEsc = reEsc;

  function deepEqual(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    if (isObj(a) && isObj(b)) {
      var ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (var j = 0; j < ka.length; j++) {
        if (!Object.prototype.hasOwnProperty.call(b, ka[j]) || !deepEqual(a[ka[j]], b[ka[j]])) return false;
      }
      return true;
    }
    if (a === null || b === null || a === undefined || b === undefined) return a === b || (a == null && b == null);
    return false;
  }
  CK.deepEqual = deepEqual;

  // --------------------------------------------------------------------- paths
  CK.parsePath = function (path) {
    var toks = [], parts = String(path).split(".");
    for (var i = 0; i < parts.length; i++) {
      var m = /^([^[\]]+)((\[\d+\])*)$/.exec(parts[i]);
      if (!m) throw new Error("bad path: " + path);
      toks.push(m[1]);
      var idx = m[2].match(/\[(\d+)\]/g) || [];
      for (var j = 0; j < idx.length; j++) toks.push(Number(idx[j].slice(1, -1)));
    }
    return toks;
  };

  CK.getPath = function (obj, path, dflt) {
    var cur = obj, toks = CK.parsePath(path);
    for (var i = 0; i < toks.length; i++) {
      if (cur === null || cur === undefined) return dflt;
      cur = cur[toks[i]];
      if (cur === undefined) return dflt;
    }
    return cur;
  };

  CK.setPath = function (obj, path, value) {
    var toks = CK.parsePath(path), cur = obj;
    for (var i = 0; i < toks.length - 1; i++) {
      var t = toks[i], nxt = toks[i + 1];
      if (typeof t === "number") cur = cur[t];
      else {
        if (cur[t] === undefined || cur[t] === null) cur[t] = typeof nxt === "number" ? [] : {};
        cur = cur[t];
      }
    }
    cur[toks[toks.length - 1]] = value;
  };

  // --------------------------------------------------------------------- export
  CK.toMinimal = function (cfg) {
    var lim = cfg.limits || {}, tw = cfg.time_window || {};
    return { activity_id: cfg.activity_id,
             per_user_draws: lim.per_user_draws === undefined ? null : lim.per_user_draws,
             per_user_wins: lim.per_user_wins === undefined ? null : lim.per_user_wins,
             time_window: { start: tw.start === undefined ? null : tw.start, end: tw.end === undefined ? null : tw.end },
             tiers: (cfg.tiers || []).map(function (t) {
               return { prize_id: t.prize_id, probability: t.probability, stock_total: t.stock_total };
             }) };
  };

  // --------------------------------------------------------------------- naming
  // JS has no int/float split, so a whole number already prints without a trailing ".0"
  function numText(v) { return v === null || v === undefined ? "" : String(v); }

  CK.money = function (value, currency) {
    if (value === null || value === undefined) return "?";
    var sym = D.CURRENCY_SYMBOL[currency];
    if (!sym) return value + " " + (currency || "");
    // symbols that end in a letter (kr, CHF, $MXN) take a space before the number
    return /[a-zA-Z]$/.test(sym) ? sym + " " + value : sym + String(value);
  };

  CK.rewardLabelZh = function (r) {
    r = r || {};
    var t = r.type, v = r.value, cur = r.currency, vs = numText(v);
    if (t === "coupon") {
      var s = vs + " " + (D.CURRENCY_ZH[cur] || cur || "") + "券";
      if (r.min_spend) s += "（满 " + numText(r.min_spend) + " 可用）";
      return s;
    }
    if (t === "product") return vs + " " + (D.CURRENCY_ZH[cur] || cur || "") + " 购指定商品";
    if (t === "points") return vs + " 积分";
    if (t === "free_shipping") return "免邮券";
    if (t === "gift") return "实物小礼品";
    return String(t);
  };

  CK.rewardLabelEn = function (r) {
    r = r || {};
    var t = r.type, v = r.value, cur = r.currency;
    if (t === "coupon") {
      var s = CK.money(v, cur) + " off";
      if (r.min_spend) s += " orders " + CK.money(r.min_spend, cur) + "+";
      return s;
    }
    if (t === "product") return "Featured item for " + CK.money(v, cur);
    if (t === "points") return numText(v) + " points";
    if (t === "free_shipping") return "Free shipping";
    if (t === "gift") return "Surprise gift";
    return String(t);
  };

  CK.rewardLabelEs = function (r) {
    r = r || {};
    var t = r.type, v = r.value, cur = r.currency;
    if (t === "coupon") {
      var s = "Cupón de " + CK.money(v, cur);
      if (r.min_spend) s += " en compras desde " + CK.money(r.min_spend, cur);
      return s;
    }
    if (t === "product") return "Producto destacado por " + CK.money(v, cur);
    if (t === "points") return numText(v) + " puntos";
    if (t === "free_shipping") return "Envío gratis";
    if (t === "gift") return "Regalo sorpresa";
    return String(t);
  };

  CK.pct = function (p) {
    var v = (p * 100).toFixed(2);
    v = v.replace(/0+$/, "").replace(/\.$/, "");
    return v + "%";
  };

  // --------------------------------------------------------------------- copy check
  CK.checkCopy = function (cfg) {
    var errors = [], tiers = cfg.tiers || [], moneyValues = {};
    tiers.forEach(function (t) {
      var r = t.reward || {};
      ["value", "min_spend"].forEach(function (k) { if (isNum(r[k])) moneyValues[Number(r[k])] = 1; });
    });
    var texts = [];
    Object.keys(cfg.copy || {}).forEach(function (loc) {
      var c = (cfg.copy || {})[loc];
      if (!isObj(c)) return;
      Object.keys(c).forEach(function (k) {
        var v = c[k];
        if (typeof v === "string") texts.push(["copy." + loc + "." + k, v]);
        else if (Array.isArray(v)) v.forEach(function (s, i) { if (typeof s === "string") texts.push(["copy." + loc + "." + k + "[" + i + "]", s]); });
      });
    });
    var np = ((cfg.no_prize || {}).i18n) || {};
    Object.keys(np).forEach(function (loc) {
      if (isObj(np[loc]) && typeof np[loc].text === "string") texts.push(["no_prize.i18n." + loc + ".text", np[loc].text]);
    });
    tiers.forEach(function (t, i) {
      var i18n = t.i18n || {};
      Object.keys(i18n).forEach(function (loc) {
        var c = i18n[loc];
        if (!isObj(c) || typeof c.name !== "string") return;
        texts.push(["tiers[" + i + "].i18n." + loc + ".name", c.name]);
        var r = t.reward || {};
        if (["coupon", "product", "points"].indexOf(r.type) >= 0 && isNum(r.value)) {
          var nums = (latin(c.name).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (n) { return Number(n.replace(/,/g, "")); });
          if (nums.indexOf(Number(r.value)) < 0) {
            errors.push({ path: "tiers[" + i + "].i18n." + loc + ".name",
                          message: "奖品名称“" + c.name + "”与配置面值 " + r.value + " 不一致" });
          }
        }
      });
    });
    var symRe = "(?:R\\$|A\\$|S\\$|C\\$|MX\\$|[$€£¥₹₩])";
    var words = [];
    Object.keys(D.CURRENCY_WORDS).forEach(function (k) { D.CURRENCY_WORDS[k].forEach(function (w) { if (words.indexOf(w) < 0) words.push(w); }); });
    words.sort(function (a, b) { return b.length - a.length; });
    var wordRe = words.map(reEsc).join("|");
    var pats = [
      { re: new RegExp(symRe + "\\s?(\\d[\\d,]*(?:\\.\\d+)?)", "g"), num: 1, lead: 0 },
      { re: new RegExp("(\\d[\\d,]*(?:\\.\\d+)?)\\s?(?:" + wordRe + ")(?![a-z])", "gi"), num: 1, lead: 0 },
      // Python uses a (?<![a-z]) lookbehind here; a captured leading char keeps older Safari working
      { re: new RegExp("(^|[^a-z])(?:" + wordRe + ")\\s?(\\d[\\d,]*(?:\\.\\d+)?)", "gi"), num: 2, lead: 1 }
    ];
    texts.forEach(function (pair) {
      var path = pair[0], text = pair[1], low = latin(text.toLowerCase());
      D.PROMISE_WORDS.forEach(function (w) {
        if (low.indexOf(w) >= 0) {
          errors.push({ path: path, message: "文案含有许诺性表达“" + w + "”，可能向用户许诺未抽中的奖品" });
        }
      });
      pats.forEach(function (p) {
        p.re.lastIndex = 0;
        var m;
        while ((m = p.re.exec(low)) !== null) {
          if (m[0].length === 0) { p.re.lastIndex++; continue; }
          var n = Number(String(m[p.num]).replace(/,/g, ""));
          if (isNaN(n)) continue;
          if (!moneyValues[n]) {
            var shown = (p.lead ? m[0].slice((m[p.lead] || "").length) : m[0]).trim();
            errors.push({ path: path, message: "文案中的金额 " + shown + " 在奖品配置里不存在（“" + text.slice(0, 60) + "”）" });
          }
        }
      });
    });
    return errors;
  };

  // --------------------------------------------------------------------- validation
  CK.validate = function (cfg, opts) {
    opts = opts || {};
    var budget = opts.budget === undefined ? null : opts.budget;
    var liveStats = opts.live_stats || null;
    var now = opts.now || new Date();
    var errors = [], warnings = [];
    function err(path, msg) { errors.push({ path: path, message: msg }); }
    function warn(path, msg) { warnings.push({ path: path, message: msg }); }

    if (!isObj(cfg)) return { ok: false, errors: [{ path: "", message: "配置必须是 JSON 对象" }], warnings: [] };
    try { O4.engine.parseRuntimeConfig(cfg); }
    catch (e) { err("", "发奖引擎无法加载：" + e.message); }
    var tiers = cfg.tiers || [];
    var psum = 0;
    tiers.forEach(function (t) { if (isNum(t.probability)) psum += t.probability; });
    if (psum > 1 + 1e-9) err("tiers[*].probability", "各档中奖概率之和为 " + (psum * 100).toFixed(1) + "%，超过 100%");
    var g = cfg.gameplay;
    if (typeof g !== "string" || !g) err("gameplay", "缺少玩法类型");
    var s = O4.sites.site(cfg.region);
    if (!s && !(typeof cfg.region === "string" && /^[A-Z]{2}$/.test(cfg.region))) {
      err("region", "站点代码 " + JSON.stringify(cfg.region === undefined ? null : cfg.region) + " 不在站点表中");
    }
    var localeRe = new RegExp(D.LOCALE_RE);
    var locs = cfg.locales;
    if (!Array.isArray(locs) || !locs.length || !locs.every(function (x) { return typeof x === "string" && localeRe.test(x); })) {
      err("locales", "locales 必须是非空的 BCP 47 语言标签数组");
      locs = [];
    }
    if (locs.indexOf(cfg.default_locale) < 0) {
      err("default_locale", "默认语言 " + JSON.stringify(cfg.default_locale === undefined ? null : cfg.default_locale) + " 不在 locales 中");
    }
    Object.keys(cfg.copy || {}).forEach(function (loc) {
      if (locs.indexOf(loc) < 0) err("copy." + loc, "文案语言 " + loc + " 不在 locales 中");
    });
    tiers.forEach(function (t, i) {
      Object.keys(t.i18n || {}).forEach(function (loc) {
        if (locs.indexOf(loc) < 0) err("tiers[" + i + "].i18n." + loc, "奖品名称语言 " + loc + " 不在 locales 中");
      });
    });
    var tw = cfg.time_window || {}, tzname = tw.timezone;
    if (!O4.sites.validTz(tzname)) {
      err("time_window.timezone", "时区 " + JSON.stringify(tzname === undefined ? null : tzname) + " 不是有效的 IANA 时区名");
    } else {
      ["start", "end"].forEach(function (k) {
        try {
          if (O4.sites.offsetMatches(tw[k], tzname) === false) {
            err("time_window." + k, tw[k] + " 的偏移量与 " + tzname + " 当时的实际偏移不一致");
          }
        } catch (e) { /* unparsable times are reported by the engine check above */ }
      });
    }
    try {
      var start = O4.sites.parseTs(tw.start), end = O4.sites.parseTs(tw.end);
      if (end < now) {
        warn("time_window", "活动时间（" + String(tw.start).slice(0, 10) + " 至 " + String(tw.end).slice(0, 10) +
             "）已经过去；如果指的是明年，请改成 2027 年");
      } else if (start < now && now < end) {
        warn("time_window", "活动开始时间早于现在，发布后立即生效");
      }
    } catch (e) { /* reported above */ }
    var lim = cfg.limits || {}, pud = lim.per_user_draws, puw = lim.per_user_wins;
    if (["none", "daily"].indexOf(lim.reset_period) < 0) err("limits.reset_period", "reset_period 只能是 none 或 daily");
    if (isNum(pud) && isNum(puw) && puw > pud) {
      err("limits.per_user_wins", "中奖上限（" + puw + "）大于参与次数上限（" + pud + "）");
    }
    var rules = cfg.gameplay_rules || {};
    Object.keys(D.STD_RULE_KEYS).forEach(function (k) {
      var lo = D.STD_RULE_KEYS[k];
      if (Object.prototype.hasOwnProperty.call(rules, k) && (!isInt(rules[k]) || rules[k] < lo)) {
        err("gameplay_rules." + k, k + " 必须是 ≥ " + lo + " 的整数");
      }
    });
    if (rules.share_bonus_draws) {
      warn("gameplay_rules.share_bonus_draws", "分享后奖励抽奖次数，可能被平台视为诱导分享；建议只把分享做成可选，并在规则页说明");
    }
    var chosen = (cfg.meta || {}).currency;
    var cur = chosen || (s ? s.currency : null);
    var curName = chosen ? "活动币种" : "站点币种";
    tiers.forEach(function (t, i) {
      var r = t.reward || {}, rt = r.type;
      if (D.REWARD_TYPES.indexOf(rt) < 0) {
        err("tiers[" + i + "].reward.type", "权益类型 " + JSON.stringify(rt === undefined ? null : rt) + " 不合法");
        return;
      }
      if (!isNum(r.value) || r.value <= 0) err("tiers[" + i + "].reward.value", "权益数值必须是正数");
      if (rt === "coupon" || rt === "product") {
        if (!r.currency) err("tiers[" + i + "].reward.currency", "优惠券和指定商品必须写币种");
        else if (cur && r.currency !== cur) {
          err("tiers[" + i + "].reward.currency", "币种 " + r.currency + " 与" + curName + " " + cur + " 不一致");
        }
      } else if (r.currency) {
        err("tiers[" + i + "].reward.currency", rt + " 类型的奖品不写币种");
      }
      if (rt === "coupon" && isNum(r.min_spend) && isNum(r.value) && r.min_spend < r.value) {
        warn("tiers[" + i + "].reward.min_spend", "使用门槛低于券面值，相当于白送");
      }
    });
    if (tiers.length >= 2) {
      var v0 = tiers[0].reward || {}, v1 = tiers[1].reward || {};
      if (v0.type === "coupon" && v1.type === "coupon" && isNum(tiers[0].probability) && isNum(tiers[1].probability)) {
        if (tiers[0].probability > tiers[1].probability && (v0.value || 0) > (v1.value || 0)) {
          warn("tiers[0].probability", "头奖概率高于二等奖，成本风险较高");
        }
      }
    }
    if (!Array.isArray(cfg.assumptions)) {
      err("assumptions", "assumptions 必须是数组（没有补全时写空数组）");
    } else {
      cfg.assumptions.forEach(function (a, i) {
        var ok = isObj(a) && ["path", "value", "reason"].every(function (k) { return typeof a[k] === "string" && a[k]; });
        if (!ok) err("assumptions[" + i + "]", "每条补全声明需要 path、value、reason");
      });
    }
    CK.checkCopy(cfg).forEach(function (e) { err(e.path, e.message); });
    if (liveStats) {
      var issued = {};
      (liveStats.tiers || []).forEach(function (t) { issued[t.prize_id] = t.issued; });
      tiers.forEach(function (t, i) {
        if (isNum(t.stock_total) && t.stock_total < (issued[t.prize_id] || 0)) {
          err("tiers[" + i + "].stock_total", "库存 " + t.stock_total + " 低于已发放的 " + issued[t.prize_id] + " 份");
        }
      });
    }
    if (budget !== null && budget !== undefined) {
      var worst = CK.costEstimate(cfg).worst_case_money[cur || ""] || 0;
      if (worst > budget) {
        err("tiers[*].stock_total", "最坏情况成本 " + CK.money(worst, cur) + " 超过预算 " + CK.money(budget, cur));
      }
    }
    return { ok: !errors.length, errors: errors, warnings: warnings };
  };

  // --------------------------------------------------------------------- summary & cost
  function dateLocal(ts) {
    try {
      var s = String(ts);
      return s.slice(0, 10) + " " + s.slice(11, 16);
    } catch (e) { return String(ts); }
  }

  CK.ruleSummaryZh = function (cfg) {
    cfg = cfg || {};
    var s = O4.sites.site(cfg.region) || {}, lim = cfg.limits || {}, tw = cfg.time_window || {};
    var rules = cfg.gameplay_rules || {}, g = cfg.gameplay, lines = [];
    lines.push((s.name_zh || cfg.region) + " · " + (D.GAMEPLAYS[g] || g) + "：" + dateLocal(tw.start) +
               " 至 " + dateLocal(tw.end) + "（" + tw.timezone + " 当地时间）。");
    var how = {
      checkin: "连续签到 " + (rules.checkin_days_required === undefined ? "?" : rules.checkin_days_required) + " 天后获得抽奖机会",
      group_buy: (rules.group_size === undefined ? "?" : rules.group_size) + " 人成团后开奖" +
                 (rules.leader_bonus_draws ? "，团长额外 " + rules.leader_bonus_draws + " 次" : ""),
      assist: "邀请满 " + (rules.invite_required === undefined ? "?" : rules.invite_required) + " 位好友助力后可以抽奖",
      quiz: "答完测试题后开盒抽奖" +
            (rules.share_bonus_draws ? "，分享结果额外 " + rules.share_bonus_draws + " 次" : "")
    }[g];
    if (how) lines.push(how + "。");
    var per = lim.reset_period === "daily" ? "每天" : "整场";
    var wins = (lim.per_user_wins === null || lim.per_user_wins === undefined)
      ? "不限中奖次数" : "整场最多中奖 " + lim.per_user_wins + " 次";
    lines.push("每人" + per + " " + lim.per_user_draws + " 次机会，" + wins + "。");
    var psum = 0, parts = [];
    (cfg.tiers || []).forEach(function (t, i) {
      var p = t.probability || 0;
      psum += p;
      var mark = i < 8 ? "①②③④⑤⑥⑦⑧"[i] : String(i + 1);
      parts.push(mark + " " + CK.rewardLabelZh(t.reward) + "：" + t.stock_total + " 份，单次中奖概率 " + CK.pct(p));
    });
    lines.push("奖品 " + parts.length + " 档——" + parts.join("；") + "。");
    lines.push("未中奖概率 " + CK.pct(Math.max(0, 1 - psum)) +
               "；某档发完后，原本抽中该档的结果记为未中奖，不会改发其他档。");
    return lines.join("\n");
  };

  CK.costEstimate = function (cfg, redemption, participants) {
    redemption = redemption === undefined ? 0.6 : redemption;
    var lim = cfg.limits || {}, tiers = cfg.tiers || [];
    var psum = 0;
    tiers.forEach(function (t) { psum += t.probability || 0; });
    var worst = {}, expected = {}, points = 0, freeShip = 0, products = 0, gifts = 0;
    var pud = lim.per_user_draws || 1;
    if (participants === undefined || participants === null) {
      var need = [];
      tiers.forEach(function (t) { if ((t.probability || 0) > 0 && t.stock_total) need.push(t.stock_total / t.probability); });
      var draws0 = need.length ? Math.trunc(Math.min.apply(null, need)) : 0;
      participants = draws0 ? Math.max(1, Math.ceil(draws0 / pud)) : 0;
    }
    var draws = participants * pud;
    tiers.forEach(function (t) {
      var r = t.reward || {}, stock = t.stock_total || 0, p = t.probability || 0;
      var expIssued = Math.min(stock, draws * p);
      if (r.type === "coupon") {
        var c = r.currency || "?";
        worst[c] = (worst[c] || 0) + stock * (r.value || 0);
        expected[c] = (expected[c] || 0) + expIssued * (r.value || 0) * redemption;
      } else if (r.type === "points") points += stock * (r.value || 0);
      else if (r.type === "free_shipping") freeShip += stock;
      else if (r.type === "product") products += stock;
      else if (r.type === "gift") gifts += stock;
    });
    function round2(o) { var out = {}; Object.keys(o).forEach(function (k) { out[k] = Math.round(o[k] * 100) / 100; }); return out; }
    return { worst_case_money: round2(worst), expected_money: round2(expected),
             points_total: points, free_shipping_total: freeShip, product_slots: products, gift_total: gifts,
             assumed_participants: participants, assumed_draws: draws, redemption_rate: redemption,
             overall_win_rate: Math.round(psum * 10000) / 10000,
             notes: ["最坏情况 = 各档库存 × 面值之和（券类）",
                     "期望成本 = 预估参与次数 × 中奖率 × 面值 × 核销率 " + Math.round(redemption * 100) + "%",
                     "预估参与人数按“最稀缺一档恰好发完”估算，可在业务给出目标人数后替换"] };
  };

  // --------------------------------------------------------------------- diff & change ops
  CK.diff = function (a, b, path) {
    path = path || "";
    var out = [];
    if (isObj(a) && isObj(b)) {
      var ka = Object.keys(a), kb = Object.keys(b), seen = {}, all = [];
      ka.concat(kb).forEach(function (k) { if (!seen[k]) { seen[k] = 1; all.push(k); } });
      // same ordering as configkit.diff: keys of `a` in their own order first, then the rest alphabetically
      all.sort(function (x, y) {
        var ix = ka.indexOf(x), iy = ka.indexOf(y);
        if (ix < 0) ix = 1e6;
        if (iy < 0) iy = 1e6;
        if (ix !== iy) return ix - iy;
        return x < y ? -1 : x > y ? 1 : 0;
      });
      all.forEach(function (k) {
        var p = path ? path + "." + k : k;
        if (!Object.prototype.hasOwnProperty.call(a, k)) out.push({ path: p, before: null, after: b[k] });
        else if (!Object.prototype.hasOwnProperty.call(b, k)) out.push({ path: p, before: a[k], after: null });
        else out = out.concat(CK.diff(a[k], b[k], p));
      });
      return out;
    }
    var listish = Array.isArray(a) && Array.isArray(b) &&
      (path === "tiers" || path === "assumptions" ||
       (a.length === b.length && a.concat(b).every(function (x) { return isObj(x); })));
    if (listish) {
      for (var i = 0; i < Math.max(a.length, b.length); i++) {
        var p2 = path + "[" + i + "]";
        if (i >= a.length) out.push({ path: p2, before: null, after: b[i] });
        else if (i >= b.length) out.push({ path: p2, before: a[i], after: null });
        else out = out.concat(CK.diff(a[i], b[i], p2));
      }
      return out;
    }
    if (!deepEqual(a, b)) out.push({ path: path, before: a === undefined ? null : a, after: b === undefined ? null : b });
    return out;
  };

  CK.scoredChanges = function (changes) {
    return (changes || []).filter(function (c) {
      var head = String(c.path).split(".")[0].split("[")[0];
      return D.SCORED_PREFIXES.indexOf(head) >= 0 && c.path.indexOf(".i18n.") < 0 && c.path.indexOf(".display") < 0;
    });
  };

  CK.applyOps = function (cfg, ops) {
    var out = clone(cfg), applied = [], errors = [];
    (ops || []).forEach(function (op) {
      var kind = op.op, path = op.path;
      try {
        if (kind === "set") CK.setPath(out, path, op.value === undefined ? null : op.value);
        else if (kind === "increase" || kind === "decrease") {
          var cur = CK.getPath(out, path), by = op.by;
          if (!isNum(cur) || !isNum(by)) throw new Error(path + " 不是数值，无法增减");
          CK.setPath(out, path, kind === "increase" ? cur + by : cur - by);
        } else if (kind === "append_tier") {
          if (!out.tiers) out.tiers = [];
          out.tiers.push(op.tier);
        } else if (kind === "remove_tier") {
          var idx = Number(op.index);
          if (!out.tiers || !(idx >= 0 && idx < out.tiers.length)) throw new Error("档位不存在");
          out.tiers.splice(idx, 1);
        } else throw new Error("未知操作 " + JSON.stringify(kind === undefined ? null : kind));
        applied.push(op);
      } catch (e) {
        errors.push({ path: path || "", message: "无法执行改动：" + e.message });
      }
    });
    return { config: out, applied: applied, errors: errors };
  };

  CK.classifyRisk = function (changes, live) {
    var reasons = [], approval = false, shrink = false;
    (changes || []).forEach(function (c) {
      var p = String(c.path), b = c.before, a = c.after;
      // every MONEY_PATTERNS entry is anchored with ^, so this is configkit's re.match test
      if (D.MONEY_PATTERNS.some(function (pat) { return new RegExp(pat).test(p); })) {
        approval = true;
        reasons.push("涉钱字段：" + p);
      }
      if ((isNum(b) && isNum(a) && a < b && /stock_total|per_user_draws|per_user_wins/.test(p)) ||
          (a === null && b !== null && b !== undefined)) shrink = true;
      if (p.indexOf("copy.") === 0 || p.indexOf(".i18n.") >= 0 || p.indexOf("no_prize") === 0) reasons.push("对外文案：" + p);
    });
    if (shrink) reasons.push("缩减类改动（降库存 / 减次数 / 删档位）");
    if (live) { approval = true; reasons.push("活动进行中的修改"); }
    var uniq = [];
    reasons.forEach(function (r) { if (uniq.indexOf(r) < 0) uniq.push(r); });
    uniq.sort();
    return { confirm: !!(changes || []).length, approval: approval, reasons: uniq };
  };

  O4.ck = CK;
})(window.O4 = window.O4 || {});
