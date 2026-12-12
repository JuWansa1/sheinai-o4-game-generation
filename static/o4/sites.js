/* Browser port of app/core/sites.py: the site table and the timezone helpers.
 *
 * The tables themselves are not duplicated here -- tools/build_static.py dumps them out of
 * sites.py into data.js. Only the three functions that need a real timezone database are
 * re-implemented, on top of Intl.DateTimeFormat instead of Python's zoneinfo.
 */
(function (O4) {
  "use strict";
  var D = window.O4_DATA.tables;
  var S = {};

  function pad(n, w) { var s = String(Math.abs(n)); while (s.length < (w || 2)) s = "0" + s; return s; }

  S.normRegion = function (code) {
    if (!code) return null;
    var c = String(code).trim().toUpperCase();
    return D.ALIASES[c] || c;
  };

  S.site = function (region) {
    var r = S.normRegion(region), s = D.SITES[r];
    if (!s) return null;
    return { region: r, name_zh: s[0], name_en: s[1], currency: s[2], main_locale: s[3],
             locales: s[4].slice(), default_timezone: s[5], multi_timezone: s[6] };
  };

  S.validTz = function (name) {
    if (typeof name !== "string" || (name.indexOf("/") < 0 && name !== "UTC")) return false;
    try { new Intl.DateTimeFormat("en-US", { timeZone: name }); return true; } catch (e) { return false; }
  };

  /* Minutes that `tz` is ahead of UTC at the instant `date`. */
  S.tzOffsetMin = function (tz, date) {
    var f;
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit",
                                             day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch (e) { return 0; }
    var p = {}, parts = f.formatToParts(date);
    for (var i = 0; i < parts.length; i++) p[parts[i].type] = parts[i].value;
    var hour = Number(p.hour) % 24;   // some engines report midnight as "24"
    var wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour, Number(p.minute), Number(p.second));
    return Math.round((wall - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  };

  function offsetLabel(min) {
    var sign = min < 0 ? "-" : "+", a = Math.abs(min);
    return sign + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
  }

  /* '2026-11-27', '23:59:59', 'America/New_York' -> RFC 3339 with the zone's real offset then. */
  S.localIso = function (dateStr, timeStr, tzName) {
    var d = String(dateStr).split("-").map(Number);
    var t = String(timeStr || "00:00:00").split(":").map(Number);
    while (t.length < 3) t.push(0);
    var wall = Date.UTC(d[0], d[1] - 1, d[2], t[0] || 0, t[1] || 0, t[2] || 0);
    var off = S.tzOffsetMin(tzName, new Date(wall));
    off = S.tzOffsetMin(tzName, new Date(wall - off * 60000));   // settle on the right side of a DST change
    return (pad(d[0], 4) + "-" + pad(d[1]) + "-" + pad(d[2]) + "T" +
            pad(t[0] || 0) + ":" + pad(t[1] || 0) + ":" + pad(t[2] || 0) + offsetLabel(off));
  };

  var TS_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|z|[+-]\d{2}:?\d{2})$/;

  S.parseTs = function (s) {
    if (typeof s !== "string") throw new Error("time must be a string");
    var m = TS_RE.exec(s.trim());
    if (!m) throw new Error("time needs an offset");
    var d = new Date(s.trim().replace(" ", "T"));
    if (isNaN(d.getTime())) throw new Error("time is not a valid instant");
    return d;
  };

  /* The offset written in the string itself, in minutes. */
  S.tsOffsetMin = function (s) {
    var m = TS_RE.exec(String(s).trim());
    if (!m) throw new Error("time needs an offset");
    var z = m[7];
    if (z === "Z" || z === "z") return 0;
    var sign = z[0] === "-" ? -1 : 1, body = z.slice(1).replace(":", "");
    return sign * (Number(body.slice(0, 2)) * 60 + Number(body.slice(2)));
  };

  /* true / false, or null when the zone is unknown -- same contract as sites.offset_matches. */
  S.offsetMatches = function (ts, tzName) {
    if (!S.validTz(tzName)) return null;
    var d = S.parseTs(ts);
    return S.tsOffsetMin(ts) === S.tzOffsetMin(tzName, d);
  };

  /* Today's date in the activity's own timezone (app/server.py site_today). */
  S.siteToday = function (cfg) {
    var tw = (cfg && cfg.time_window) || {}, tz = tw.timezone;
    var now = new Date();
    var off;
    if (S.validTz(tz)) off = S.tzOffsetMin(tz, now);
    else { try { off = S.tsOffsetMin(tw.start); } catch (e) { off = 0; } }
    var shifted = new Date(now.getTime() + off * 60000);
    return shifted.toISOString().slice(0, 10);
  };

  S.addDays = function (isoDate, days) {
    var d = String(isoDate).split("-").map(Number);
    var t = Date.UTC(d[0], d[1] - 1, d[2]) + days * 86400000;
    return new Date(t).toISOString().slice(0, 10);
  };

  O4.sites = S;
})(window.O4 = window.O4 || {});
