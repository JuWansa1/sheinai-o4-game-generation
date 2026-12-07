"""Config toolkit: validation, checker export, plain-language summary, cost, diff, change ops, risk."""
import copy
import math
import re
from datetime import datetime, timezone

from .engine import parse_runtime_config
from .sites import CURRENCY_SYMBOL, CURRENCY_ZH, offset_matches, parse_ts, site, valid_tz

GAMEPLAYS = {"wheel": "转盘", "scratch": "刮刮卡", "checkin": "签到", "group_buy": "拼团", "quiz": "测试导购",
             "mystery_box": "盲盒", "calendar": "倒数日历", "assist": "好友助力"}
REWARD_TYPES = {"coupon", "free_shipping", "points", "gift", "product"}
STD_RULE_KEYS = {"group_size": 2, "leader_bonus_draws": 0, "share_bonus_draws": 0,
                 "checkin_days_required": 1, "invite_required": 1}
LOCALE_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$")
PROMISE_WORDS = ["guarantee", "guaranteed", "everyone wins", "sure win", "100% win", "always win", "必中", "稳中",
                 "人人有奖", "包中", "保证中奖", "百分百中", "garantizado", "garantido", "garanti", "مضمون"]
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
CURRENCY_WORDS = {
    "USD": ["usd", "美元", "dollar", "dollars", "دولار"], "AUD": ["aud", "澳元"], "BRL": ["brl", "雷亚尔", "reais", "real"],
    "CAD": ["cad", "加元"], "EUR": ["eur", "欧元", "euro", "euros"], "GBP": ["gbp", "英镑", "pound", "pounds"],
    "JPY": ["jpy", "日元", "円"], "MXN": ["mxn", "比索", "peso", "pesos"], "SGD": ["sgd", "新加坡元"],
    "SAR": ["sar", "里亚尔", "riyal", "riyals", "ريال"], "AED": ["aed", "迪拉姆", "درهم"],
    "CHF": ["chf", "瑞士法郎", "法郎", "franc", "francs"],
}


# ----------------------------------------------------------------------------- paths
def parse_path(path):
    toks = []
    for part in path.split("."):
        m = re.match(r"^([^\[\]]+)((\[\d+\])*)$", part)
        if not m:
            raise ValueError("bad path: " + path)
        toks.append(m.group(1))
        for idx in re.findall(r"\[(\d+)\]", m.group(2)):
            toks.append(int(idx))
    return toks


def get_path(obj, path, default=None):
    cur = obj
    for t in parse_path(path):
        try:
            cur = cur[t]
        except (KeyError, IndexError, TypeError):
            return default
    return cur


def set_path(obj, path, value):
    toks = parse_path(path)
    cur = obj
    for t, nxt in zip(toks[:-1], toks[1:]):
        if isinstance(t, int):
            cur = cur[t]
        else:
            if t not in cur or cur[t] is None:
                cur[t] = [] if isinstance(nxt, int) else {}
            cur = cur[t]
    cur[toks[-1]] = value


# ----------------------------------------------------------------------------- export
def to_minimal(cfg):
    lim = cfg.get("limits") or {}
    return {"activity_id": cfg.get("activity_id"),
            "per_user_draws": lim.get("per_user_draws"),
            "per_user_wins": lim.get("per_user_wins"),
            "time_window": {"start": (cfg.get("time_window") or {}).get("start"),
                            "end": (cfg.get("time_window") or {}).get("end")},
            "tiers": [{"prize_id": t.get("prize_id"), "probability": t.get("probability"),
                       "stock_total": t.get("stock_total")} for t in cfg.get("tiers") or []]}


# ----------------------------------------------------------------------------- naming
def money(value, currency):
    if value is None:
        return "?"
    v = int(value) if float(value).is_integer() else value
    sym = CURRENCY_SYMBOL.get(currency)
    if not sym:
        return "%s %s" % (v, currency or "")
    return "%s %s" % (sym, v) if sym[-1].isalpha() else "%s%s" % (sym, v)  # 字母结尾的符号（kr、CHF、$MXN）后面空一格


