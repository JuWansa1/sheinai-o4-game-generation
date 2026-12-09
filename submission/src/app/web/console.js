(function () {
  "use strict";
  var $main = document.getElementById("main");
  var $modal = document.getElementById("modal");
  var $toast = document.getElementById("toast");
  var GP = { wheel: "转盘", scratch: "刮刮卡", checkin: "签到", group_buy: "拼团", quiz: "测试导购", mystery_box: "盲盒", calendar: "倒数日历", assist: "好友助力" };
  var KIND = { create: "新建活动", modify: "一句话修改", reuse: "跨站点复用", rollback: "版本回滚", "import": "导入配置" };
  var STATE = { draft: ["草稿 · 待确认", "blue"], pending_approval: ["待审批", "warn"], published: ["已发布", "ok"], rejected: ["已驳回", "err"] };
  var WIN = { open: ["进行中", "ok"], not_started: ["未开始", "blue"], ended: ["已结束", ""] };
  var RT = { coupon: "券", product: "商品", points: "积分", free_shipping: "免邮", gift: "实物" };
  var EXAMPLES = [
    "给美国站做一个黑五购物人格测试，6 道题测完开盲盒，奖品 10 美元券 20 张、5 美元券 100 张、免邮 500 份，每人每天 2 次，整场最多中 1 次，英语和中文。",
    "美国站黑五刮刮卡，11 月 27 日零点开始到 11 月 30 日，纽约时间，每人每天刮 2 次，最多中 1 次，奖品分三档：50 美元券 100 张、10 美元券 500 张、免邮券 2000 张。",
    "澳大利亚站年中清仓转盘，6 月 15 日到 6 月 21 日，悉尼时间，每人 5 次，不限中奖次数，奖品 10 澳元券 300 张、免邮 1500 张，主色调热烈一点。",
    "墨西哥站返校季做一个惊喜盲盒，每人每天可以开 1 个，整场最多中 1 次，奖品分三档从高到低：100 墨西哥比索券 150 张、30 比索券 600 张、积分 200 点共 3000 份，活动从 8 月 10 日到 8 月 20 日，西班牙语。",
    "德国站双 12 转盘，12 月 10 日到 12 日，每人 3 次机会，头奖中奖率 60%、二等奖 30%、三等奖 20%。",
    "加拿大和法国站一起做黑五转盘，法语和英语，每人 3 次。"
  ];
  var MOD_EXAMPLES = ["头奖库存追加 30 份", "每人参与次数改为 3 次", "活动延长到 12 月 10 日", "二等奖概率改为 10%"];
  var REUSE_EXAMPLES = ["复制一份给英国站用于新年倒计时，12 月 26 日到 12 月 31 日，伦敦时间", "复制到澳大利亚站，币种换成澳元，时间保持不变"];
  var CURRENCIES = ["USD", "CAD", "MXN", "EUR", "GBP", "CHF"];
  var CUR_ZH = { USD: "美元", CAD: "加元", MXN: "墨西哥比索", EUR: "欧元", GBP: "英镑", CHF: "瑞士法郎" };
  var LOC_ZH = { en: "英语", es: "西班牙语", zh: "中文" };
  var S = { health: null, parse: null, pick: null, text: "", tab: "summary", currency: "", locale: "", fix: null, split: null };

  // 给人看的活动名：优先中文标题，其次默认语言标题；活动 ID 只作为小字备注（ID 是给系统用的）
  var SITE_ZH = { US: "美国站", CA: "加拿大站", MX: "墨西哥站", GB: "英国站", FR: "法国站", DE: "德国站", ES: "西班牙站", IT: "意大利站", NL: "荷兰站", AU: "澳大利亚站", JP: "日本站", BR: "巴西站", SA: "沙特站", AE: "阿联酋站", MENA: "中东站", PL: "波兰站", SE: "瑞典站", IE: "爱尔兰站", IN: "印度站", ID: "印尼站" };
  function actName(cfg) {
    if (!cfg) return "";
    var c = cfg.copy || {}, t = (c.zh || {}).title || (c[cfg.default_locale] || {}).title || "";
    return (SITE_ZH[cfg.region] || cfg.region || "") + (t ? " · " + t : "");
  }
  function idTag(id) { return '<span class="act-id" title="活动 ID">' + esc(id) + "</span>"; }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function badge(pair) { return '<span class="badge ' + (pair[1] || "") + '">' + esc(pair[0]) + "</span>"; }
  function money(obj) { var k = Object.keys(obj || {}); return k.length ? k.map(function (c) { return c + " " + Number(obj[c]).toLocaleString(); }).join(" + ") : "—"; }
  function pct(p) { return p == null ? "—" : (Math.round(p * 10000) / 100) + "%"; }
  function short(v) {
    if (v === null || v === undefined) return '<span class="muted">（无）</span>';
    var s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return esc(s.length > 120 ? s.slice(0, 117) + "…" : s);
  }
  function reward(r) {
    if (!r) return "—";
    if (r.type === "coupon") return r.value + " " + (r.currency || "") + " 券" + (r.min_spend ? "（满 " + r.min_spend + "）" : "");
    if (r.type === "product") return r.value + " " + (r.currency || "") + " 商品";
    if (r.type === "points") return r.value + " 积分";
    return RT[r.type] || r.type;
  }
  function toast(msg, err) {
    $toast.textContent = msg; $toast.className = "toast" + (err ? " err" : "");
    clearTimeout(toast.t); toast.t = setTimeout(function () { $toast.className = "toast hidden"; }, 3200);
  }
  function api(path, body) {
    var opt = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
    return fetch(path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.message || d.error || ("HTTP " + r.status)); e.data = d; throw e; }
        return d;
      });
    });
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' + (label || "处理中"); }
    else { btn.disabled = false; btn.innerHTML = btn.dataset.label || btn.innerHTML; }
  }
  function fail(e) { toast(e.message || "出错了", true); }

  // ------------------------------------------------------------------ router
  // 顶栏「用户视角」跟着当前在做的事走：
  // 正在设计（草稿页）→ 整页打开这份草稿的用户端预览；在某场活动的数据页 → 打开这场活动；
  // 其他时候 → 最近一次发布的活动。不写死任何一场。
  function setUserView(parts) {
    var a = document.getElementById("userview");
    if (!a) return;
    function put(href, label, tip) { a.href = href; a.textContent = label; a.title = tip; }
    if (parts[0] === "draft" && parts[1]) return put("/play?draft=" + encodeURIComponent(parts[1]), "用户视角 · 预览本草稿 ↗", "整页打开这份草稿的用户端，抽奖为模拟，不消耗库存");
    if (parts[0] === "act" && parts[1]) return put("/play?activity_id=" + encodeURIComponent(parts[1]), "用户视角 ↗", "用消费者的视角打开这场活动");
    put("/play", "用户视角 ↗", "打开最近一次发布的活动");
    api("/api/console/activities").then(function (d) {
      // 服务端按最近发布时间排序；跳过没改过的手写示例，没有运营发布的活动时退回用户端首页活动
      var mine = (d.activities || []).filter(function (x) { return !x.seed; });
      var latest = mine[0] || (d.activities || []).filter(function (x) { return x.activity_id === d.featured; })[0];
      var now = (location.hash.replace(/^#/, "") || "new").split("/")[0];
      if (latest && now !== "draft" && now !== "act") put("/play?activity_id=" + encodeURIComponent(latest.activity_id), "用户视角 ↗", "打开最近一次发布的活动：" + (latest.title || latest.activity_id));
    }).catch(function () {});
  }

  function route() {
    var h = location.hash.replace(/^#/, "") || "new";
    var parts = h.split("/");
    setUserView(parts);
    document.querySelectorAll("[data-nav]").forEach(function (a) { a.classList.toggle("on", a.dataset.nav === parts[0] || (parts[0] === "act" && a.dataset.nav === "list")); });
    if (parts[0] === "list") return viewList();
    if (parts[0] === "act") return viewActivity(parts[1]);
    if (parts[0] === "draft") return api("/api/console/drafts/" + parts[1]).then(viewDraft).catch(fail);
    viewNew();
  }
  window.addEventListener("hashchange", route);

  // 把解析模式写进页面上的空位（新建活动页副标题下面）；健康检查和页面谁先好都没关系
  function paintModeLine() {
    var m = S.modeLine, el = document.querySelector("[data-mode-line]");
    if (!m || !el) return;
    el.className = "mode-line" + (m.ai ? " ai" : "");
    el.textContent = m.text;
    el.title = m.title;
  }

  function loadHealth() {
    return api("/api/console/health").then(function (h) {
      S.health = h;

      // 解析模式说明：文字和判断不变，只是不再写进顶栏，而是写进新建活动页副标题下面那一条
      S.modeLine = {
        ai: h.mode === "ai",
        text: h.mode === "ai" ? "AI 解析 · " + h.model : "规则解析模式（无需 AI）",
        title: h.mode === "ai" ? "一句话由 AI 解析，失败时自动退回内置规则" : "需求解析与文案由内置规则和模板完成；配置了可用的 AI key 后会自动切换"
      };
      paintModeLine();
    }).catch(function () {});
  }

  // ------------------------------------------------------------------ new activity
  function viewNew() {
    $main.innerHTML =
      '<h1>一句话配置一场活动</h1><ul class="lead lead-list"><li>说清站点、玩法、时间、次数和奖品；没说的系统会按规则补全，并在“系统补全”里标出来让你核对。</li><li data-mode-line></li></ul>' +
      '<div class="card"><textarea id="txt" placeholder="例如：美国站黑五刮刮卡，11 月 27 日到 30 日，每人每天 2 次，奖品 50 美元券 100 张、免邮 2000 张">' + esc(S.text) + "</textarea>" +
      '<div class="chips">' + EXAMPLES.map(function (e, i) { return '<span class="chip' + (i === 0 ? " hl" : "") + '" data-ex="' + i + '" title="' + esc(e) + '">示例 ' + (i + 1) + "：" + esc(e.slice(0, 22)) + "…</span>"; }).join("") + "</div>" +
      '<div class="row" style="margin-top:14px"><div class="row grow"><span class="muted small">预算上限（可选）</span><input id="budget" type="number" min="0" style="width:140px" placeholder="不填则不检查"></div>' +
      '<button class="btn primary" id="parse">解析需求</button></div></div><div id="parsed"></div>';
    $main.querySelectorAll("[data-ex]").forEach(function (c) { c.onclick = function () { document.getElementById("txt").value = EXAMPLES[+c.dataset.ex]; }; });
    document.getElementById("parse").onclick = doParse;
    paintModeLine();
    if (S.parse) renderParsed();
  }

  function doParse() {
    var btn = document.getElementById("parse");
    S.text = document.getElementById("txt").value.trim();
    if (!S.text) return toast("先写一句话需求", true);
    busy(btn, true, "解析中");
    api("/api/console/directions", { text: S.text }).then(function (d) {
      S.parse = d; S.pick = null; S.currency = (d.currency || {}).value || ""; S.locale = (d.locale || {}).value || ""; S.fix = null; S.split = null;
      var first = (d.directions || []).filter(function (x) { return x.implemented; })[0];
      if (first) S.pick = first.key;
      renderParsed();
    }).catch(fail).then(function () { busy(btn, false); });
  }

  function slotRows(s) {
    function v(x, fmt) { return x === null || x === undefined || x === "" || (Array.isArray(x) && !x.length) ? '<span class="filled">未说明 · 系统补全</span>' : esc(fmt ? fmt(x) : x); }
    var tiers = (s.tiers || []).map(function (t, i) {
      return (t.label || "第 " + (i + 1) + " 档") + "：" + (t.reward_type ? reward({ type: t.reward_type, value: t.value, currency: t.currency }) : "奖品未说明") +
        (t.stock_total != null ? " × " + t.stock_total : "") + (t.probability != null ? "，概率 " + pct(t.probability) : "");
    });
    var rules = Object.keys(s.gameplay_rules || {}).map(function (k) { return k + " = " + s.gameplay_rules[k]; });
    var rows = [
      ["站点", v((s.sites || []).map(function (x) { return x.said + "（" + x.region + "）"; }).join("、"))],
      ["玩法", v(s.gameplay, function (g) { return GP[g] || g; })], ["活动节点", v(s.event)],
      ["时间", v(s.start && s.start.date ? s.start.date + (s.start.time ? " " + s.start.time : "") + " ~ " + (s.end && s.end.date ? s.end.date : "?") : null)],
      ["时区", v(s.timezone)], ["语言", v((s.locales || []).join("、"))],
      ["参与次数", v(s.per_user_draws != null ? "每人" + (s.draws_scope === "daily" ? "每天 " : s.draws_scope === "whole" ? "整场 " : " ") + s.per_user_draws + " 次" : null)],
      ["中奖上限", s.wins_unlimited ? "不限" : v(s.per_user_wins != null ? "最多中 " + s.per_user_wins + " 次" : null)],
      ["奖品", tiers.length ? esc(tiers.join("；")) : v(null)], ["玩法规则", rules.length ? esc(rules.join("，")) : '<span class="muted">—</span>']
    ];
    return '<dl class="kv">' + rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>";
  }

  // 币种：只能选网站支持的币种（列表和中文名由服务端给出），必填。需求里说了且受支持就预选；否则留空让运营手选。
  function currencyRow(c) {
    var opts = c.options || CURRENCIES, val = S.currency || "";
    if (c.labels) Object.keys(c.labels).forEach(function (k) { CUR_ZH[k] = c.labels[k]; });
    return '<dl class="kv" style="margin-top:6px"><dt>币种 <span class="req">*</span></dt><dd>' +
      '<select id="cur" class="' + (val ? "" : "missing") + '"><option value="">请选择币种</option>' +
      opts.map(function (k) { return '<option value="' + k + '"' + (k === val ? " selected" : "") + ">" + k + " · " + (CUR_ZH[k] || k) + "</option>"; }).join("") +
      "</select> " + (c.note ? '<span class="' + (c.value ? "muted" : "filled") + ' small">' + esc(c.note) + "</span>" : "") +
      '<div id="curmsg" class="' + (val ? "muted small" : "req small") + '">' + (val ? "已选择 " + esc(val) : "必填：请选择币种") + "</div></dd></dl>";
  }

  // 页面语言：测试导购的题库自带中英文，不用选；其他玩法只能选页面已支持的语言（列表由服务端给出），必填。
  function localeRow(c) {
    var opts = c.options || ["en"], val = S.locale || "";
    if (c.labels) Object.keys(c.labels).forEach(function (k) { LOC_ZH[k] = c.labels[k]; });
    return '<dl class="kv" style="margin-top:6px"><dt>页面语言 <span class="req">*</span></dt><dd>' +
      '<select id="loc" class="' + (val ? "" : "missing") + '"><option value="">请选择语言</option>' +
      opts.map(function (k) { return '<option value="' + k + '"' + (k === val ? " selected" : "") + ">" + k + " · " + (LOC_ZH[k] || k) + "</option>"; }).join("") +
      "</select> " + (c.note ? '<span class="' + (c.value ? "muted" : "filled") + ' small">' + esc(c.note) + "</span>" : "") +
      '<div id="locmsg" class="' + (val ? "muted small" : "req small") + '">' + (val ? "已选择 " + esc(val) : "必填：请选择页面语言") + "</div></dd></dl>";
  }
  function pickedGameplay() {
    var x = ((S.parse || {}).directions || []).filter(function (y) { return y.key === S.pick; })[0];
    return x ? x.gameplay : null;
  }
  function needLocale() { return pickedGameplay() !== "quiz"; }

  function renderParsed() {
    var d = S.parse, el = document.getElementById("parsed");
    if (!d || !el) return;
    var pc = d.precheck || {}, html = "";
    if (pc.status) html += fixPanel(d);
    html += '<div class="card"><h2>我听懂的</h2>' + slotRows(d.slots || {}) + (splitSites().length > 1 ? splitRow() : currencyRow(d.currency || {})) +
      (needLocale() ? localeRow(d.locale || {}) : '<dl class="kv" style="margin-top:6px"><dt>页面语言</dt><dd class="muted small">测试导购题库自带中文和英文，按需求原文设置</dd></dl>') + "</div>";
    if (!pc.status) {
      html += '<div class="card"><h2>选一个玩法方向</h2><div class="dirs">' + (d.directions || []).map(function (x) {
        return '<div class="dir' + (x.key === S.pick ? " on" : "") + (x.implemented ? "" : " off") + '" data-dir="' + x.key + '"><span class="k">' + x.key + "</span><b>" + esc(x.title) + "</b>" +
          "<p>" + esc(x.hook) + "</p><p>📣 " + esc(x.share_reason) + "</p><p>" + badge([x.page || x.fit || GP[x.gameplay] || x.gameplay, x.implemented ? "blue" : ""]) + "</p></div>";
      }).join("") + '</div><div class="actions"><span class="grow muted small">生成后可以先在手机预览里玩一遍，确认无误再提交。</span><button class="btn primary" id="gen">生成配置草稿</button></div></div>';
    }
    el.innerHTML = html;
    if (pc.status) bindFix(d);
    el.querySelectorAll("[data-dir]").forEach(function (c) {
      c.onclick = function () {
        var x = (d.directions || []).filter(function (y) { return y.key === c.dataset.dir; })[0];
        if (!x || !x.implemented) return toast("这个方向在 MVP 里只做方向说明，暂不生成配置");
        S.pick = x.key; renderParsed();
      };
    });
    var gen = document.getElementById("gen"), cur = document.getElementById("cur"), loc = document.getElementById("loc");
    function ready() { return (!!S.currency || multi) && !!S.pick && (!needLocale() || !!S.locale || (multi && splitSites().every(function (r) { return !!(siteOf(r) || {}).locale; }))); }
    if (cur) cur.onchange = function () {
      S.currency = cur.value;
      cur.classList.toggle("missing", !S.currency);
      var m = document.getElementById("curmsg");
      if (m) m.textContent = S.currency ? "已选择 " + S.currency : "必填：请选择币种";
      if (m) m.className = S.currency ? "muted small" : "req small";
      if (gen) gen.disabled = !ready();
    };
    var multi = splitSites().length > 1;
    if (loc) loc.onchange = function () {
      S.locale = loc.value;
      loc.classList.toggle("missing", !S.locale);
      var m = document.getElementById("locmsg");
      if (m) m.textContent = S.locale ? "已选择 " + S.locale : "必填：请选择页面语言";
      if (m) m.className = S.locale ? "muted small" : "req small";
      if (gen) gen.disabled = !ready();
    };
    if (gen) gen.disabled = !ready();
    if (gen && multi) gen.textContent = "生成 " + splitSites().length + " 份配置草稿";
    if (gen) gen.onclick = function () {
      if (multi) return genSplit(d, gen);
      if (!S.currency) { if (cur) cur.focus(); return toast("请先在“我听懂的”里选择币种", true); }
      if (needLocale() && !S.locale) { if (loc) loc.focus(); return toast("请先在“我听懂的”里选择页面语言", true); }
      if (!S.pick) return toast("没有可生成的玩法方向，请调整需求后重新解析", true);
      var x = (d.directions || []).filter(function (y) { return y.key === S.pick; })[0];
      var b = document.getElementById("budget").value;
      busy(gen, true, "生成中");
      api("/api/console/create", { session: d.session, gameplay: x ? x.gameplay : null, bank: x ? x.bank || null : null, budget: b ? Number(b) : null, currency: S.currency, locale: needLocale() ? S.locale : null })
        .then(function (dr) { S.parse = null; S.text = ""; location.hash = "draft/" + dr.id; }).catch(fail).then(function () { busy(gen, false); });
    };
  }


  // ------------------------------------------------------------------ 补全信息：在出问题的地方直接改，改完一键重新检查
  // 不再只列一堆"请回答"让运营回头重写整句话：站点拆分、奖品档位、活动时间、中奖上限都给出可编辑的字段，
  // 已经听懂的值预先填好；点「应用并重新检查」后由服务端重新校验（/api/console/recheck）。
  var RTYPES = [["coupon", "满减券"], ["free_shipping", "免邮券"], ["points", "积分"]];
  function siteOf(r) { return ((S.parse || {}).sites || []).filter(function (x) { return x.region === r; })[0]; }
  function splitSites() { return S.split || []; }
  function splitRow() {
    return '<dl class="kv" style="margin-top:6px"><dt>站点与币种</dt><dd>拆成 ' + splitSites().length + " 场，各自用当地币种和时区：" +
      splitSites().map(function (r) { var x = siteOf(r) || {}; return esc((x.name_zh || r) + " " + (x.currency || "")); }).join("、") + "</dd></dl>";
  }
  function defaultDates(s) {
    var y = new Date().getFullYear(), ev = s.event || "";
    if (/黑五|black/i.test(ev)) return [y + "-11-27", y + "-11-30"];
    if (/双\s*12|双十二/.test(ev)) return [y + "-12-10", y + "-12-12"];
    if (/双\s*11|双十一/.test(ev)) return [y + "-11-09", y + "-11-11"];
    var a = new Date(), b = new Date(Date.now() + 7 * 864e5);
    return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)];
  }
  function fixState(d) {
    if (S.fix) return S.fix;
    var s = d.slots || {}, dd = defaultDates(s);
    var tiers = (s.tiers || []).map(function (t, i) {
      return { label: t.label || ["头奖", "二等奖", "三等奖", "四等奖", "五等奖"][i] || "第 " + (i + 1) + " 档", reward_type: t.reward_type || (i === (s.tiers.length - 1) ? "free_shipping" : "coupon"),
        value: t.value != null ? t.value : [20, 10, 5][i] || 5, min_spend: t.min_spend != null ? t.min_spend : [79, 49, 29][i] || null,
        stock_total: t.stock_total != null ? t.stock_total : [50, 300, 1500][i] || 500, probability: t.probability != null ? Math.round(t.probability * 1000) / 10 : [2, 10, 30][i] || 10 };
    });
    if (!tiers.length) tiers = [
      { label: "头奖", reward_type: "coupon", value: 20, min_spend: 79, stock_total: 50, probability: 2 },
      { label: "二等奖", reward_type: "coupon", value: 5, min_spend: 29, stock_total: 300, probability: 10 },
      { label: "三等奖", reward_type: "free_shipping", value: 1, min_spend: null, stock_total: 1500, probability: 30 }];
    S.fix = { split: (s.sites || []).map(function (x) { return x.region; }), site: "", tiers: tiers,
      start: (s.start || {}).date || dd[0], end: (s.end || {}).date || dd[1], wins: s.per_user_wins };
    return S.fix;
  }
  function issuesAt(pc, pre) { return (pc.issues || []).filter(function (i) { return i.path === pre || i.path.indexOf(pre + ".") === 0 || i.path.indexOf(pre + "[") === 0; }); }
  function why(list) { return list.map(function (i) { return '<p class="fix-why' + (i.type === "invalid" ? " err" : "") + '">' + esc(i.message) + "</p>"; }).join(""); }
  function tierRows(f) {
    return f.tiers.map(function (t, i) {
      return '<tr data-row="' + i + '"><td><input data-k="label" value="' + esc(t.label) + '"></td><td><select data-k="reward_type">' +
        RTYPES.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === t.reward_type ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></td>" +
        '<td><input data-k="value" type="number" min="0" value="' + (t.reward_type === "free_shipping" ? "" : esc(t.value)) + '"' + (t.reward_type === "free_shipping" ? ' disabled placeholder="—"' : "") + "></td>" +
        '<td><input data-k="min_spend" type="number" min="0" value="' + (t.reward_type === "coupon" && t.min_spend != null ? esc(t.min_spend) : "") + '"' + (t.reward_type === "coupon" ? ' placeholder="无门槛"' : ' disabled placeholder="—"') + "></td>" +
        '<td><input data-k="stock_total" type="number" min="1" value="' + esc(t.stock_total) + '"></td>' +
        '<td><input data-k="probability" type="number" min="0" max="100" step="0.1" value="' + esc(t.probability) + '"></td>' +
        '<td><button class="x" data-del="' + i + '" title="删除这一档">×</button></td></tr>';
    }).join("");
  }
  function fixPanel(d) {
    var pc = d.precheck || {}, s = d.slots || {}, f = fixState(d), secs = "";
    var reg = issuesAt(pc, "region"), tiers = issuesAt(pc, "tiers"), tw = issuesAt(pc, "time_window"), wins = issuesAt(pc, "limits.per_user_wins");
    var needDates = tw.length || (!(s.start || {}).date && !(s.end || {}).date);
    if (reg.length && (s.sites || []).length > 1) {
      secs += '<div class="fix-sec"><span class="lbl">站点：拆成几场</span>' + why(reg) + '<div class="fix-inline">' + (s.sites || []).map(function (x) {
        var st = siteOf(x.region) || {};
        return '<label class="split-opt"><input type="checkbox" data-split="' + x.region + '"' + (f.split.indexOf(x.region) >= 0 ? " checked" : "") + "> <b>" + esc(st.name_zh || x.said) + "</b><small>" + esc((st.currency || "") + " · " + (st.timezone || "")) + "</small></label>";
      }).join("") + '</div><p class="split-note">每个勾选的站点生成一份独立草稿，奖品面值按当地币种、时间按当地时区，下面的奖品和时间设置两边共用，生成后可以分别再改。</p></div>';
    } else if (reg.length) {
      secs += '<div class="fix-sec"><span class="lbl">站点</span>' + why(reg) + '<select id="fx-site"><option value="">请选择站点</option>' + ((d.sites || []).map(function (x) {
        return '<option value="' + x.region + '"' + (f.site === x.region ? " selected" : "") + ">" + esc(x.name_zh + " · " + x.currency) + "</option>"; }).join("")) + "</select></div>";
    }
    if (tiers.length) {
      secs += '<div class="fix-sec"><span class="lbl">奖品档位</span>' + why(tiers) +
        '<table class="tier-tbl"><tr><th style="width:16%">档位</th><th style="width:16%">类型</th><th>面值</th><th>门槛（满）</th><th>库存</th><th>概率 %</th><th></th></tr>' + tierRows(f) + "</table>" +
        '<div class="tier-foot"><button class="btn sm ghost" id="fx-add">＋ 加一档</button><span class="sum" id="fx-sum"></span></div></div>';
    }
    if (needDates) {
      secs += '<div class="fix-sec"><span class="lbl">活动时间</span>' + why(tw) + (tw.length ? "" : '<p class="fix-why">需求没有说活动时间，已按活动节点预填，请确认</p>') +
        '<div class="fix-inline"><input type="date" id="fx-start" value="' + esc(f.start) + '"> 至 <input type="date" id="fx-end" value="' + esc(f.end) + '"><span class="muted small">按站点当地时区，开始当天 00:00 到结束当天 23:59</span></div></div>';
    }
    if (wins.length) {
      secs += '<div class="fix-sec"><span class="lbl">每人最多中奖次数</span>' + why(wins) + '<div class="fix-inline"><input type="number" id="fx-wins" min="1" style="width:120px" value="' + esc(f.wins != null ? Math.min(f.wins, s.per_user_draws || f.wins) : 1) + '"><span class="muted small">不能超过参与次数（' + esc(s.per_user_draws) + " 次）</span></div></div>";
    }
    var other = (pc.issues || []).filter(function (i) { return [reg, tiers, tw, wins].every(function (l) { return l.indexOf(i) < 0; }); });
    if (other.length) secs += '<div class="fix-sec">' + why(other) + "</div>";
    return '<div class="card fix' + (pc.status === "blocked" ? " blocked" : "") + '"><div class="fix-head"><h2>' + (pc.status === "blocked" ? "这句需求有冲突，改一下就能继续" : "还差几处信息，直接在这里补") +
      "</h2></div><p class=\"muted small\" style=\"margin:0 0 4px\">已经听懂的部分预先填好了。改完点「应用并重新检查」，不用回头重写需求。</p>" + secs +
      '<div class="fix-actions"><span class="hint">也可以改上面的原话后重新解析</span><button class="btn primary" id="fx-apply">应用并重新检查</button></div></div>';
  }
  function readTiers() {
    var f = S.fix;
    document.querySelectorAll(".tier-tbl tr[data-row]").forEach(function (tr) {
      var t = f.tiers[+tr.dataset.row];
      tr.querySelectorAll("[data-k]").forEach(function (inp) {
        var k = inp.dataset.k, v = inp.value;
        t[k] = k === "label" || k === "reward_type" ? v : v === "" ? null : Number(v);
      });
    });
  }
  function paintSum() {
    var el = document.getElementById("fx-sum"); if (!el) return;
    var sum = S.fix.tiers.reduce(function (a, t) { return a + (Number(t.probability) || 0); }, 0);
    sum = Math.round(sum * 10) / 10;
    el.className = "sum" + (sum > 100 ? " bad" : "");
    el.textContent = "合计中奖概率 " + sum + "%" + (sum > 100 ? "，超过 100%，请调低" : "，未中奖 " + Math.round((100 - sum) * 10) / 10 + "%");
  }
  function bindFix(d) {
    var f = S.fix;
    document.querySelectorAll("[data-split]").forEach(function (c) {
      c.onchange = function () { f.split = Array.prototype.filter.call(document.querySelectorAll("[data-split]"), function (x) { return x.checked; }).map(function (x) { return x.dataset.split; }); };
    });
    var tb = document.querySelector(".tier-tbl");
    if (tb) {
      tb.addEventListener("input", function () { readTiers(); paintSum(); });
      tb.addEventListener("change", function (e) { if (e.target.dataset.k === "reward_type") { readTiers(); renderParsed(); } });
      tb.querySelectorAll("[data-del]").forEach(function (b) { b.onclick = function () { readTiers(); if (f.tiers.length > 1) f.tiers.splice(+b.dataset.del, 1); renderParsed(); }; });
      document.getElementById("fx-add").onclick = function () { readTiers(); if (f.tiers.length >= 6) return toast("最多 6 档", true); f.tiers.push({ label: "第 " + (f.tiers.length + 1) + " 档", reward_type: "points", value: 100, min_spend: null, stock_total: 1000, probability: 10 }); renderParsed(); };
      paintSum();
    }
    document.getElementById("fx-apply").onclick = function () { applyFix(d, this); };
  }
  function applyFix(d, btn) {
    var f = S.fix, s = d.slots || {}, patch = {}, pc = d.precheck || {};
    if (document.querySelector(".tier-tbl")) {
      readTiers();
      for (var i = 0; i < f.tiers.length; i++) {
        var t = f.tiers[i];
        if (!t.stock_total || t.stock_total < 1) return toast("「" + t.label + "」的库存要大于 0", true);
        if (t.probability == null || t.probability <= 0) return toast("「" + t.label + "」的概率要大于 0", true);
        if (t.reward_type !== "free_shipping" && !(t.value > 0)) return toast("「" + t.label + "」的面值要大于 0", true);
      }
      var sum = f.tiers.reduce(function (a, t) { return a + t.probability; }, 0);
      if (sum > 100 + 1e-9) return toast("各档概率合计 " + sum + "%，超过 100%", true);
      patch.tiers = f.tiers.map(function (t) {
        return { label: t.label, reward_type: t.reward_type, value: t.reward_type === "free_shipping" ? 1 : t.value, currency: null,
          min_spend: t.reward_type === "coupon" ? t.min_spend : null, stock_total: t.stock_total, probability: Math.round(t.probability * 10) / 1000 };
      });
    }
    if (document.querySelector("[data-split]")) {
      if (!f.split.length) return toast("至少勾选一个站点", true);
      S.split = f.split.slice();
      patch.sites = [{ region: f.split[0], said: (siteOf(f.split[0]) || {}).name_zh || f.split[0] }];
    }
    var sel = document.getElementById("fx-site");
    if (sel) { if (!sel.value) return toast("请选择站点", true); f.site = sel.value; patch.sites = [{ region: sel.value, said: (siteOf(sel.value) || {}).name_zh }]; }
    var st = document.getElementById("fx-start"), en = document.getElementById("fx-end");
    if (st) {
      if (!st.value || !en.value) return toast("请填写开始和结束日期", true);
      if (st.value > en.value) return toast("开始日期晚于结束日期", true);
      f.start = st.value; f.end = en.value;
      patch.start = { date: st.value, time: null }; patch.end = { date: en.value, time: null };
    }
    var w = document.getElementById("fx-wins");
    if (w) { f.wins = Number(w.value); patch.per_user_wins = f.wins; patch.wins_unlimited = false; }
    busy(btn, true, "检查中");
    api("/api/console/recheck", { session: d.session, patch: patch }).then(function (nd) {
      S.parse = nd; S.fix = null;
      if (splitSites().length > 1) S.currency = "";
      else S.currency = S.currency || (nd.currency || {}).value || "";
      if (!S.pick) { var first = (nd.directions || []).filter(function (x) { return x.implemented; })[0]; if (first) S.pick = first.key; }
      renderParsed();
      toast((nd.precheck || {}).status ? "还有问题，见上方" : "检查通过，可以生成配置了");
    }).catch(fail).then(function () { busy(btn, false); });
  }
  function genSplit(d, gen) {
    var x = (d.directions || []).filter(function (y) { return y.key === S.pick; })[0], b = document.getElementById("budget").value, ids = [], regs = splitSites().slice();
    busy(gen, true, "生成中");
    regs.reduce(function (p, r) {
      return p.then(function () {
        var st = siteOf(r) || {};
        return api("/api/console/create", { session: d.session, gameplay: x ? x.gameplay : null, bank: x ? x.bank || null : null, budget: b ? Number(b) : null,
          currency: st.currency, locale: needLocale() ? (st.locale || S.locale) : null, patch: { sites: [{ region: r, said: st.name_zh || r }] } }).then(function (dr) { ids.push({ id: dr.id, name: (st.name_zh || r) + " · " + st.currency }); });
      });
    }, Promise.resolve()).then(function () {
      toast("已按站点生成 " + ids.length + " 份草稿，页面顶部可以切换");
      S.splitDrafts = ids; S.parse = null; S.text = ""; S.split = null; location.hash = "draft/" + ids[0].id;
    }).catch(fail).then(function () { busy(gen, false); });
  }


  // ------------------------------------------------------------------ 草稿页上直接继续修改
  // 说一句话就在当前这版上再改：草稿还没发布时改草稿本身（/revise），已经发布时改线上活动（/modify，会生成新版本）。
  // 改完跳到新的一版，"改动"标签页里能看到这一句改了什么，可以一直往下改。
  function reviseBox(d) {
    var cfg = (d.result || {}).config;
    if (!cfg || d.kind === "rollback") return "";
    var live = d.state === "published";
    return '<div class="card revise"><h2>继续修改</h2><p class="muted small" style="margin:0 0 10px">' +
      (live ? "这一版已经上线。再说一句话会基于线上配置生成新版本，确认后才生效，随时可以回滚。" : "直接说要改哪里，会在这份草稿上改出下一版，左边预览同步更新。") +
      '</p><div class="revise-row"><input type="text" id="revtxt" placeholder="例如：头奖库存追加 30 份 / 每人参与次数改为 3 次 / 活动延长到 12 月 10 日">' +
      '<button class="btn primary" id="revbtn">' + (live ? "生成新版本" : "改这一版") + "</button></div>" +
      '<div class="chips">' + MOD_EXAMPLES.map(function (e) { return '<span class="chip" data-rev="' + esc(e) + '">' + esc(e) + "</span>"; }).join("") + "</div></div>";
  }
  function bindRevise(d, cfg) {
    var btn = document.getElementById("revbtn"), inp = document.getElementById("revtxt");
    if (!btn) return;
    document.querySelectorAll("[data-rev]").forEach(function (c) { c.onclick = function () { inp.value = c.dataset.rev; inp.focus(); }; });
    function go() {
      var text = inp.value.trim();
      if (!text) return toast("先写一句要改什么", true);
      busy(btn, true, "修改中");
      var req = d.state === "published" ? api("/api/console/modify", { activity_id: cfg.activity_id, text: text })
        : api("/api/console/drafts/" + d.id + "/revise", { text: text });
      req.then(function (nd) {
        var r = nd.result || {};
        if (!r.config) { busy(btn, false); return toast((r.questions || r.issues || []).map(function (q) { return q.message || q; }).join("；") || "没听懂要改哪里", true); }
        S.tab = "diff"; location.hash = "draft/" + nd.id;
      }).catch(function (e) { busy(btn, false); fail(e); });
    }
    btn.onclick = go;
    inp.onkeydown = function (e) { if (e.key === "Enter" && !e.isComposing) go(); };
  }

  // ------------------------------------------------------------------ draft
  function viewDraft(d) {
    var r = d.result || {}, cfg = r.config, st = STATE[d.state] || [d.state, ""];
    var mode = (d.kind === "create" || d.kind === "modify" || d.kind === "reuse") ? ((r.calls || []).length ? badge(["AI 生成", "blue"]) : badge(["规则生成 · 未调用 AI", ""])) : "";
    var head = '<div class="row" style="margin-bottom:6px"><h1 class="grow">' + esc(KIND[d.kind] || d.kind) + (cfg ? " · " + esc(actName(cfg)) + idTag(cfg.activity_id) : "") + "</h1>" + badge(st) + " " + mode + "</div>" +
      '<p class="lead">“' + esc(d.text) + "”" + (d.base_activity ? '　<a href="#act/' + esc(d.base_activity) + '">← 返回原活动 v' + d.base_version + "</a>" : "") + "</p>";
    var sib = (S.splitDrafts || []).some(function (x) { return x.id === d.id; }) ? S.splitDrafts : null;
    if (sib) head += '<div class="alert info split-bar"><b>这句需求按站点拆成了 ' + sib.length + ' 份草稿，分别确认生效：</b> ' + sib.map(function (x) {
      return '<a class="btn sm ' + (x.id === d.id ? "primary" : "ghost") + '" href="#draft/' + x.id + '">' + esc(x.name) + "</a>"; }).join(" ") + "</div>";
    if (!cfg) {
      $main.innerHTML = head + '<div class="alert ' + (r.status === "blocked" ? "err" : "warn") + '"><b>' + (r.status === "blocked" ? "无法生成配置" : "需要补充信息") + "</b><ul>" +
        (r.issues || []).map(function (i) { return "<li>" + esc(i.message) + "</li>"; }).join("") + (r.questions || []).filter(function (q) { return !(r.issues || []).some(function (i) { return i.message === q; }); }).map(function (q) { return "<li>" + esc(q) + "</li>"; }).join("") +
        "</ul></div>" + (d.base_activity ? '<a class="btn" href="#act/' + esc(d.base_activity) + '">回到活动重新描述</a>' : '<a class="btn" href="#new">重新描述需求</a>');
      return;
    }
    var check = d.check || { ok: true, errors: [], warnings: [] };
    var changes = r.changes || [], scored = changes.filter(function (c) { return /^(gameplay|region|locales|default_locale|time_window|limits|tiers|gameplay_rules)/.test(c.path) && c.path.indexOf(".i18n.") < 0; });
    var assumptions = cfg.assumptions || [];
    var tabs = [["summary", "规则摘要", ""], ["assume", "系统补全", assumptions.length ? '<span class="n warn">' + assumptions.length + "</span>" : ""]];
    if ((d.kind !== "create" && d.kind !== "import") || r.revised_from) tabs.push(["diff", "改动", '<span class="n">' + scored.length + "</span>"]);
    tabs.push(["check", "校验", check.errors.length ? '<span class="n err">' + check.errors.length + "</span>" : (check.warnings.length ? '<span class="n warn">' + check.warnings.length + "</span>" : '<span class="n">✓</span>')]);
    tabs.push(["cost", "成本估算", ""], ["copy", "文案", ""], ["json", "配置 JSON", ""]);
    if (!tabs.some(function (t) { return t[0] === S.tab; })) S.tab = "summary";
    $main.innerHTML = head + '<div class="draft"><div class="phone"><iframe src="/play?draft=' + esc(d.id) + '" title="预览"></iframe><div class="cap">用户端预览 · 抽奖为模拟，不消耗库存</div></div>' +
      '<div><div class="card"><div class="tabs">' + tabs.map(function (t) { return '<button data-tab="' + t[0] + '" class="' + (t[0] === S.tab ? "on" : "") + '">' + t[1] + t[2] + "</button>"; }).join("") + "</div>" +
      '<div id="tabbody"></div></div>' + reviseBox(d) + '<div class="card" id="act"></div></div></div>';
    $main.querySelectorAll("[data-tab]").forEach(function (b) { b.onclick = function () { S.tab = b.dataset.tab; viewDraft(d); }; });
    document.getElementById("tabbody").innerHTML = tabBody(S.tab, d, cfg, check, changes, scored, assumptions);
    bindRevise(d, cfg);
    var dl = document.getElementById("dl");
    if (dl) dl.onclick = function () { download(cfg.activity_id + ".json", cfg); };
    var dlm = document.getElementById("dlm");
    if (dlm) dlm.onclick = function () { download(cfg.activity_id + ".minimal.json", d.minimal); };
    renderActions(d, cfg, check, scored);
  }

  function tabBody(tab, d, cfg, check, changes, scored, assumptions) {
    var r = d.result || {};
    if (tab === "summary") {
      return (r.summary ? '<div class="alert info">本次改动：' + esc(r.summary) + "</div>" : "") +
        '<div class="summary">' + esc(d.rule_summary) + "</div>" +
        ((r.notes || []).length ? '<p class="muted small" style="margin-top:10px">' + r.notes.map(esc).join("<br>") + "</p>" : "");
    }
    if (tab === "assume") {
      if (!assumptions.length) return '<div class="empty">需求把关键字段都说清楚了，没有系统补全项。</div>';
      return '<div class="alert warn">以下字段需求里没有明说，系统按规则补全。上线前请逐条核对，不合适可以用一句话修改。</div><table><tr><th>字段</th><th>补全值</th><th>原因</th></tr>' +
        assumptions.map(function (a) { return '<tr><td class="path">' + esc(a.path) + "</td><td>" + esc(a.value) + "</td><td>" + esc(a.reason) + "</td></tr>"; }).join("") + "</table>";
    }
    if (tab === "diff") {
      var rest = changes.length - scored.length;
      if (!scored.length) return '<div class="empty">关键字段没有变化' + (rest ? "（仅文案等 " + rest + " 处展示性变化）" : "") + "。</div>";
      return "<table><tr><th>字段</th><th>改前</th><th>改后</th></tr>" + scored.map(function (c) {
        return '<tr><td class="path">' + esc(c.path) + '</td><td class="before">' + short(c.before) + '</td><td class="after">' + short(c.after) + "</td></tr>";
      }).join("") + "</table>" + (rest ? '<p class="muted small">另有 ' + rest + " 处文案 / 展示字段随之更新。</p>" : "");
    }
    if (tab === "check") {
      var h = check.ok ? '<div class="alert info">✓ 程序校验全部通过：字段完整、概率合计不超过 100%、库存与已发放一致、时间与时区匹配、文案不含许诺性表达。</div>' : "";
      if (check.errors.length) h += '<div class="alert err"><b>必须修正（不能生效）</b><ul>' + check.errors.map(function (e) { return "<li><code>" + esc(e.path) + "</code> " + esc(e.message) + "</li>"; }).join("") + "</ul></div>";
      if (check.warnings.length) h += '<div class="alert warn"><b>建议关注</b><ul>' + check.warnings.map(function (e) { return "<li>" + (e.path ? "<code>" + esc(e.path) + "</code> " : "") + esc(e.message) + "</li>"; }).join("") + "</ul></div>";
      return h;
    }
    if (tab === "cost") {
      var c = d.cost || {};
      return '<div class="grid4"><div class="stat"><b>' + esc(money(c.worst_case_money)) + '</b><span>券类最坏成本（全部发完）</span></div>' +
        '<div class="stat"><b>' + esc(money(c.expected_money)) + '</b><span>券类期望成本</span></div>' +
        '<div class="stat"><b>' + pct(c.overall_win_rate) + '</b><span>单次总中奖率</span></div>' +
        '<div class="stat"><b>' + Number(c.assumed_participants || 0).toLocaleString() + '</b><span>预估参与人数</span></div></div>' +
        '<table style="margin-top:14px"><tr><th>档位</th><th>奖品</th><th>库存</th><th>概率</th></tr>' + cfg.tiers.map(function (t, i) {
          return "<tr><td>" + (i + 1) + "</td><td>" + esc(reward(t.reward)) + "</td><td>" + t.stock_total + "</td><td>" + pct(t.probability) + "</td></tr>";
        }).join("") + "</table>" +
        '<p class="muted small" style="margin-top:10px">积分合计 ' + (c.points_total || 0) + "，免邮 " + (c.free_shipping_total || 0) + " 份，商品名额 " + (c.product_slots || 0) + "。<br>" + (c.notes || []).map(esc).join("<br>") + "</p>";
    }
    if (tab === "copy") {
      var locs = cfg.locales || [];
      return locs.map(function (l) {
        var cp = (cfg.copy || {})[l] || {}, np = ((cfg.no_prize || {}).i18n || {})[l] || {};
        return "<h3>" + esc(l) + (l === cfg.default_locale ? " · 默认" : "") + '</h3><dl class="kv" style="margin-bottom:16px">' +
          ["title", "subtitle", "cta", "rules", "how_to_use", "share_text"].map(function (k) {
            return "<dt>" + { title: "标题", subtitle: "副标题", cta: "按钮", rules: "规则", how_to_use: "使用说明", share_text: "分享语" }[k] + "</dt><dd>" + (cp[k] ? esc(cp[k]) : '<span class="muted">（用页面默认文字）</span>') + "</dd>";
          }).join("") + "<dt>未中奖</dt><dd>" + (np.text ? esc(np.text) : '<span class="muted">（用页面默认文字）</span>') + "</dd>" +
          "<dt>奖品名</dt><dd>" + cfg.tiers.map(function (t) { return esc(((t.i18n || {})[l] || {}).name || reward(t.reward)); }).join(" / ") + "</dd></dl>";
      }).join("");
    }
    return '<div class="row" style="margin-bottom:10px"><button class="btn sm" id="dl">下载完整配置</button><button class="btn sm" id="dlm">下载 checker 最小配置</button></div><pre>' + esc(JSON.stringify(cfg, null, 2)) + "</pre>";
  }

  function download(name, obj) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
    a.download = name; a.click();
  }

  function renderActions(d, cfg, check, scored) {
    var el = document.getElementById("act"), r = d.result || {};
    var hist = '<ul class="timeline">' + (d.history || []).map(function (h) { return "<li>" + esc(h.at.slice(5, 16).replace("T", " ")) + "　" + esc(h.event) + "</li>"; }).join("") + "</ul>";
    if (d.state === "draft") {
      el.innerHTML = "<h2>确认生效</h2>" + (check.ok ? '<p class="muted">先在左侧预览里玩一遍，核对“系统补全”和“成本估算”。</p>' + (function () {
        var ap = approvalPath(d), vs = (d.result || {}).vs_live ? "（按这一版和线上的全部差异判断）" : "";
        return ap.need ? '<div class="path-note need">这一版确认后需要审批再生效' + vs + "：" + ap.reasons.map(esc).join("；") + "</div>"
          : '<div class="path-note">这一版不涉及涉钱字段，二次确认后直接生效' + vs + "。</div>";
      })()
        : '<div class="alert err">校验未通过，请先用一句话修改或重新描述需求。' + (function () {
          var errs = check.errors || [], shown = errs.slice(0, 5);
          if (!errs.length) return "";
          return '<div style="margin-top:6px">原因：</div><ul style="margin:4px 0 0;padding-left:18px">' +
            shown.map(function (e) { return "<li>" + esc(e.message || e) + "</li>"; }).join("") + "</ul>" +
            (errs.length > shown.length ? '<div class="muted" style="margin-top:4px">还有 ' + (errs.length - shown.length) + " 条，见“校验”页签。</div>" : "");
        })() + "</div>") +
        '<div class="actions" style="border:0;margin:0;padding:0 0 12px"><button class="btn primary" id="submit"' + (check.ok ? "" : " disabled") + ">确认生效…</button>" +
        (d.kind === "create" ? '<a class="btn" href="#new">放弃，重新描述</a>' : '<a class="btn" href="#act/' + esc(d.base_activity) + '">放弃这次改动</a>') + "</div>" + hist;
      document.getElementById("submit").onclick = function () { confirmModal(d, cfg, scored); };
      return;
    }
    if (d.state === "pending_approval") {
      var c = (d.approval || {}).card || {};
      el.innerHTML = "<h2>等待审批</h2>" + '<div class="im-card"><div class="hd"><span class="im-dot">IM</span>审批 · ' + esc(c.title || "活动变更待审批") + "<small>" + esc("内部 IM（演示，未真实对接）") + '</small></div><div class="bd"><dl class="kv">' +
        "<dt>活动</dt><dd>" + esc(cfg ? actName(cfg) : c.activity_id) + (cfg ? '<div class="muted small">' + esc(c.activity_id) + "</div>" : "") + "</dd><dt>类型</dt><dd>" + esc(KIND[c.kind] || c.kind) + "</dd><dt>需求原文</dt><dd>" + esc(c.text) + "</dd>" +
        "<dt>需要审批的原因</dt><dd>" + (c.reasons || []).map(esc).join("<br>") + "</dd>" +
        "<dt>关键改动</dt><dd>" + ((c.changes || []).length ? c.changes.slice(0, 6).map(function (x) { return '<span class="path">' + esc(x.path) + "</span>：" + short(x.before) + " → <b>" + short(x.after) + "</b>"; }).join("<br>") + (c.changes.length > 6 ? "<br>…共 " + c.changes.length + " 处" : "") : "新建整场活动") + "</dd>" +
        "<dt>最坏成本</dt><dd>" + esc(money((c.cost || {}).worst_case_money)) + "</dd></dl></div>" +
        '<div class="ft"><input type="text" id="approver" value="审核人 · 运营主管" style="width:180px"><button class="btn ok" id="approve">+1 通过</button><button class="btn danger" id="reject">驳回</button></div></div>' +
        '<p class="muted small">演示环境：审批卡未真实推送到内部 IM，由你代审核人点击。</p>' + hist;
      document.getElementById("approve").onclick = function () {
        var b = this; busy(b, true, "发布中");
        api("/api/console/drafts/" + d.id + "/approve", { approver: document.getElementById("approver").value }).then(function (nd) { toast("已发布 v" + nd.published_version); viewDraft(nd); }).catch(function (e) { busy(b, false); fail(e); });
      };
      document.getElementById("reject").onclick = function () {
        var why = prompt("驳回原因（会记录在草稿历史里）", "奖品成本偏高，请调整");
        if (why === null) return;
        api("/api/console/drafts/" + d.id + "/reject", { approver: document.getElementById("approver").value, comment: why }).then(viewDraft).catch(fail);
      };
      return;
    }
    if (d.state === "published") {
      el.innerHTML = '<h2>已发布 v' + esc(d.published_version) + '</h2><p class="muted">配置已进入发奖引擎；之后的修改都会生成新版本，可随时回滚（只回退配置，已发放记录保留）。</p>' +
        '<div class="actions" style="border:0;margin:0;padding:0 0 12px"><a class="btn primary" target="_blank" href="/play?activity_id=' + encodeURIComponent(cfg.activity_id) + '">打开活动页 ↗</a>' +
        '<a class="btn" href="#act/' + encodeURIComponent(cfg.activity_id) + '">查看活动数据</a></div>' + hist;
      return;
    }
    el.innerHTML = '<h2>已驳回</h2><p class="muted">配置没有生效。可以按审批意见重新描述。</p>' + hist;
  }

  // 这一版走哪条路：新建、跨站点复用、修改线上活动、回滚，全部二次确认 + 审批后才生效；原因列表告诉审核人重点看什么
  function approvalPath(d) {
    var risk = (d.result || {}).risk || {};
    if (d.kind === "create") return { need: true, reasons: ["新建活动：奖品、概率、库存属于涉钱字段"] };
    if (d.kind === "reuse") return { need: true, reasons: ["跨站点复用：在新站点新建活动，奖品与预算需要审批"] };
    return { need: true, reasons: (risk.reasons && risk.reasons.length) ? risk.reasons : ["修改线上活动：所有改动都需要审批后生效"] };
  }

  function confirmModal(d, cfg, scored) {
    var r = d.result || {}, risk = r.risk || {};
    var ap = approvalPath(d), reasons = ap.reasons, needApproval = ap.need;
    $modal.innerHTML = '<div class="box"><h2>二次确认</h2><dl class="kv"><dt>活动</dt><dd>' + esc(actName(cfg)) + '<div class="muted small">' + esc(cfg.activity_id) + "</div></dd>" +
      "<dt>站点 / 玩法</dt><dd>" + esc(cfg.region) + " · " + esc(GP[cfg.gameplay] || cfg.gameplay) + "</dd>" +
      "<dt>时间</dt><dd>" + esc(cfg.time_window.start) + " ~ " + esc(cfg.time_window.end) + "</dd>" +
      "<dt>奖品</dt><dd>" + cfg.tiers.map(function (t) { return esc(reward(t.reward)) + " × " + t.stock_total + "（" + pct(t.probability) + "）"; }).join("<br>") + "</dd>" +
      (d.kind !== "create" ? "<dt>关键改动</dt><dd>" + scored.length + " 处</dd>" : "") +
      "<dt>最坏成本</dt><dd>" + esc(money((d.cost || {}).worst_case_money)) + "</dd>" +
      ((cfg.assumptions || []).length ? "<dt>系统补全</dt><dd>" + cfg.assumptions.length + " 项（请确认已核对）</dd>" : "") + "</dl>" +
      (needApproval ? '<div class="alert warn" style="margin-top:12px">提交后需要审批：' + reasons.map(esc).join("；") + "</div>" : '<div class="alert info" style="margin-top:12px">不涉及涉钱字段，确认后直接生效。</div>') +
      (d.live ? '<div class="alert warn">活动正在进行中：改动只影响之后的抽奖，已发放的奖品和用户记录全部保留。</div>' : "") +
      '<label class="check"><input type="checkbox" id="ok"> 我已核对奖品、概率、库存、时间和系统补全项</label>' +
      '<div class="row" style="justify-content:flex-end"><button class="btn" id="cancel">取消</button><button class="btn primary" id="go" disabled>' + (needApproval ? "确认并提交审批" : "确认生效") + "</button></div></div>";
    $modal.classList.remove("hidden");
    var go = document.getElementById("go");
    document.getElementById("ok").onchange = function () { go.disabled = !this.checked; };
    document.getElementById("cancel").onclick = closeModal;
    go.onclick = function () {
      busy(go, true, "提交中");
      api("/api/console/drafts/" + d.id + "/submit", { confirm: true }).then(function (nd) {
        closeModal(); toast(nd.state === "published" ? "已生效 v" + nd.published_version : "已提交审批"); viewDraft(nd);
      }).catch(function (e) { busy(go, false); fail(e); });
    };
  }
  function closeModal() { $modal.classList.add("hidden"); $modal.innerHTML = ""; }
  $modal.onclick = function (e) { if (e.target === $modal) closeModal(); };

  // ------------------------------------------------------------------ list
  function viewList() {
    $main.innerHTML = '<div class="row" style="margin-bottom:16px"><h1 class="grow">活动列表</h1><a class="btn primary" href="#new">+ 新建活动</a></div><div id="acts" class="acts"><div class="empty">加载中…</div></div>';
    api("/api/console/activities").then(function (d) {
      var el = document.getElementById("acts");
      if (!d.activities.length) { el.innerHTML = '<div class="empty">还没有活动。</div>'; return; }
      el.innerHTML = d.activities.map(function (a) {
        var tw = a.time_window || {};
        return '<div class="card act" data-id="' + esc(a.activity_id) + '"><div class="row" style="margin-bottom:6px"><span class="grow">' + badge([GP[a.gameplay] || a.gameplay, "blue"]) + " " + badge([a.region, ""]) + "</span>" +
          (a.activity_id === d.featured ? badge(["用户端首页", "ok"]) : "") + "</div><b>" + esc(a.title || a.activity_id) + '</b><div class="muted small">' + esc(a.activity_id) + "</div>" +
          '<div class="small" style="margin-top:8px">' + esc((tw.start || "").slice(0, 10)) + " ~ " + esc((tw.end || "").slice(0, 10)) + "　·　线上 v" + a.live_version + " / 共 " + a.versions + " 个版本</div></div>";
      }).join("");
      el.querySelectorAll("[data-id]").forEach(function (c) { c.onclick = function () { location.hash = "act/" + c.dataset.id; }; });
    }).catch(fail);
  }

  // ------------------------------------------------------------------ activity detail
  function viewActivity(aid) {
    $main.innerHTML = '<div class="empty">加载中…</div>';
    api("/api/console/activities/" + aid).then(function (a) {
      var cfg = a.config, dash = a.dashboard || {}, st = dash.stats || { tiers: [], total_draws: 0, unique_users: 0 }, ev = dash.events || {};
      var title = actName(cfg) || aid;
      var tierRows = st.tiers.map(function (t, i) {
        var c = cfg.tiers[i] || {}, p = t.stock_total ? Math.min(100, t.issued / t.stock_total * 100) : 0;
        return "<tr><td>" + (i + 1) + "</td><td>" + esc(reward(c.reward)) + "</td><td>" + pct(c.probability) + "</td><td>" + t.stock_total + "</td><td><b>" + Math.max(0, t.stock_total - t.issued) + "</b></td>" +
          "<td style='width:30%'>" + t.issued + " / " + t.stock_total + '<div class="bar"><i style="width:' + p + '%"></i></div></td></tr>';
      }).join("");
      var personas = Object.keys(dash.personas || {}).sort(function (x, y) { return dash.personas[y] - dash.personas[x]; });
      $main.innerHTML = '<div class="row" style="margin-bottom:4px"><h1 class="grow">' + esc(title) + "</h1>" + badge(WIN[a.window] || [a.window || "—", ""]) + " " + badge(["线上 v" + a.live_version, "blue"]) + "</div>" +
        '<p class="lead">' + esc(aid) + " · " + esc(cfg.region) + " · " + esc(GP[cfg.gameplay] || cfg.gameplay) + "　" +
        '<a target="_blank" href="/play?activity_id=' + encodeURIComponent(aid) + '">打开活动页 ↗</a>　' +
        (a.featured ? '<span class="badge ok">用户端首页活动</span>' : '<a href="javascript:void 0" id="feat">设为用户端首页活动</a>') + "</p>" +
        '<div class="card"><h2>数据看板</h2><div class="grid4">' +
        '<div class="stat"><b>' + st.unique_users + "</b><span>参与人数</span></div>" +
        '<div class="stat"><b>' + st.total_draws + "</b><span>抽奖次数</span></div>" +
        '<div class="stat"><b>' + (dash.share_rate == null ? "—" : pct(dash.share_rate)) + "</b><span>结果页分享率（北极星）· 分享 " + (ev.share || 0) + " / 浏览 " + (ev.result_view || 0) + "</span></div>" +
        '<div class="stat"><b>' + esc(money(dash.issued_face_value)) + "</b><span>已发券面值 · 人均 " + esc(money(dash.cost_per_user)) + "</span></div></div>" +
        '<table style="margin-top:14px"><tr><th>档位</th><th>奖品</th><th>概率</th><th>总量</th><th>剩余</th><th>已发 / 库存</th></tr>' + tierRows + "</table>" +
        (personas.length ? '<p class="small muted" style="margin-top:10px">人格分布：' + personas.map(function (k) { return esc(k) + " " + dash.personas[k]; }).join("　") + "</p>" : "") +
        '<p class="small muted">测试开始 ' + (ev.quiz_start || 0) + " · 测完 " + (ev.quiz_done || 0) + " · 存海报 " + (ev.poster_save || 0) + " · 重测 " + (ev.retake || 0) + "</p></div>" +
        '<div class="card"><h2>一句话修改</h2><div class="row"><input type="text" id="mod" class="grow" placeholder="例如：头奖库存追加 30 份"><button class="btn primary" id="modbtn">生成改动</button></div>' +
        '<div class="chips">' + MOD_EXAMPLES.map(function (e) { return '<span class="chip" data-mod="' + esc(e) + '">' + esc(e) + "</span>"; }).join("") + "</div></div>" +
        '<div class="card"><h2>复用到其他站点</h2><div class="row"><input type="text" id="reuse" class="grow" placeholder="例如：复制一份给英国站，时间保持不变"><button class="btn" id="reusebtn">生成复用草稿</button></div>' +
        '<div class="chips">' + REUSE_EXAMPLES.map(function (e) { return '<span class="chip" data-reuse="' + esc(e) + '">' + esc(e) + "</span>"; }).join("") + "</div>" +
        '<p class="muted small">系统会自动换成目标站点的币种、时区和语言，并在“系统补全”里列出。</p></div>' +
        '<div class="card"><h2>当前规则</h2><div class="summary">' + esc(a.rule_summary) + "</div></div>" +
        '<div class="card"><h2>版本历史</h2><table><tr><th>版本</th><th>说明</th><th>发布时间</th><th>审批</th><th>关键改动</th><th></th></tr>' +
        a.versions.slice().reverse().map(function (v) {
          return "<tr><td><b>v" + v.v + "</b>" + (v.v === a.live_version ? ' <span class="badge ok">线上</span>' : "") + "</td><td>" + esc(v.note) + "</td><td>" + esc((v.published_at || "").slice(0, 16).replace("T", " ")) + "</td><td>" + esc(v.approver || "—") + "</td><td>" +
            ((v.changes || []).length ? v.changes.slice(0, 3).map(function (c) { return '<span class="path">' + esc(c.path) + "</span>：" + short(c.before) + " → " + short(c.after); }).join("<br>") + (v.changes.length > 3 ? "<br>…共 " + v.changes.length + " 处" : "") : '<span class="muted">—</span>') +
            "</td><td>" + (v.v !== a.live_version ? '<button class="btn sm" data-rb="' + v.v + '">回滚到此版本</button>' : "") + "</td></tr>";
        }).join("") + "</table></div>";
      function go(kind, inputId, btn) {
        var text = document.getElementById(inputId).value.trim();
        if (!text) return toast("先写一句话", true);
        busy(btn, true, "生成中");
        api("/api/console/" + kind, { activity_id: aid, text: text }).then(function (d) { S.tab = kind === "modify" ? "diff" : "assume"; location.hash = "draft/" + d.id; })
          .catch(function (e) { busy(btn, false); fail(e); });
      }
      document.getElementById("modbtn").onclick = function () { go("modify", "mod", this); };
      document.getElementById("reusebtn").onclick = function () { go("reuse", "reuse", this); };
      $main.querySelectorAll("[data-mod]").forEach(function (c) { c.onclick = function () { document.getElementById("mod").value = c.dataset.mod; }; });
      $main.querySelectorAll("[data-reuse]").forEach(function (c) { c.onclick = function () { document.getElementById("reuse").value = c.dataset.reuse; }; });
      $main.querySelectorAll("[data-rb]").forEach(function (b) {
        b.onclick = function () {
          busy(b, true, "生成中");
          api("/api/console/activities/" + aid + "/rollback", { version: +b.dataset.rb }).then(function (d) { S.tab = "diff"; location.hash = "draft/" + d.id; }).catch(function (e) { busy(b, false); fail(e); });
        };
      });
      var feat = document.getElementById("feat");
      if (feat) feat.onclick = function () { api("/api/console/activities/" + aid + "/feature", {}).then(function () { toast("已设为用户端首页活动"); viewActivity(aid); }).catch(fail); };
    }).catch(fail);
  }

  loadHealth().then(route);
})();
