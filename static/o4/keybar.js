/* Static-build chrome: the "this is a browser demo" badge, and the console's key bar.
 *
 * Nothing in here exists in the Python app -- it is the UI for the two things that are only true of
 * the static build: the prize engine runs in this browser, and the AI key (if any) is yours.
 *
 * The key lives in page memory only (O4.llm.CONFIG). It is never written to localStorage, never put
 * in a URL, and the only request it is ever attached to is the one to API_BASE.
 */
(function (O4) {
  "use strict";
  var isConsole = /console\.html$/.test(location.pathname) || !!document.getElementById("main");

  var CSS = [
    ".o4s-badge{position:fixed;z-index:9998;bottom:10px;left:10px;max-width:min(360px,calc(100vw - 20px));",
    "  font:500 11px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#fff;background:rgba(17,17,17,.88);",
    "  border-radius:10px;padding:8px 10px;box-shadow:0 2px 12px rgba(0,0,0,.25)}",
    ".o4s-badge a{color:#ffd86b}",
    ".o4s-badge b{display:block;font-size:11px;letter-spacing:.02em;margin-bottom:2px}",
    ".o4s-badge button{all:unset;cursor:pointer;color:#ffd86b;text-decoration:underline;font:inherit}",
    ".o4s-bar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;gap:8px;align-items:center;",
    "  padding:8px 16px;background:#111;color:#f5f5f5;font:500 12px/1.6 system-ui,-apple-system,sans-serif}",
    ".o4s-bar .o4s-t{font-weight:700;margin-right:4px}",
    ".o4s-bar input{font:inherit;padding:4px 8px;border:1px solid #444;border-radius:6px;background:#1d1d1d;color:#fff}",
    ".o4s-bar input#o4s-key{min-width:220px;flex:1 1 220px}",
    ".o4s-bar input#o4s-model{width:150px}",
    ".o4s-bar input#o4s-base{width:220px}",
    ".o4s-bar button{font:inherit;padding:4px 10px;border:0;border-radius:6px;background:#ffd86b;color:#111;cursor:pointer;font-weight:700}",
    ".o4s-bar button.ghost{background:#2a2a2a;color:#eee;font-weight:500}",
    ".o4s-bar .o4s-s{opacity:.75}",
    ".o4s-bar .o4s-s.on{color:#8ef0b0;opacity:1}",
    ".o4s-bar details{flex:0 0 100%;margin-top:2px}",
    ".o4s-bar summary{cursor:pointer;opacity:.75}",
    ".o4s-bar .o4s-warn{flex:0 0 100%;opacity:.7;font-weight:400}"
  ].join("");

  function style() {
    var s = document.createElement("style");
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function badge() {
    var d = document.createElement("div");
    d.className = "o4s-badge";
    var extra = O4.stateOverride
      ? " · 演示状态：<b style=\"display:inline\">" + O4.stateOverride + "</b>"
      : "";
    d.innerHTML = "<b>静态 demo · 发奖引擎跑在你的浏览器里</b>" +
      "扣次数、扣库存、幂等 request_id 的规则和服务端一致，但计数存在 localStorage，" +
      "只属于这个浏览器。" + extra +
      " <button type=\"button\" id=\"o4s-reset\">清空本地数据</button>";
    document.body.appendChild(d);
    d.querySelector("#o4s-reset").onclick = function () {
      if (!window.confirm("清空这个浏览器里的 demo 数据（活动、草稿、抽奖记录）？")) return;
      try {
        O4.store.reset();
        Object.keys(localStorage).filter(function (k) { return k.indexOf("o4:") === 0; })
          .forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) { /* ignore */ }
      location.reload();
    };
  }

  function keybar() {
    var bar = document.createElement("div");
    bar.className = "o4s-bar";
    bar.innerHTML =
      '<span class="o4s-t">AI key</span>' +
      '<input id="o4s-key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-... （留空 = 规则模式，什么都不外发）">' +
      '<button type="button" id="o4s-use">启用</button>' +
      '<button type="button" class="ghost" id="o4s-clear">清除</button>' +
      '<span class="o4s-s" id="o4s-state">规则解析模式（无需 AI）</span>' +
      '<details><summary>模型与端点</summary><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">' +
      '<input id="o4s-base" spellcheck="false" placeholder="API_BASE">' +
      '<input id="o4s-model" spellcheck="false" placeholder="MODEL">' +
      "</div></details>" +
      '<span class="o4s-warn">⚠︎ key 只存在这个标签页的内存里，不写 localStorage、不进仓库、不发给任何第三方；' +
      '但前端直连会把 key 暴露在浏览器里，只适合本地 / 个人 demo，不要把带 key 的构建公开部署。</span>';
    document.body.insertBefore(bar, document.body.firstChild);

    var key = bar.querySelector("#o4s-key"), base = bar.querySelector("#o4s-base"),
        model = bar.querySelector("#o4s-model"), state = bar.querySelector("#o4s-state");
    base.value = O4.llm.CONFIG.API_BASE;
    model.value = O4.llm.CONFIG.MODEL;

    function paint() {
      var on = O4.llm.available();
      state.className = "o4s-s" + (on ? " on" : "");
      state.textContent = on ? "AI 解析 · " + O4.llm.model()
        : (O4.llm.disabled || "规则解析模式（无需 AI）");
      // console.js paints the same line from /api/console/health on load; keep it in step without
      // re-rendering the page, so a sentence already typed into the form is not lost
      var line = document.querySelector("[data-mode-line]");
      if (line) {
        line.className = "mode-line" + (on ? " ai" : "");
        line.textContent = on ? "AI 解析 · " + O4.llm.model() : "规则解析模式（无需 AI）";
        line.title = on ? "一句话由 AI 解析，失败时自动退回内置规则"
          : "需求解析与文案由内置规则和模板完成；粘上可用的 AI key 后会自动切换";
      }
    }
    bar.querySelector("#o4s-use").onclick = function () {
      O4.llm.setBase(base.value);
      O4.llm.setModel(model.value);
      O4.llm.setKey(key.value);
      key.value = key.value ? "••••••••" : "";
      paint();
    };
    bar.querySelector("#o4s-clear").onclick = function () {
      O4.llm.setKey("");
      key.value = "";
      paint();
    };
    key.addEventListener("keydown", function (e) { if (e.key === "Enter") bar.querySelector("#o4s-use").click(); });
    paint();
  }

  function start() {
    style();
    badge();
    if (isConsole) keybar();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(window.O4 = window.O4 || {});