def reward_label_zh(r):
    t = (r or {}).get("type")
    v = (r or {}).get("value")
    cur = (r or {}).get("currency")
    vs = int(v) if isinstance(v, (int, float)) and float(v).is_integer() else v
    if t == "coupon":
        s = "%s %s券" % (vs, CURRENCY_ZH.get(cur, cur or ""))
        if r.get("min_spend"):
            s += "（满 %s 可用）" % (int(r["min_spend"]) if float(r["min_spend"]).is_integer() else r["min_spend"])
        return s
    if t == "product":
        return "%s %s 购指定商品" % (vs, CURRENCY_ZH.get(cur, cur or ""))
    if t == "points":
        return "%s 积分" % vs
    if t == "free_shipping":
        return "免邮券"
    if t == "gift":
        return "实物小礼品"
    return str(t)


def reward_label_en(r):
    t = (r or {}).get("type")
    v = (r or {}).get("value")
    cur = (r or {}).get("currency")
    vs = int(v) if isinstance(v, (int, float)) and float(v).is_integer() else v
    if t == "coupon":
        s = "%s off" % money(v, cur)
        if r.get("min_spend"):
            s += " orders %s+" % money(r["min_spend"], cur)
        return s
    if t == "product":
        return "Featured item for %s" % money(v, cur)
    if t == "points":
        return "%s points" % vs
    if t == "free_shipping":
        return "Free shipping"
    if t == "gift":
        return "Surprise gift"
    return str(t)


def reward_label_es(r):
    t = (r or {}).get("type")
    v = (r or {}).get("value")
    cur = (r or {}).get("currency")
    vs = int(v) if isinstance(v, (int, float)) and float(v).is_integer() else v
    if t == "coupon":
        s = "Cupón de %s" % money(v, cur)
        if r.get("min_spend"):
            s += " en compras desde %s" % money(r["min_spend"], cur)
        return s
    if t == "product":
        return "Producto destacado por %s" % money(v, cur)
    if t == "points":
        return "%s puntos" % vs
    if t == "free_shipping":
        return "Envío gratis"
    if t == "gift":
        return "Regalo sorpresa"
    return str(t)


# ----------------------------------------------------------------------------- validation
def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def check_copy(cfg):
    """Copy must not promise prizes and must quote the same numbers as the config."""
    errors = []
    tiers = cfg.get("tiers") or []
    money_values = set()
    for t in tiers:
        r = t.get("reward") or {}
        for k in ("value", "min_spend"):
            if _num(r.get(k)):
                money_values.add(float(r[k]))
    texts = []
    for loc, c in (cfg.get("copy") or {}).items():
        if isinstance(c, dict):
            for k, v in c.items():
                if isinstance(v, str):
                    texts.append(("copy.%s.%s" % (loc, k), v))
                elif isinstance(v, list):
                    for i, s in enumerate(v):
                        if isinstance(s, str):
                            texts.append(("copy.%s.%s[%d]" % (loc, k, i), s))
    for loc, c in ((cfg.get("no_prize") or {}).get("i18n") or {}).items():
        if isinstance(c, dict) and isinstance(c.get("text"), str):
            texts.append(("no_prize.i18n.%s.text" % loc, c["text"]))
    for i, t in enumerate(tiers):
        for loc, c in (t.get("i18n") or {}).items():
            if isinstance(c, dict) and isinstance(c.get("name"), str):
                texts.append(("tiers[%d].i18n.%s.name" % (i, loc), c["name"]))
                r = t.get("reward") or {}
                if r.get("type") in ("coupon", "product", "points") and _num(r.get("value")):
                    nums = [float(n.replace(",", "")) for n in re.findall(r"\d[\d,]*(?:\.\d+)?", c["name"].translate(ARABIC_DIGITS))]
                    if float(r["value"]) not in nums:
                        errors.append({"path": "tiers[%d].i18n.%s.name" % (i, loc),
                                       "message": "奖品名称“%s”与配置面值 %s 不一致" % (c["name"], r["value"])})
    sym_re = r"(?:R\$|A\$|S\$|C\$|MX\$|[$€£¥₹₩])"
    code_words = sorted({w for ws in CURRENCY_WORDS.values() for w in ws}, key=len, reverse=True)
    word_re = "|".join(re.escape(w) for w in code_words)
    pat1 = re.compile(sym_re + r"\s?(\d[\d,]*(?:\.\d+)?)")
    pat2 = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s?(?:" + word_re + r")(?![a-z])", re.I)
    pat3 = re.compile(r"(?<![a-z])(?:" + word_re + r")\s?(\d[\d,]*(?:\.\d+)?)", re.I)
    for path, text in texts:
        low = text.lower().translate(ARABIC_DIGITS)
        for w in PROMISE_WORDS:
            if w in low:
                errors.append({"path": path, "message": "文案含有许诺性表达“%s”，可能向用户许诺未抽中的奖品" % w})
        for pat in (pat1, pat2, pat3):
            for m in pat.finditer(low):
                try:
                    n = float(m.group(1).replace(",", ""))
                except ValueError:
                    continue
                if n not in money_values:
                    errors.append({"path": path, "message": "文案中的金额 %s 在奖品配置里不存在（“%s”）" % (m.group(0).strip(), text[:60])})
    return errors


