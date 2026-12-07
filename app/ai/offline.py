"""Rule-based fallback so the console works without any AI service.

Produces the same JSON shapes as the AI steps (slots, directions, change list, reuse params, copy),
so the rest of the pipeline is identical in both modes. Handles common Chinese phrasings only.
"""
import re

from ..core import configkit as ck
from ..core.sites import CURRENCY_ZH, SITES, local_iso

CN = {"一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}
N = r"(\d+|[一二两三四五六七八九十])"
CURRENCIES = sorted([("巴西雷亚尔", "BRL"), ("墨西哥比索", "MXN"), ("新加坡元", "SGD"), ("沙特里亚尔", "SAR"), ("瑞典克朗", "SEK"),
                     ("美元", "USD"), ("澳元", "AUD"), ("英镑", "GBP"), ("欧元", "EUR"), ("日元", "JPY"), ("加元", "CAD"),
                     ("雷亚尔", "BRL"), ("比索", "MXN"), ("里亚尔", "SAR"), ("迪拉姆", "AED"), ("兹罗提", "PLN"), ("泰铢", "THB"),
                     ("韩元", "KRW"), ("卢比", "INR"), ("印尼盾", "IDR"), ("瑞士法郎", "CHF"), ("法郎", "CHF")] +
                    [(zh, code) for code, zh in CURRENCY_ZH.items()] +
                    [("港币", "HKD"), ("台币", "TWD"), ("里拉", "TRY"), ("兰特", "ZAR"), ("奈拉", "NGN"), ("坚戈", "KZT"),
                     ("宽扎", "AOA"), ("克瓦查", "ZMW"), ("格查尔", "GTQ"), ("图格里克", "MNT"), ("塞地", "GHS"),
                     ("印度卢比", "INR"), ("阿联酋迪拉姆", "AED"), ("波兰兹罗提", "PLN")], key=lambda x: -len(x[0]))
SITE_WORDS = sorted([(v[0].replace("站", ""), k) for k, v in SITES.items()] +
                    [("中东", "MENA"), ("沙特", "SA"), ("印尼", "ID"), ("英国", "GB")], key=lambda x: -len(x[0]))
GAMEPLAY_KW = [("签到", "checkin"), ("拼团", "group_buy"), ("助力", "assist"), ("测试", "quiz"), ("人格", "quiz"), ("答题", "quiz"),
               ("导购", "quiz"), ("倒数日历", "calendar"), ("刮刮卡", "scratch"), ("转盘", "wheel"), ("盲盒", "mystery_box")]
LANGS = [("阿拉伯语", "ar"), ("英语", "en"), ("英文", "en"), ("日语", "ja"), ("葡萄牙语", "pt"), ("西班牙语", "es"), ("法语", "fr"),
         ("德语", "de"), ("中文", "zh"), ("意大利语", "it"), ("韩语", "ko"), ("泰语", "th"), ("荷兰语", "nl"), ("波兰语", "pl"),
         ("瑞典语", "sv"), ("印尼语", "id"), ("印地语", "hi")]
CITY_TZ = {"纽约": "America/New_York", "圣保罗": "America/Sao_Paulo", "悉尼": "Australia/Sydney", "都柏林": "Europe/Dublin",
           "伦敦": "Europe/London", "东京": "Asia/Tokyo", "新加坡": "Asia/Singapore", "利雅得": "Asia/Riyadh", "迪拜": "Asia/Dubai",
           "墨西哥城": "America/Mexico_City", "巴黎": "Europe/Paris", "柏林": "Europe/Berlin", "多伦多": "America/Toronto",
           "马德里": "Europe/Madrid", "罗马": "Europe/Rome", "首尔": "Asia/Seoul", "曼谷": "Asia/Bangkok", "雅加达": "Asia/Jakarta",
           "洛杉矶": "America/Los_Angeles", "温哥华": "America/Vancouver", "阿姆斯特丹": "Europe/Amsterdam"}
EVENT_KEYS = ["黑色星期五", "黑五", "网一", "双11", "双12", "新年倒计时", "年末大促", "周年庆", "会员日", "返校季", "年中清仓"]
LABELS = {"头奖": 0, "一等奖": 0, "二等奖": 1, "三等奖": 2, "四等奖": 3, "五等奖": 4}


def num(s):
    s = (s or "").strip()
    return int(s) if s.isdigit() else CN.get(s)


def _squash(text):
    return re.sub(r"\s+", "", text or "")


def _currency(word):
    for w, code in CURRENCIES:
        if w in (word or ""):
            return code
    return None


def find_sites(text):
    t = _squash(text)
    for w in [c for c, _ in CURRENCIES] + [l for l, _ in LANGS] + [c + "时间" for c in CITY_TZ]:
        t = t.replace(w, "#" * len(w))
    found, taken = [], [False] * len(t)
    for w, code in SITE_WORDS:
        for m in re.finditer(re.escape(w), t):
            if not any(taken[m.start():m.end()]):
                for i in range(m.start(), m.end()):
                    taken[i] = True
                found.append((m.start(), code, w))
    out = []
    for _, code, w in sorted(found):
        if code not in [x["region"] for x in out]:
            out.append({"region": code, "said": w})
    return out


def find_dates(t):
    """Returns [(date, time_or_None)] in order of appearance; year defaults to 2026."""
    out = []
    for m in re.finditer(r"(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日?(零点)?", t):
        y = m.group(1) or "2026"
        out.append(("%s-%02d-%02d" % (y, int(m.group(2)), int(m.group(3))), "00:00:00" if m.group(4) else None, m.end()))
    if len(out) == 1:
        m = re.compile(r"(?:到|至|~|-|—)(\d{1,2})日").search(t, out[0][2])
        if m:
            out.append((out[0][0][:8] + "%02d" % int(m.group(1)), None, m.end()))
    return [(d, tm) for d, tm, _ in out]


def find_langs(t):
    hits = sorted((t.find(w), code) for w, code in LANGS if w in t)
    return list(dict.fromkeys(code for _, code in hits)) or None


def find_tz(t):
    for city, tz in sorted(CITY_TZ.items(), key=lambda x: -len(x[0])):
        if city + "时间" in t:
            return tz
    return None


def find_event(t):
    for k in EVENT_KEYS:
        if k in t:
            return k
    return None


# ----------------------------------------------------------------------------- create
def extract(text):
    t = _squash(text)
    slots = {"sites": find_sites(text), "gameplay": None, "event": find_event(t), "locales": find_langs(t), "default_locale": None,
             "timezone": find_tz(t), "start": None, "end": None, "per_user_draws": None, "draws_scope": None,
             "per_user_wins": None, "wins_unlimited": False, "tier_count": None, "tier_order": "unspecified", "tiers": [],
             "gameplay_rules": {}, "style": None, "budget": None}
    for kw, g in GAMEPLAY_KW:
        if kw in t:
            slots["gameplay"] = g
            break
    dates = find_dates(t)
    if dates:
        slots["start"] = {"date": dates[0][0], "time": dates[0][1]}
        if len(dates) > 1:
            slots["end"] = {"date": dates[1][0], "time": dates[1][1]}
        elif "当天" in t:
            slots["end"] = {"date": dates[0][0], "time": None}
    for c in re.split(r"[，,。；;！!？?\n]", t):
        if "不限中奖" in c:
            slots["wins_unlimited"] = True
            continue
        m = re.search(r"最多中(?:奖)?" + N + "次", c) or re.search(r"中奖(?:上限|次数)?(?:为|最多)" + N + "次", c)
        if m:
            slots["per_user_wins"] = num(m.group(1))
            continue
        if any(k in c for k in ("额外", "团长", "分享", "助力", "签到")):
            continue
        if any(k in c for k in ("每人", "每个用户", "每位用户", "每位")):
            m = re.search(N + r"(?:次|个)", c)
            if m:
                slots["per_user_draws"] = num(m.group(1))
                slots["draws_scope"] = "daily" if ("每天" in c or "每日" in c) else ("whole" if "整场" in c else None)
    rules = slots["gameplay_rules"]
    for key, pat in (("group_size", N + r"人(?:拼团|成团|团)"), ("leader_bonus_draws", r"团长多" + N + r"?次"),
                     ("share_bonus_draws", r"分享[^，,。]*?(?:额外|多)(?:再)?(?:抽|玩|开)?" + N + "次"),
                     ("checkin_days_required", r"连续签到" + N + "天"), ("invite_required", r"邀请(?:满)?" + N + r"(?:个|位)?(?:好友|人)"),
                     ("quiz_questions", r"(?:答完|回答|答)" + N + "道")):
        m = re.search(pat, t)
        if m:
            rules[key] = num(m.group(1)) if m.group(1) else 1
    m = re.search(r"分" + N + "档", t) or re.search(N + "档奖品", t)
    if m:
        slots["tier_count"] = num(m.group(1))
    elif "只有一档" in t:
        slots["tier_count"] = 1
    slots["tiers"] = _tiers(t)
    if slots["tiers"] and slots["tier_count"] is None and re.search(r"(头奖|一等奖)", t) and len(slots["tiers"]) > 1:
        slots["tier_count"] = len(slots["tiers"])
    if "从高到低" in t or re.search(r"(头奖|一等奖|二等奖)", t) or slots["tier_count"]:
        slots["tier_order"] = "explicit"
    m = re.search(r"(?:主色调|色调|风格)([^，。,]+)", t)
    if m:
        slots["style"] = m.group(1)
    m = re.search(r"预算(\d+)", t)
    if m:
        slots["budget"] = int(m.group(1))
    return slots


def _tiers(t):
    cur_alt = "|".join(re.escape(w) for w, _ in CURRENCIES)
    pats = [("product", re.compile(r"(\d+(?:\.\d+)?)元购")),
            ("coupon", re.compile(r"(\d+(?:\.\d+)?)(" + cur_alt + r")?(?:优惠)?券")),
            ("points", re.compile(r"(\d+)积分|积分(\d+)点")),
            ("free_shipping", re.compile(r"免邮券|免邮|包邮券|免运费")),
            ("gift", re.compile(r"实物小礼品|实物礼品|小礼品"))]
    hits = []
    for kind, p in pats:
        for m in p.finditer(t):
            if not any(m.start() < h[2] and h[1] < m.end() for h in hits):
                hits.append((kind, m.start(), m.end(), m))
    hits.sort(key=lambda h: h[1])
    tiers = []
    for i, (kind, s, e, m) in enumerate(hits):
        nxt = hits[i + 1][1] if i + 1 < len(hits) else len(t)
        seg = t[e:nxt]
        cut = re.search(r"每人|活动|。", seg)
        if cut:
            seg = seg[:cut.start()]
        tier = {"label": None, "reward_type": kind, "value": None, "currency": None, "min_spend": None,
                "stock_total": None, "probability": None}
        if kind == "coupon":
            tier["value"] = float(m.group(1)) if "." in m.group(1) else int(m.group(1))
            tier["currency"] = _currency(m.group(2) or "")
        elif kind == "points":
            tier["value"] = int(m.group(1) or m.group(2))
        elif kind == "product":
            pm = re.search(r"到手价(\d+(?:\.\d+)?)(" + cur_alt + ")?", seg)
            tier["value"] = (float(pm.group(1)) if "." in pm.group(1) else int(pm.group(1))) if pm else int(float(m.group(1)))
            tier["currency"] = _currency(pm.group(2) or "") if pm else None
        else:
            tier["value"] = 1
        sm = re.search(r"(\d+)(?:张|份|个|名)", seg)
        if sm:
            tier["stock_total"] = int(sm.group(1))
        pm = re.search(r"(\d+(?:\.\d+)?)%", seg)
        if pm:
            tier["probability"] = float(pm.group(1)) / 100
        lm = re.search("(" + "|".join(LABELS) + ")", t[max(tiers and hits[i - 1][2] or 0, s - 8):s])
        if lm:
            tier["label"] = lm.group(1)
        tiers.append(tier)
    if not tiers:
        for m in re.finditer("(" + "|".join(LABELS) + r")[^、，,；;]*?(\d+(?:\.\d+)?)%", t):
            tiers.append({"label": m.group(1), "reward_type": None, "value": None, "currency": None, "min_spend": None,
                          "stock_total": None, "probability": float(m.group(2)) / 100})
    return tiers


LIBRARY = {
    "persona": ("quiz", "黑五购物人格测试", "6 道情景题测出购物人格，拿到角色卡再开盲盒", "会夸又会自嘲的角色卡是天然的社交货币，分享不绑奖励", "完整页面"),
    "redflags": ("quiz", "3 Red Flags 购物雷区测试", "6 道题翻出你的 3 个购物 red flag，轻松自嘲，有被说中的感觉，测完开盲盒", "跟社交平台上流行的 red flag 滤镜同款，结果像被说中，适合发给朋友问准不准", "完整页面"),
    "wheel": ("wheel", "幸运转盘", "点一下就转，结果立刻揭晓，零门槛", "上手最快；分享理由较弱，适合补充", "通用开奖页"),
    "scratch": ("scratch", "刮刮卡", "刮开涂层看结果，有一点期待感", "适合短周期大促", "通用开奖页"),
    "checkin": ("checkin", "连续签到", "每天来签到，攒够天数开奖", "带来连续回访", "通用开奖页"),
    "group_buy": ("group_buy", "拼团开奖", "凑齐人数一起开奖", "拉新效率高，注意防刷", "通用开奖页"),
    "assist": ("assist", "好友助力", "邀请好友助力解锁抽奖", "拉新强，但需避免诱导分享", "通用开奖页"),
    "mystery_box": ("mystery_box", "惊喜盲盒", "打开前不知道是什么，开盒即揭晓", "开盒瞬间适合录屏分享", "通用开奖页"),
    "calendar": ("calendar", "倒数日历", "每天解锁一格", "持续回访", "通用开奖页"),
}


# Quiz directions map to a content bank in app/content/ (gameplay_rules.quiz_bank). "ai" = written for this activity.
QUIZ_BANKS = {"persona": "bf_persona_v1", "redflags": "bf_redflags_v1"}
REDFLAG_RE = re.compile(r"red\s*flags?|雷区|红旗", re.I)
# Gameplays with their own page (the rest use the generic draw page).
FULL_PAGE = {"quiz", "wheel", "checkin", "calendar", "mystery_box"}
# "Similar mechanic" alternative offered as direction C.
SIMILAR = {"scratch": "mystery_box", "mystery_box": "scratch", "wheel": "scratch", "checkin": "calendar",
           "calendar": "checkin", "group_buy": "assist", "assist": "group_buy"}


def make_direction(slot, key, requested=None, fit=None, text="", event=None):
    """Build one direction card. Titles and gameplay never come from free text; the AI quiz's title comes from the occasion."""
    if key == "custom":
        from .quizgen import theme_for
        th = theme_for(text, event)
        return {"key": slot, "lib": "custom", "gameplay": "quiz", "title": th["title"], "hook": th["hook"],
                "share_reason": "题目、人格和关系卡都按这场活动现写，结果卡是天然的社交货币，分享不绑奖励",
                "fit": fit or ("需求点名的玩法" if requested == "quiz" and slot == "A" else "AI 按本场主题定制"),
                "implemented": True, "page": "完整页面 · AI 定制题库", "bank": "ai"}
    gp, title, hook, share, page = LIBRARY[key]
    page = "完整页面" if gp in FULL_PAGE else "通用开奖页"
    return {"key": slot, "lib": key, "gameplay": gp, "title": title, "hook": hook, "share_reason": share,
            "fit": fit or ("需求点名的玩法" if (requested and gp == requested and slot == "A") else page),
            "implemented": True, "page": page, "bank": QUIZ_BANKS.get(key)}


def pick_directions(text, picks=None, fits=None):
    """Three different kinds of choice instead of a fixed padding order:
    A = what the request named, B = a quiz written by AI for this occasion, C = a similar-mechanic alternative.
    `picks` (from the AI) may replace C when valid."""
    sl = extract(text)
    g, ev = sl.get("gameplay"), sl.get("event")
    if REDFLAG_RE.search(text or ""):
        chosen = ["redflags", "custom", "wheel"]
    elif g == "quiz":
        chosen = ["custom", "redflags", "wheel"]
    elif g:
        chosen = [g, "custom", SIMILAR.get(g, "wheel")]
    else:
        chosen = ["custom", "wheel", "calendar"]
    for k in picks or []:
        if k in LIBRARY and k not in chosen and k not in ("persona",):
            chosen[2] = k
            break
    fits = fits or {}
    return [make_direction(slot, k, g, fits.get(k), text, ev) for slot, k in zip("ABC", chosen)]


def directions(text):
    return pick_directions(text)


# ----------------------------------------------------------------------------- modify / reuse
def route(text):
    return "reuse" if any(k in text for k in ("复制", "复用", "照搬", "搬到", "同步到", "拷贝")) else "modify"


def modify_ops(base, text):
    t = _squash(text)
    ops, said = [], []
    tiers = base.get("tiers") or []
    idx = None
    m = re.search(r"(头奖|一等奖|二等奖|三等奖|四等奖|第([1-9一二三四五])档)", t)
    if m:
        idx = LABELS.get(m.group(1), (num(m.group(2)) or 1) - 1)
    elif len(tiers) == 1:
        idx = 0
    if "库存" in t or "份" in t or "张" in t:
        m1 = re.search(r"(?:追加|增加|加|补)" + N + r"(?:份|张|个)", t)
        m2 = re.search(r"(?:减少|减)" + N + r"(?:份|张|个)", t)
        m3 = re.search(r"库存(?:改为|改成|调到|调整为|设为)" + N, t)
        if (m1 or m2 or m3) and idx is None:
            return {"ops": [], "summary_zh": "", "questions": ["要改哪一档的库存？（例如：头奖库存追加 30 份）"]}
        if m1:
            ops.append({"op": "increase", "path": "tiers[%d].stock_total" % idx, "by": num(m1.group(1))})
            said.append("第 %d 档库存 +%d" % (idx + 1, num(m1.group(1))))
        elif m2:
            ops.append({"op": "decrease", "path": "tiers[%d].stock_total" % idx, "by": num(m2.group(1))})
            said.append("第 %d 档库存 -%d" % (idx + 1, num(m2.group(1))))
        elif m3:
            ops.append({"op": "set", "path": "tiers[%d].stock_total" % idx, "value": num(m3.group(1))})
            said.append("第 %d 档库存改为 %d" % (idx + 1, num(m3.group(1))))
    m = re.search(r"概率(?:改为|改成|调到|调整为)(\d+(?:\.\d+)?)%", t)
    if m and idx is not None:
        ops.append({"op": "set", "path": "tiers[%d].probability" % idx, "value": float(m.group(1)) / 100})
        said.append("第 %d 档概率改为 %s%%" % (idx + 1, m.group(1)))
    if "不限中奖" in t:
        ops.append({"op": "set", "path": "limits.per_user_wins", "value": None})
        said.append("取消中奖上限")
    elif "中奖" in t:
        m = re.search(r"(?:改为|改成|调到|调整为)" + N + "次", t)
        if m:
            ops.append({"op": "set", "path": "limits.per_user_wins", "value": num(m.group(1))})
            said.append("中奖上限改为 %d 次" % num(m.group(1)))
    elif re.search(r"(参与|机会|次数|抽奖|可以抽|可以玩)", t):
        m = re.search(r"(?:改为|改成|调到|调整为|增加到|提高到)" + N + "次", t)
        if m:
            ops.append({"op": "set", "path": "limits.per_user_draws", "value": num(m.group(1))})
            said.append("每人参与次数改为 %d 次" % num(m.group(1)))
    m = re.search(r"(?:延长到|延期到|结束时间改为|结束改为|截止到)(\d{1,2})月(\d{1,2})日", t)
    if m:
        tw = base["time_window"]
        end = local_iso("%s-%02d-%02d" % (tw["end"][:4], int(m.group(1)), int(m.group(2))), tw["end"][11:19], tw["timezone"])
        ops.append({"op": "set", "path": "time_window.end", "value": end})
        said.append("结束时间改为 %s" % end[:10])
    m = re.search(r"标题(?:改为|改成)[“「\"']?(.+?)[”」\"']?$", t)
    if m:
        ops.append({"op": "set", "path": "copy.%s.title" % base.get("default_locale"), "value": m.group(1)})
        said.append("标题改为“%s”" % m.group(1))
    if not ops:
        return {"ops": [], "summary_zh": "", "questions": ["没听懂要改哪里。可以这样说：头奖库存追加 30 份 / 每人参与次数改为 3 次 / 活动延长到 12 月 10 日"]}
    return {"ops": ops, "summary_zh": "；".join(said), "questions": []}


def reuse_params(base, text):
    t = _squash(text)
    sites = [s for s in find_sites(text) if s["region"] != base.get("region")]
    m = re.search(r"币种(?:换成|改为|改成|用)([^，。,]+)", t)
    dates = find_dates(t)
    return {"target_sites": sites, "currency": _currency(m.group(1)) if m else None, "locales": find_langs(t),
            "timezone": find_tz(t), "start": {"date": dates[0][0], "time": dates[0][1]} if dates else None,
            "end": {"date": dates[1][0], "time": dates[1][1]} if len(dates) > 1 else None,
            "event": find_event(t), "keep_time": ("时间" in t and "不变" in t) or None, "keep_limits": "不变" in t or None,
            "other_changes_zh": None}


# ----------------------------------------------------------------------------- copy templates
GP_EN = {"wheel": ("Lucky Wheel", "Spin now"), "scratch": ("Scratch Card", "Scratch now"), "checkin": ("Check-in Rewards", "Check in"),
         "group_buy": ("Group Buy Draw", "Start a group"), "quiz": ("Style Quiz", "Start the quiz"), "mystery_box": ("Mystery Box", "Open a box"),
         "calendar": ("Countdown Calendar", "Open today's door"), "assist": ("Friend Boost", "Invite friends")}
GP_ZH = {"wheel": ("幸运转盘", "立即转一转"), "scratch": ("刮刮卡", "立即刮奖"), "checkin": ("签到有礼", "今日签到"), "group_buy": ("拼团开奖", "发起拼团"),
         "quiz": ("穿搭测试", "开始测试"), "mystery_box": ("惊喜盲盒", "开一个盲盒"), "calendar": ("倒数日历", "打开今天的格子"), "assist": ("好友助力", "邀请好友助力")}
GP_ES = {"wheel": ("Ruleta de la suerte", "Girar ahora"), "scratch": ("Raspa y gana", "Raspar ahora"), "checkin": ("Premios por registro", "Registrarme"),
         "group_buy": ("Sorteo en grupo", "Crear un grupo"), "quiz": ("Test de estilo", "Empezar el test"), "mystery_box": ("Caja sorpresa", "Abrir una caja"),
         "calendar": ("Calendario de cuenta regresiva", "Abrir la casilla de hoy"), "assist": ("Ayuda de amigos", "Invitar amigos")}
EVENT_ES = {"New Year Countdown": "Cuenta regresiva de Año Nuevo", "Year-End Sale": "Rebajas de fin de año", "Anniversary Sale": "Aniversario",
            "Member Day": "Día de miembros", "Back to School": "Regreso a clases", "Mid-Year Clearance": "Liquidación de mitad de año"}
PALETTES = {"warm": ("#B3261E", "#F6B93B", "#FFF3E0", "#1B1B1B"), "calm": ("#1F3A34", "#C9A227", "#F5F0E6", "#1B1B1B"),
            "default": ("#111111", "#F2C94C", "#FFF6DA", "#161616")}


def copy_for(cfg):
    meta = cfg.get("meta") or {}
    g = cfg.get("gameplay")
    lim = cfg["limits"]
    n, daily, wins = lim["per_user_draws"], lim["reset_period"] == "daily", lim["per_user_wins"]
    top = cfg["tiers"][0]["reward"] if cfg.get("tiers") else {}
    ev_en, ev_zh = meta.get("event_en") or "", meta.get("event") or ""
    has_coupon = any(t["reward"]["type"] == "coupon" for t in cfg["tiers"])
    redflags = g == "quiz" and (cfg.get("gameplay_rules") or {}).get("quiz_bank") == QUIZ_BANKS["redflags"]
    en = {"title": ("%s %s" % (ev_en, GP_EN.get(g, ("Prize Draw", ""))[0])).strip(),
          "subtitle": "%d chance%s per person%s. Top prize: %s." % (n, "" if n == 1 else "s", " per day" if daily else "", ck.reward_label_en(top)),
          "cta": GP_EN.get(g, ("", "Play now"))[1],
          "rules": "%d chance%s per person%s. %s. Odds are shown on the rules page." % (
              n, "" if n == 1 else "s", " per day" if daily else " for the whole event",
              "No limit on prizes per person" if wins is None else "Up to %d prize%s per person" % (wins, "" if wins == 1 else "s")),
          "how_to_use": "Coupons land in Account > Coupons and apply at checkout when your order meets the minimum spend." if has_coupon
          else "Your reward is added to your account right away.",
          "share_text": ("Got my 3 shopping red flags: {persona} 🚩 Too accurate. What are yours?" if redflags else
                         "I'm a {persona}. What kind of shopper are you?" if g == "quiz" else "Come play the %s with me." % ev_en)}
    if redflags:
        en["title"] = ("%s 3 Red Flags" % ev_en).strip()
        en["cta"] = "Find my red flags"
    zh = {"title": "%s%s" % (ev_zh, GP_ZH.get(g, ("抽奖", ""))[0]),
          "subtitle": "每人%s %d 次机会，头奖：%s" % ("每天" if daily else "", n, ck.reward_label_zh(top)),
          "cta": GP_ZH.get(g, ("", "立即参与"))[1],
          "rules": "每人%s %d 次机会，%s。各档概率在规则页公示。" % (
              "每天" if daily else "整场", n, "不限中奖次数" if wins is None else "整场最多中奖 %d 次" % wins),
          "how_to_use": "优惠券已放入「我的 > 优惠券」，订单满足门槛时结账自动抵扣。" if has_coupon else "奖励已直接发放到你的账户。",
          "share_text": ("测出我的 3 个购物 red flag：{persona} 🚩 有被说中。你的呢？" if redflags else
                         "我是{persona}，你是哪种购物人格？" if g == "quiz" else "我在玩「%s%s」，一起来试试！" % (ev_zh, GP_ZH.get(g, ("活动", ""))[0]))}
    if redflags:
        zh["title"] = "%s 3 Red Flags 测试" % ev_zh
        zh["cta"] = "测出我的 red flags"
    ev_es = EVENT_ES.get(ev_en, ev_en)
    gp_es = GP_ES.get(g, ("Sorteo", ""))[0]
    es = {"title": "%s · %s" % (ev_es, gp_es) if ev_es else gp_es,
          "subtitle": "%d oportunidad%s por persona%s. Premio mayor: %s." % (n, "" if n == 1 else "es", " al día" if daily else "", ck.reward_label_es(top)),
          "cta": GP_ES.get(g, ("", "Jugar ahora"))[1],
          "rules": "%d oportunidad%s por persona%s. %s. Las probabilidades están en la página de reglas." % (
              n, "" if n == 1 else "es", " al día" if daily else " durante todo el evento",
              "Sin límite de premios por persona" if wins is None else "Hasta %d premio%s por persona" % (wins, "" if wins == 1 else "s")),
          "how_to_use": "Los cupones llegan a Cuenta > Cupones y se aplican al pagar cuando tu pedido alcanza el mínimo." if has_coupon
          else "Tu premio se añade a tu cuenta al instante.",
          "share_text": "¡Juega conmigo en %s!" % ("%s · %s" % (ev_es, gp_es) if ev_es else gp_es)}
    copy_, no_prize, names = {}, {}, {}
    for loc in cfg["locales"]:
        base = loc.split("-")[0]
        copy_[loc] = dict(zh if base == "zh" else es if base == "es" else en)
        no_prize[loc] = ("这次没有中奖，谢谢参与！你的下一次机会还在。" if base == "zh" else
                         "Esta vez no hubo suerte. ¡Gracias por jugar!" if base == "es" else "Not this time. Thanks for playing!")
    label = {"zh": ck.reward_label_zh, "es": ck.reward_label_es}
    for t in cfg["tiers"]:
        names[t["prize_id"]] = {loc: label.get(loc.split("-")[0], ck.reward_label_en)(t["reward"]) for loc in cfg["locales"]}
    style = meta.get("style_hint") or ""
    pal = PALETTES["warm"] if any(k in style for k in ("热烈", "热情", "活力", "喜庆")) else (
        PALETTES["calm"] if any(k in style for k in ("稳重", "高级", "沉稳")) else PALETTES["default"])
    theme = {"style": style or "bold-playful", "primary": pal[0], "secondary": pal[1], "background": pal[2], "text": pal[3],
             "motifs": [], "font_hint": ""}
    return {"copy": copy_, "no_prize": no_prize, "tier_names": names, "theme": theme}
