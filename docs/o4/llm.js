/* Browser port of app/ai/llm.py: an OpenAI-compatible Chat Completions client.
 *
 * Bring your own key. Edit CONFIG below, or paste a key into the bar at the top of the console --
 * same shape as drill-buddy's CONFIG:
 *
 *   const CONFIG = {
 *     API_BASE: "https://api.openai.com/v1",
 *     API_KEY: "",   // your key -- kept in page memory only, never sent anywhere else
 *     MODEL: "gpt-5.4-mini",
 *     DEMO_MODE: false,
 *   };
 *
 * Any OpenAI-compatible /chat/completions endpoint works -- change API_BASE and MODEL.
 * WARNING: direct browser calls expose the key in the frontend. Local demos only; never deploy a
 * public build with a key inside. A key you paste into the bar lives in this tab's memory only: it
 * is never written to localStorage, never put in a URL, and goes nowhere except API_BASE.
 *
 * With no key the console runs in rules mode (app/ai/offline.py, ported in offline.js) and nothing
 * leaves the page at all.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;

  var CONFIG = {
    API_BASE: "https://api.openai.com/v1",
    API_KEY: "",            // your key -- kept in page memory only, never sent anywhere else
    MODEL: "gpt-5.4-mini",
    DEMO_MODE: false        // true forces rules mode even when a key is present
  };

  var L = { CONFIG: CONFIG, disabled: "", lastError: "" };

  function AIUnavailable(msg) { var e = new Error(msg); e.aiUnavailable = true; return e; }
  function BadJSON(msg) { var e = AIUnavailable(msg); e.badJson = true; return e; }
  L.AIUnavailable = AIUnavailable;
  L.isUnavailable = function (e) { return !!(e && e.aiUnavailable); };
  L.isBadJson = function (e) { return !!(e && e.badJson); };

  L.available = function () { return !!CONFIG.API_KEY && !CONFIG.DEMO_MODE && !L.disabled; };
  L.model = function () { return CONFIG.MODEL; };

  L.setKey = function (key) {
    CONFIG.API_KEY = String(key || "").trim();
    L.disabled = "";
    L.lastError = "";
  };
  L.setModel = function (m) { if (String(m || "").trim()) CONFIG.MODEL = String(m).trim(); };
  L.setBase = function (b) { if (String(b || "").trim()) CONFIG.API_BASE = String(b).trim().replace(/\/+$/, ""); };

  function url() { return CONFIG.API_BASE.replace(/\/+$/, "") + "/chat/completions"; }

  function headers() {
    var h = { "Content-Type": "application/json", "Authorization": "Bearer " + CONFIG.API_KEY };
    // Anthropic's OpenAI-compatible endpoint refuses browser calls without this opt-in header
    if (/(^|\.)anthropic\.com$/.test(function () { try { return new URL(url()).hostname; } catch (e) { return ""; } }())) {
      h["anthropic-dangerous-direct-browser-access"] = "true";
    }
    return h;
  }

  function nowIso() { return new Date().toISOString(); }

  var noResponseFormat = false;
  var extra = { reasoning_effort: "low" };

  /* Ask for a JSON object. Appends {called_at, model, purpose, raw_output} to `calls`.
     Resolves with the parsed object, rejects with an AIUnavailable-style error. */
  L.jsonCall = function (system, user, purpose, calls, timeoutMs) {
    if (!CONFIG.API_KEY) return Promise.reject(AIUnavailable("API key is not set"));
    var body = { model: CONFIG.MODEL, messages: [{ role: "system", content: system }, { role: "user", content: user }] };
    if (!noResponseFormat) body.response_format = { type: "json_object" };
    Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
    var attempt = 0, last = "";

    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    function once() {
      attempt += 1;
      var calledAt = nowIso();
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 90000);
      return fetch(url(), { method: "POST", headers: headers(), body: JSON.stringify(body),
                            signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          clearTimeout(timer);
          return r.text().then(function (text) { return { ok: r.ok, status: r.status, text: text }; });
        }, function (e) {
          clearTimeout(timer);
          last = e && e.name === "AbortError" ? "request timed out" : (e && e.message) || "network error";
          if (attempt >= 3) throw AIUnavailable(last);
          return sleep(1000 * attempt).then(once);
        })
        .then(function (res) {
          if (!res || res.parsed) return res;
          if (!res.ok) {
            var detail = String(res.text || "").slice(0, 400);
            if (res.status === 400 && detail.indexOf("reasoning_effort") >= 0 && body.reasoning_effort !== undefined) {
              delete body.reasoning_effort;
              extra = {};
              return once();
            }
            if (res.status === 400 && detail.indexOf("response_format") >= 0 && body.response_format !== undefined) {
              // some OpenAI-compatible endpoints reject {"type": "json_object"}; the prompt already asks for JSON
              delete body.response_format;
              noResponseFormat = true;
              return once();
            }
            last = "HTTP " + res.status + ": " + detail;
            L.lastError = last;
            if (detail.indexOf("insufficient_quota") >= 0 || detail.indexOf("credit_balance") >= 0 ||
                res.status === 401 || res.status === 403) {
              L.disabled = "AI 账户不可用（额度用完或 key 无效）";
              throw AIUnavailable(L.disabled);
            }
            if ([429, 500, 502, 503, 504].indexOf(res.status) >= 0 && attempt < 3) {
              return sleep(1500 * attempt).then(once);
            }
            throw AIUnavailable(last);
          }
          var resp;
          try { resp = JSON.parse(res.text); } catch (e) { throw AIUnavailable("endpoint did not return JSON"); }
          var raw = ((((resp.choices || [])[0] || {}).message || {}).content) || "";
          calls.push({ called_at: calledAt, model: resp.model || CONFIG.MODEL, purpose: purpose, raw_output: raw });
          try { return { parsed: true, value: JSON.parse(raw) }; }
          catch (e) {
            var m = /\{[\s\S]*\}/.exec(raw);
            if (!m) throw BadJSON("model did not return JSON");
            try { return { parsed: true, value: JSON.parse(m[0]) }; }
            catch (e2) { throw BadJSON("invalid JSON: " + e2.message); }
          }
        });
    }

    return once().then(function (res) { return res.value; });
  };

  L.systems = { EXTRACT: D.EXTRACT_SYSTEM, DIRECTIONS: D.DIRECTIONS_SYSTEM, COPY: D.COPY_SYSTEM,
                MODIFY: D.MODIFY_SYSTEM, REUSE: D.REUSE_SYSTEM, BANK: D.BANK_SYSTEM };

  O4.llm = L;
})(window.O4 = window.O4 || {});