def validate(cfg, budget=None, live_stats=None, now=None):
    """Returns {"ok", "errors", "warnings"}; errors block confirmation."""
    errors, warnings = [], []

    def err(path, msg):
        errors.append({"path": path, "message": msg})

    def warn(path, msg):
        warnings.append({"path": path, "message": msg})

    if not isinstance(cfg, dict):
        return {"ok": False, "errors": [{"path": "", "message": "配置必须是 JSON 对象"}], "warnings": []}
    try:
        parse_runtime_config(cfg)
    except ValueError as e:
        err("", "发奖引擎无法加载：%s" % e)
    tiers = cfg.get("tiers") or []
    psum = sum(t.get("probability") or 0 for t in tiers if _num(t.get("probability")))
    if psum > 1 + 1e-9:
        err("tiers[*].probability", "各档中奖概率之和为 %.1f%%，超过 100%%" % (psum * 100))
    g = cfg.get("gameplay")
    if not isinstance(g, str) or not g:
        err("gameplay", "缺少玩法类型")
    s = site(cfg.get("region"))
    if not s:
        if not (isinstance(cfg.get("region"), str) and re.match(r"^[A-Z]{2}$", cfg.get("region") or "")):
            err("region", "站点代码 %r 不在站点表中" % cfg.get("region"))
    locs = cfg.get("locales")
    if not isinstance(locs, list) or not locs or not all(isinstance(x, str) and LOCALE_RE.match(x) for x in locs):
        err("locales", "locales 必须是非空的 BCP 47 语言标签数组")
        locs = []
    if cfg.get("default_locale") not in locs:
        err("default_locale", "默认语言 %r 不在 locales 中" % cfg.get("default_locale"))
    for loc in (cfg.get("copy") or {}):
        if loc not in locs:
            err("copy." + loc, "文案语言 %s 不在 locales 中" % loc)
    for i, t in enumerate(tiers):
        for loc in (t.get("i18n") or {}):
            if loc not in locs:
                err("tiers[%d].i18n.%s" % (i, loc), "奖品名称语言 %s 不在 locales 中" % loc)
    tw = cfg.get("time_window") or {}
    tzname = tw.get("timezone")
    if not valid_tz(tzname):
        err("time_window.timezone", "时区 %r 不是有效的 IANA 时区名" % tzname)
    else:
        for k in ("start", "end"):
            try:
                ok = offset_matches(tw.get(k), tzname)
                if ok is False:
                    err("time_window." + k, "%s 的偏移量与 %s 当时的实际偏移不一致" % (tw.get(k), tzname))
            except (ValueError, TypeError):
                pass
    try:
        start, end = parse_ts(tw.get("start")), parse_ts(tw.get("end"))
        now = now or datetime.now(timezone.utc)
        if end < now:
            warn("time_window", "活动时间（%s 至 %s）已经过去；如果指的是明年，请改成 2027 年" % (tw.get("start")[:10], tw.get("end")[:10]))
        elif start < now < end:
            warn("time_window", "活动开始时间早于现在，发布后立即生效")
    except (ValueError, TypeError, AttributeError):
        pass
    lim = cfg.get("limits") or {}
    pud, puw = lim.get("per_user_draws"), lim.get("per_user_wins")
    if lim.get("reset_period") not in ("none", "daily"):
        err("limits.reset_period", "reset_period 只能是 none 或 daily")
    if _num(pud) and _num(puw) and puw > pud:
        err("limits.per_user_wins", "中奖上限（%s）大于参与次数上限（%s）" % (puw, pud))
    rules = cfg.get("gameplay_rules") or {}
    for k, lo in STD_RULE_KEYS.items():
        if k in rules and (not isinstance(rules[k], int) or isinstance(rules[k], bool) or rules[k] < lo):
            err("gameplay_rules." + k, "%s 必须是 ≥ %d 的整数" % (k, lo))
    if rules.get("share_bonus_draws"):
        warn("gameplay_rules.share_bonus_draws", "分享后奖励抽奖次数，可能被平台视为诱导分享；建议只把分享做成可选，并在规则页说明")
    chosen = (cfg.get("meta") or {}).get("currency")  # 运营在控制台选定的币种，优先于站点默认币种
    cur = chosen or (s["currency"] if s else None)
    cur_name = "活动币种" if chosen else "站点币种"
    for i, t in enumerate(tiers):
        r = t.get("reward") or {}
        rt = r.get("type")
        if rt not in REWARD_TYPES:
            err("tiers[%d].reward.type" % i, "权益类型 %r 不合法" % rt)
            continue
        if not _num(r.get("value")) or r.get("value") <= 0:
            err("tiers[%d].reward.value" % i, "权益数值必须是正数")
        if rt in ("coupon", "product"):
            if not r.get("currency"):
                err("tiers[%d].reward.currency" % i, "优惠券和指定商品必须写币种")
            elif cur and r.get("currency") != cur:
                err("tiers[%d].reward.currency" % i, "币种 %s 与%s %s 不一致" % (r.get("currency"), cur_name, cur))
        elif r.get("currency"):
            err("tiers[%d].reward.currency" % i, "%s 类型的奖品不写币种" % rt)
        if rt == "coupon" and _num(r.get("min_spend")) and _num(r.get("value")) and r["min_spend"] < r["value"]:
            warn("tiers[%d].reward.min_spend" % i, "使用门槛低于券面值，相当于白送")
    if len(tiers) >= 2:
        vals = [(t.get("reward") or {}) for t in tiers]
        if all(v.get("type") == "coupon" for v in vals[:2]) and _num(tiers[0].get("probability")) and _num(tiers[1].get("probability")):
            if tiers[0]["probability"] > tiers[1]["probability"] and (vals[0].get("value") or 0) > (vals[1].get("value") or 0):
                warn("tiers[0].probability", "头奖概率高于二等奖，成本风险较高")
    if not isinstance(cfg.get("assumptions"), list):
        err("assumptions", "assumptions 必须是数组（没有补全时写空数组）")
    else:
        for i, a in enumerate(cfg["assumptions"]):
            if not isinstance(a, dict) or not all(isinstance(a.get(k), str) and a.get(k) for k in ("path", "value", "reason")):
                err("assumptions[%d]" % i, "每条补全声明需要 path、value、reason")
    for e in check_copy(cfg):
        err(e["path"], e["message"])
    if live_stats:
        issued = {t["prize_id"]: t["issued"] for t in live_stats.get("tiers", [])}
        for i, t in enumerate(tiers):
            if _num(t.get("stock_total")) and t["stock_total"] < issued.get(t.get("prize_id"), 0):
                err("tiers[%d].stock_total" % i, "库存 %s 低于已发放的 %s 份" % (t["stock_total"], issued[t["prize_id"]]))
    if budget is not None:
        c = cost_estimate(cfg)
        worst = c["worst_case_money"].get(cur or "", 0)
        if worst > budget:
            err("tiers[*].stock_total", "最坏情况成本 %s 超过预算 %s" % (money(worst, cur), money(budget, cur)))
    return {"ok": not errors, "errors": errors, "warnings": warnings}


# ----------------------------------------------------------------------------- summary & cost
def _date_local(ts):
    try:
        return parse_ts(ts).strftime("%Y-%m-%d %H:%M")
    except (ValueError, TypeError):
        return str(ts)


def rule_summary_zh(cfg):
    s = site(cfg.get("region")) or {}
    lim = cfg.get("limits") or {}
    tw = cfg.get("time_window") or {}
    rules = cfg.get("gameplay_rules") or {}
    g = cfg.get("gameplay")
    lines = []
    lines.append("%s · %s：%s 至 %s（%s 当地时间）。" % (s.get("name_zh", cfg.get("region")), GAMEPLAYS.get(g, g),
                                                   _date_local(tw.get("start")), _date_local(tw.get("end")), tw.get("timezone")))
    how = {"checkin": "连续签到 %s 天后获得抽奖机会" % rules.get("checkin_days_required", "?"),
           "group_buy": "%s 人成团后开奖%s" % (rules.get("group_size", "?"),
                                             "，团长额外 %d 次" % rules["leader_bonus_draws"] if rules.get("leader_bonus_draws") else ""),
           "assist": "邀请满 %s 位好友助力后可以抽奖" % rules.get("invite_required", "?"),
           "quiz": "答完测试题后开盒抽奖%s" % ("，分享结果额外 %d 次" % rules["share_bonus_draws"] if rules.get("share_bonus_draws") else ""),
           }.get(g)
    if how:
        lines.append(how + "。")
    per = "每天" if lim.get("reset_period") == "daily" else "整场"
    wins = "不限中奖次数" if lim.get("per_user_wins") is None else "整场最多中奖 %s 次" % lim.get("per_user_wins")
    lines.append("每人%s %s 次机会，%s。" % (per, lim.get("per_user_draws"), wins))
    psum = 0.0
    parts = []
    for i, t in enumerate(cfg.get("tiers") or []):
        p = t.get("probability") or 0
        psum += p
        parts.append("%s %s：%s 份，单次中奖概率 %s" % ("①②③④⑤⑥⑦⑧"[i] if i < 8 else str(i + 1),
                                                   reward_label_zh(t.get("reward")), t.get("stock_total"), pct(p)))
    lines.append("奖品 %d 档——%s。" % (len(parts), "；".join(parts)))
    lines.append("未中奖概率 %s；某档发完后，原本抽中该档的结果记为未中奖，不会改发其他档。" % pct(max(0.0, 1 - psum)))
    return "\n".join(lines)


def pct(p):
    v = p * 100
    return ("%.2f" % v).rstrip("0").rstrip(".") + "%"


def cost_estimate(cfg, redemption=0.6, participants=None):
    lim = cfg.get("limits") or {}
    tiers = cfg.get("tiers") or []
    psum = sum((t.get("probability") or 0) for t in tiers)
    worst, expected = {}, {}
    points = free_ship = products = gifts = 0
    pud = lim.get("per_user_draws") or 1
    if participants is None:
        # Draws needed for the scarcest tier to run out, as a rough reach estimate.
        need = [t["stock_total"] / t["probability"] for t in tiers if (t.get("probability") or 0) > 0 and t.get("stock_total")]
        draws = int(min(need)) if need else 0
        participants = max(1, int(math.ceil(draws / float(pud)))) if draws else 0
    draws = participants * pud
    for t in tiers:
        r = t.get("reward") or {}
        stock = t.get("stock_total") or 0
        p = t.get("probability") or 0
        exp_issued = min(stock, draws * p)
        if r.get("type") == "coupon":
            cur = r.get("currency") or "?"
            worst[cur] = worst.get(cur, 0) + stock * (r.get("value") or 0)
            expected[cur] = expected.get(cur, 0) + exp_issued * (r.get("value") or 0) * redemption
        elif r.get("type") == "points":
            points += stock * (r.get("value") or 0)
        elif r.get("type") == "free_shipping":
            free_ship += stock
        elif r.get("type") == "product":
            products += stock
        elif r.get("type") == "gift":
            gifts += stock
    return {"worst_case_money": {k: round(v, 2) for k, v in worst.items()},
            "expected_money": {k: round(v, 2) for k, v in expected.items()},
            "points_total": points, "free_shipping_total": free_ship, "product_slots": products, "gift_total": gifts,
            "assumed_participants": participants, "assumed_draws": draws, "redemption_rate": redemption,
            "overall_win_rate": round(psum, 4),
            "notes": ["最坏情况 = 各档库存 × 面值之和（券类）", "期望成本 = 预估参与次数 × 中奖率 × 面值 × 核销率 %.0f%%" % (redemption * 100),
                      "预估参与人数按“最稀缺一档恰好发完”估算，可在业务给出目标人数后替换"]}


# ----------------------------------------------------------------------------- diff & change ops
def diff(a, b, path=""):
    out = []
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b), key=lambda x: (list(a).index(x) if x in a else 10 ** 6, x)):
            p = "%s.%s" % (path, k) if path else k
            if k not in a:
                out.append({"path": p, "before": None, "after": b[k]})
            elif k not in b:
                out.append({"path": p, "before": a[k], "after": None})
            else:
                out.extend(diff(a[k], b[k], p))
    elif isinstance(a, list) and isinstance(b, list) and (
            path in ("tiers", "assumptions") or (len(a) == len(b) and all(isinstance(x, dict) for x in a + b))):
        for i in range(max(len(a), len(b))):
            p = "%s[%d]" % (path, i)
            if i >= len(a):
                out.append({"path": p, "before": None, "after": b[i]})
            elif i >= len(b):
                out.append({"path": p, "before": a[i], "after": None})
            else:
                out.extend(diff(a[i], b[i], p))
    elif a != b:
        out.append({"path": path, "before": a, "after": b})
    return out


SCORED_PREFIXES = ("gameplay", "region", "locales", "default_locale", "time_window", "limits", "tiers", "gameplay_rules")


def scored_changes(changes):
    return [c for c in changes if c["path"].split(".")[0].split("[")[0] in SCORED_PREFIXES
            and ".i18n." not in c["path"] and ".display" not in c["path"]]


def apply_ops(cfg, ops):
    """Apply an AI-proposed change list. Returns (new_cfg, applied, errors)."""
    new = copy.deepcopy(cfg)
    applied, errors = [], []
    for op in ops or []:
        kind, path = op.get("op"), op.get("path")
        try:
            if kind == "set":
                set_path(new, path, op.get("value"))
            elif kind in ("increase", "decrease"):
                cur = get_path(new, path)
                by = op.get("by")
                if not _num(cur) or not _num(by):
                    raise ValueError("%s 不是数值，无法增减" % path)
                set_path(new, path, cur + by if kind == "increase" else cur - by)
            elif kind == "append_tier":
                new.setdefault("tiers", []).append(op.get("tier"))
            elif kind == "remove_tier":
                del new["tiers"][int(op.get("index"))]
            else:
                raise ValueError("未知操作 %r" % kind)
            applied.append(op)
        except (ValueError, KeyError, IndexError, TypeError) as e:
            errors.append({"path": path or "", "message": "无法执行改动：%s" % e})
    return new, applied, errors


MONEY_PATTERNS = (r"^tiers\[\d+\]\.probability$", r"^tiers\[\d+\]\.stock_total$", r"^tiers\[\d+\]\.reward\.value$",
                  r"^tiers\[\d+\]\.reward\.min_spend$", r"^tiers\[\d+\]$", r"^budget")


def classify_risk(changes, live=False):
    """Per the PRD: every key change needs a second confirmation; money fields and live edits need approval."""
    reasons, approval = [], False
    shrink = False
    for c in changes:
        p, b, a = c["path"], c["before"], c["after"]
        if any(re.match(pat, p) for pat in MONEY_PATTERNS):
            approval = True
            reasons.append("涉钱字段：%s" % p)
        if (_num(b) and _num(a) and a < b and re.search(r"stock_total|per_user_draws|per_user_wins", p)) or (a is None and b is not None):
            shrink = True
        if p.startswith("copy.") or ".i18n." in p or p.startswith("no_prize"):
            reasons.append("对外文案：%s" % p)
    if shrink:
        reasons.append("缩减类改动（降库存 / 减次数 / 删档位）")
    if live:
        approval = True
        reasons.append("活动进行中的修改")
    return {"confirm": bool(changes), "approval": approval, "reasons": sorted(set(reasons))}
