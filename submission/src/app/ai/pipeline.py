"""One-sentence configuration pipeline.

Who does what (PRD 3.3):
  extract slots ............ AI   (only what the sentence says; everything else null)
  block / clarify .......... code (multi-site, probabilities over 100%, contradictions)
  defaults + localisation .. code (site table, event calendar; every fill is written to `assumptions`)
  copy, tier names, theme .. AI   (re-asked with the exact errors when the copy check fails)
  validation ............... code
  modify ................... AI proposes a change list, code merges and re-validates
  approval / publish ....... code + human, AI not involved
"""
import copy
import json
import math
import os
import re
from datetime import datetime, timedelta, timezone

from ..core import configkit as ck
from ..core.sites import ALLOWED_CURRENCIES, ALLOWED_LOCALES, CURRENCY_ZH, LOCALE_ZH, RTL_LANGS, SITES, USD_RATE, local_iso, norm_region, parse_ts, site, valid_tz
from . import offline
from .llm import LLM, AIUnavailable

SITE_LIST = "；".join("%s %s" % (v[0], k) for k, v in SITES.items()) + "；中东站 / 中东与北非站 MENA；英国 UK=GB；沙特 KSA=SA"

EXTRACT_SYSTEM = """你是大促活动配置系统里的“槽位抽取器”，把运营的一句话需求抽取成固定结构的 JSON。
铁律：只抽取需求里明确说出来的信息；没说的一律写 null，不要猜，不要补默认值。

输出结构：
{
  "sites": [{"region": "站点代码", "said": "原文"}],
  "gameplay": "wheel|scratch|checkin|group_buy|quiz|mystery_box|calendar|assist 或自定义字符串 或 null",
  "event": "活动节点原文，如 黑五 / 双12 / 年末大促；没说为 null",
  "locales": ["语言代码"] 或 null,
  "default_locale": "语言代码" 或 null,
  "timezone": "IANA 时区名" 或 null,
  "start": {"date": "YYYY-MM-DD", "time": "HH:MM:SS 或 null"} 或 null,
  "end": {"date": "YYYY-MM-DD", "time": "HH:MM:SS 或 null"} 或 null,
  "per_user_draws": 整数 或 null,
  "draws_scope": "whole" | "daily" | null,
  "per_user_wins": 整数 或 null,
  "wins_unlimited": true 或 false,
  "tier_count": 整数 或 null,
  "tier_order": "explicit" | "top_only" | "unspecified",
  "tiers": [{"label": "原文称呼", "reward_type": "coupon|product|points|free_shipping|gift 或 null", "value": 数字或null,
             "currency": "ISO 4217 或 null", "min_spend": 数字或null, "stock_total": 整数或null, "probability": 0到1的小数或null}],
  "gameplay_rules": {"只写需求明说的规则": 数值},
  "style": "视觉风格原文 或 null",
  "budget": 数字 或 null
}

规则：
- 站点（需求点名几个就列几个，不要合并）：""" + SITE_LIST + """
- gameplay：转盘/幸运转盘=wheel；刮刮卡=scratch；签到=checkin；拼团=group_buy；测试/导购测试/人格测试/答题=quiz；盲盒=mystery_box；倒数日历=calendar；好友助力=assist。组合玩法写用户为了拿结果主要做的动作：签到+抽奖=checkin，拼团+开奖=group_buy，测试+抽奖=quiz，助力+抽奖=assist。
- 语言：阿拉伯语 ar，英语 en，日语 ja，葡萄牙语 pt，西班牙语 es，法语 fr，德语 de，中文 zh。没说语言写 null。
- 时区：只有需求写明城市或时区时才填，例如 纽约时间 America/New_York，圣保罗时间 America/Sao_Paulo，悉尼时间 Australia/Sydney，都柏林时间 Europe/Dublin，伦敦时间 Europe/London。
- 日期：没写年份一律按 2026 年。“零点”开始写 time "00:00:00"；只说了日期没说时刻，time 写 null。
- 次数：“每人整场 3 次机会”→ per_user_draws 3, draws_scope "whole"；“每人整场只能抽 1 次”→ 1, "whole"；“每人每天刮 2 次 / 每人每天可以开 1 个”→ 2 或 1, "daily"；“每人 3 次机会 / 每人最多参与 1 次”→ 对应数字, null。
- 中奖：“最多中 1 次 / 整场最多中 1 次”→ per_user_wins 1；“不限中奖次数”→ wins_unlimited true 且 per_user_wins null。
- 额外次数不计入 per_user_draws：“分享结果额外再抽 1 次”→ gameplay_rules.share_bonus_draws 1；“团长多一次抽奖机会”→ gameplay_rules.leader_bonus_draws 1。
- gameplay_rules 标准键：group_size（成团人数，“三人拼团”→3）、leader_bonus_draws、share_bonus_draws、checkin_days_required（“连续签到 7 天”→7）、invite_required（“邀请满 3 个好友助力”→3）。其他明说的规则用自定义英文键，如答题数 quiz_questions。
- 奖品 reward_type：固定金额券=coupon（value=面值）；“1 元购 / 到手价 X”=product（value=到手价）；积分=points（value=积分数）；免邮=free_shipping（value=1）；实物=gift（value=1）。“50 美元券”→coupon 50 USD；“100 墨西哥比索券”→coupon 100 MXN；“积分 200 点”→points 200。
- 概率：“60%”→0.6。库存：“100 张/份/个”→stock_total。
- tier_order：需求写了“从高到低”、头奖/二等奖、或“分 N 档：A、B、C”按档列出 → "explicit"；只点名头奖 → "top_only"；只是罗列几种奖品没有档次 → "unspecified"。需求没提奖品时 tiers 为 []。
- tier_count：需求写明“分 N 档 / N 档奖品 / 只有一档”时填 N，否则 null。"""

DIRECTIONS_SYSTEM = """你是大促互动玩法策划。根据运营的一句话需求，从下面固定的方向库里挑 3 个最合适的方向，按推荐顺序排列。
只能用库里的 id，不能自创新玩法、不能改名、不能合并。方向库：
- custom：按本场活动主题由 AI 现写的测试导购（quiz：题目、人格、关系卡都按主题生成）
- persona：黑五购物人格测试（quiz：6 道情景题→人格角色卡→开盒抽奖）
- redflags：3 Red Flags 购物雷区测试（quiz：社交平台上流行的 red flag 滤镜同款，6 道题→3 个轻松好笑、有被说中感的购物 red flag→开盒抽奖）
- wheel：幸运转盘
- scratch：刮刮卡
- checkin：连续签到
- group_buy：拼团开奖
- assist：好友助力
- mystery_box：惊喜盲盒
- calendar：倒数日历
规则：如果需求已经点名了玩法，第一个必须是该玩法对应的 id（人格测试/测试导购对应 persona，red flags/雷区测试对应 redflags）。3 个 id 不能重复。
fit 用一句中文说明这个方向为什么适合这场活动，不要出现真实品牌，不涉及宗教、民族、政治。
只输出 JSON：{"directions": [{"id": "persona", "fit": "……"}, {"id": "wheel", "fit": "……"}, {"id": "checkin", "fit": "……"}]}"""

COPY_SYSTEM = """You write consumer-facing copy for a promo mini-game on a fictional cross-border fashion platform. Output one JSON object only.
Hard rules:
1. Never promise a prize the user has not won. No "guaranteed", "everyone wins", "sure win", "必中", "人人有奖".
2. Every number, amount, date or prize you mention must come from FACTS exactly (same value, same currency). Never invent discounts, prices or counts.
3. Each tier name must contain its numeric value for coupon / product / points tiers (e.g. "USD 50 coupon", "500 points").
4. No real brands. No religious, ethnic or political holidays or symbols. No stereotypes by gender, age, ethnicity or religion.
5. Write natively in each locale, not word-for-word translation. Short, warm, a little playful; sound like a person, not a banner.
6. "rules": 1-2 sentences stating chances per user (and whether they reset daily), the win cap, and that the odds are public on the rules page. Never mention prize quantities, totals or how many are left.
7. "no_prize": an empathetic line for an empty result that points to a next step (e.g. try again later, keep your result card). Never blame the user.
8. "how_to_use": how a winner uses the prize (e.g. it lands in Account > Coupons and applies at checkout), consistent with min_spend if present.
Output shape:
{"copy": {"<locale>": {"title": "", "subtitle": "", "cta": "", "rules": "", "how_to_use": "", "share_text": ""}},
 "no_prize": {"<locale>": ""},
 "tier_names": {"<prize_id>": {"<locale>": ""}},
 "theme": {"style": "", "primary": "#RRGGBB", "secondary": "#RRGGBB", "background": "#RRGGBB", "text": "#RRGGBB", "motifs": [""], "font_hint": ""}}"""

MODIFY_SYSTEM = """你是活动配置系统的“改动清单生成器”。根据运营的一句话修改需求，对当前配置输出最小改动清单。只改需求点名的字段，其他一律不动，也不要顺手“优化”。
输出 JSON：{"ops": [...], "summary_zh": "一句话说明改了什么", "questions": []}
op 写法：
- {"op": "set", "path": "limits.per_user_draws", "value": 2}
- {"op": "increase", "path": "tiers[0].stock_total", "by": 30}，或 "decrease"
- {"op": "append_tier", "tier": {...}}，{"op": "remove_tier", "index": 2}
路径：键名用 . 连接，数组下标 [n] 从 0 开始；tiers[0] 是头奖（最高一档）。“追加 N 份”用 increase；“改为 X / 调成 X”用 set。
需求指代不清或缺数值时，ops 留空，在 questions 里用中文追问。"""

REUSE_SYSTEM = """你是活动配置系统的“复用参数抽取器”。运营要把一场已有活动复制到另一个站点或节点。只抽取需求明说的信息，没说的写 null。
输出 JSON：
{"target_sites": [{"region": "站点代码", "said": "原文"}], "currency": "ISO 4217 或 null", "locales": ["语言代码"] 或 null,
 "timezone": "IANA 时区名 或 null", "start": {"date": "YYYY-MM-DD", "time": null} 或 null, "end": {"date": "YYYY-MM-DD", "time": null} 或 null,
 "event": "新的活动节点原文 或 null", "keep_time": true/false/null, "keep_limits": true/false/null, "other_changes_zh": "需求里提到的其他改动，没有写 null"}
 
站点代码：""" + SITE_LIST + """。语言：阿拉伯语 ar，英语 en，法语 fr，西班牙语 es，葡萄牙语 pt。没写年份按 2026 年。
时区只有写明城市或时区才填（都柏林时间 Europe/Dublin 等）。“时间保持不变”→ keep_time true；“次数保持不变 / 其余配置不变”→ keep_limits true。
event 只填需求里明确提出的新活动节点（节日或大促名，如 黑五、双12、年末大促、情人节）。用来指代被复制的原活动的说法（活动编号、“XX 站的转盘”、“这个活动”、“上次那个”等）不是节点；需求没提新节点时 event 填 null，系统会沿用原活动的节点。"""

EVENTS = {
    "黑五": ("blackfriday", "Black Friday", "11-27", "11-30"), "黑色星期五": ("blackfriday", "Black Friday", "11-27", "11-30"),
    "网一": ("cybermonday", "Cyber Monday", "11-30", "11-30"), "双11": ("1111", "11.11", "11-11", "11-11"),
    "双12": ("1212", "12.12", "12-10", "12-12"), "新年倒计时": ("newyear", "New Year Countdown", "12-26", "12-31"),
    "年末大促": ("yearend", "Year-End Sale", "12-01", "12-15"), "周年庆": ("anniversary", "Anniversary Sale", None, None),
    "会员日": ("memberday", "Member Day", None, None), "返校季": ("backtoschool", "Back to School", None, None),
    "年中清仓": ("midyear", "Mid-Year Clearance", None, None),
}
GAMEPLAY_EN = {"wheel": "lucky wheel", "scratch": "scratch card", "checkin": "daily check-in", "group_buy": "group buy",
               "quiz": "style quiz", "mystery_box": "mystery box", "calendar": "countdown calendar", "assist": "friend boost"}
RULE_DEFAULTS = {"group_buy": ("group_size", 3, "拼团未说成团人数，按最常见的 3 人团"),
                 "checkin": ("checkin_days_required", 7, "签到未说需要连续几天，按 7 天"),
                 "assist": ("invite_required", 3, "助力未说需要几位好友，按 3 位")}
DEFAULT_PROBS = {1: [0.2], 2: [0.05, 0.25], 3: [0.02, 0.08, 0.25], 4: [0.01, 0.05, 0.15, 0.3],
                 5: [0.005, 0.02, 0.06, 0.15, 0.25]}
DRAWS_ESTIMATE = 10000
TARGET_WIN_RATE = 0.30
COUPON_SCALE = {"JPY": (2000, 500), "KRW": (20000, 5000), "IDR": (200000, 50000), "INR": (500, 100), "MXN": (200, 50),
                "BRL": (50, 15), "THB": (300, 100), "SEK": (200, 50), "PLN": (80, 20)}


def _event(slots_event):
    if not slots_event:
        return None
    key = re.sub(r"\s+", "", str(slots_event))
    for k, v in EVENTS.items():
        if k in key:
            return {"name": k, "slug": v[0], "en": v[1], "start": v[2], "end": v[3]}
    return {"name": key, "slug": re.sub(r"[^a-z0-9]+", "", key.lower()) or "promo", "en": key, "start": None, "end": None}

def _reuse_event(value):
    _REF_RE = re.compile(r"[A-Za-z]+\d+|这个|这场|那个|那场|上次|之前|原活动|该活动|的|"
                     r"转盘|刮刮|签到|拼团|测试|盲盒|日历|助力|wheel|scratch|quiz|box", re.I)
    _EVENT_TAIL_RE = re.compile(r"(节|日|季|促|庆|周|购|清仓|倒计时|sale|day|week|festival|season)$", re.I)
    ev = _event(value)
    if not ev or ev["name"] in EVENTS:
        return ev
    name = ev["name"]
    if _REF_RE.search(name) or not _EVENT_TAIL_RE.search(name):
        return None
    return ev

def _fmt_num(v):
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _nice(n):
    if n <= 10:
        return max(1, int(round(n)))
    mag = 10 ** (len(str(int(n))) - 2)
    return int(round(n / mag) * mag)


def _face(n):
    """Nearest coupon-like face value: 1, 2, 3, 5 × 10ⁿ."""
    mag = 10 ** max(0, len(str(int(max(n, 1)))) - 1)
    return min((k * m for m in (mag // 10 or 1, mag, mag * 10) for k in (1, 2, 3, 5)), key=lambda x: abs(x - n))


def _rate_note(src, dst):
    return "1 %s ≈ %s %s" % (src, _fmt_num(round(USD_RATE[dst] / USD_RATE[src], 4)), dst)


def _convert(amount, src, dst):
    if not isinstance(amount, (int, float)) or not src or src == dst:
        return amount
    if src not in USD_RATE or dst not in USD_RATE:
        return None
    return _nice(amount / USD_RATE[src] * USD_RATE[dst])


def _prize_id(i, r):
    t = (r or {}).get("type") or "prize"
    v = (r or {}).get("value")
    tag = {"coupon": "COUPON", "product": "PRODUCT", "points": "POINTS", "free_shipping": "FREESHIP", "gift": "GIFT"}.get(t, "PRIZE")
    if t in ("coupon", "product", "points") and v is not None:
        return "T%d_%s_%s" % (i + 1, tag, _fmt_num(v).replace(".", "_"))
    return "T%d_%s" % (i + 1, tag)


def _locale_norm(code):
    if not isinstance(code, str) or not code.strip():
        return None
    c = code.strip().replace("_", "-")
    parts = c.split("-")
    return "-".join([parts[0].lower()] + [p.upper() if len(p) == 2 else p for p in parts[1:]])


def _fix_offsets(base, new):
    """A changed start/end keeps the wall-clock time the change asked for, with the offset the zone really
    has on that date (e.g. Sydney is +10:00 in June but +11:00 in December)."""
    tw, old = new.get("time_window") or {}, base.get("time_window") or {}
    tz = tw.get("timezone")
    if not valid_tz(tz):
        return
    for k in ("start", "end"):
        v = tw.get(k)
        if not isinstance(v, str) or (v == old.get(k) and tz == old.get("timezone")):
            continue
        m = re.match(r"^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)", v)
        if m:
            tw[k] = local_iso(m.group(1), m.group(2), tz)


def refresh_assumption_values(cfg):
    """Keep every assumption's `value` equal to the config's current value (needed after edits)."""
    tw = cfg.get("time_window") or {}
    tiers = cfg.get("tiers") or []
    for a in cfg.get("assumptions") or []:
        p = a.get("path")
        if p == "tiers[*].probability":
            a["value"] = " / ".join(_fmt_num(t.get("probability")) for t in tiers)
        elif p == "tiers[*].stock_total":
            a["value"] = " / ".join(_fmt_num(t.get("stock_total")) for t in tiers)
        elif p == "tiers[*].reward.min_spend":
            a["value"] = " / ".join(_fmt_num((t.get("reward") or {}).get("min_spend")) if (t.get("reward") or {}).get("min_spend") is not None else "—" for t in tiers)
        elif p == "time_window":
            a["value"] = "%s ~ %s（%s）" % (tw.get("start"), tw.get("end"), tw.get("timezone"))
        elif p == "time_window.timezone":
            a["value"] = str(tw.get("timezone"))
        elif p == "locales":
            a["value"] = ", ".join(cfg.get("locales") or [])
        elif p in ("default_locale", "region", "gameplay"):
            a["value"] = str(cfg.get(p))
        elif p.startswith("limits."):
            v = ck.get_path(cfg, p)
            a["value"] = "null（不限）" if v is None else _fmt_num(v)
        elif p.startswith("gameplay_rules."):
            a["value"] = _fmt_num(ck.get_path(cfg, p))
        else:
            m = re.match(r"^tiers\[(\d+)\]\.(probability|stock_total)$", p)
            if m and int(m.group(1)) < len(tiers):
                a["value"] = _fmt_num(tiers[int(m.group(1))].get(m.group(2)))
            m = re.match(r"^tiers\[(\d+)\]\.reward$", p)
            if m and int(m.group(1)) < len(tiers):
                a["value"] = ck.reward_label_zh(tiers[int(m.group(1))].get("reward"))
            m = re.match(r"^tiers\[(\d+)\]$", p)
            if m and int(m.group(1)) < len(tiers):
                t = tiers[int(m.group(1))]
                a["value"] = "%s，库存 %s，概率 %s" % (ck.reward_label_zh(t.get("reward")), _fmt_num(t.get("stock_total")), _fmt_num(t.get("probability")))
    return cfg


class Pipeline(object):
    def __init__(self, llm=None, max_copy_retries=2):
        self.llm = llm or LLM()
        self.max_copy_retries = max_copy_retries
        self.bank_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "data", "banks")

    @property
    def use_ai(self):
        """O4_AI_MODE=rules forces the rule-based mode; otherwise AI is used whenever a working key exists."""
        return os.environ.get("O4_AI_MODE", "auto") != "rules" and self.llm.available

    @property
    def mode(self):
        return "ai" if self.use_ai else "rules"

    def _try(self, ai_fn, rules_fn):
        if self.use_ai:
            try:
                return ai_fn()
            except AIUnavailable:
                pass
        return rules_fn()

    # ------------------------------------------------------------------ AI steps (rule-based fallback)
    def extract(self, text, calls):
        return self._try(lambda: self.llm.json_call(EXTRACT_SYSTEM, "需求：" + text, "extract_slots", calls),
                         lambda: offline.extract(text))

    def directions(self, text, calls):
        """The model only picks ids from offline.LIBRARY; cards are always built from the library."""
        def ai():
            out = self.llm.json_call(DIRECTIONS_SYSTEM, "需求：" + text, "directions", calls).get("directions") or []
            picks, fits = [], {}
            for d in out:
                if not isinstance(d, dict):
                    continue
                k = str(d.get("id") or "").strip().lower()
                if k in offline.LIBRARY and k not in picks:
                    picks.append(k)
                    if isinstance(d.get("fit"), str) and d["fit"].strip():
                        fits[k] = d["fit"].strip()[:60]
            return offline.pick_directions(text, picks, fits)
        return self._try(ai, lambda: offline.directions(text))

    def route(self, text, calls):
        """Is this sentence an edit of the activity, or a copy to another site / event?"""
        def ai():
            out = self.llm.json_call(
                "判断运营这句话是“修改原活动”还是“把活动复制到另一个站点或节点（复用）”。只输出 JSON：{\"kind\": \"modify\" 或 \"reuse\"}",
                text, "route_intent", calls)
            return "reuse" if out.get("kind") == "reuse" else "modify"
        return self._try(ai, lambda: offline.route(text))

    # ------------------------------------------------------------------ checks before defaults
    def precheck(self, slots):
        issues, questions = [], []
        regions = []
        for s in slots.get("sites") or []:
            r = norm_region((s or {}).get("region"))
            if r and r not in regions:
                regions.append(r)
        if len(regions) > 1:
            names = "、".join((site(r) or {}).get("name_zh", r) for r in regions)
            curs = "、".join("%s %s" % ((site(r) or {}).get("name_zh", r), (site(r) or {}).get("currency", "?")) for r in regions)
            issues.append({"path": "region", "type": "ambiguous",
                           "message": "需求同时点名了 %s。一个活动只能对应一个站点，需要拆成 %d 场活动分别配置" % (names, len(regions))})
            questions.append("要拆成 %s 共 %d 场活动分别配置吗？两边币种不同（%s），奖品面值是否分别按当地币种设置？" % (names, len(regions), curs))
        elif not regions:
            issues.append({"path": "region", "type": "ambiguous", "message": "需求没有说明活动上在哪个站点"})
            questions.append("这场活动上在哪个站点？")
        tiers = slots.get("tiers") or []
        probs = [t.get("probability") for t in tiers if isinstance(t.get("probability"), (int, float))]
        if any(p < 0 or p > 1 for p in probs):
            issues.append({"path": "tiers[*].probability", "type": "invalid", "message": "概率必须在 0%–100% 之间"})
        total = sum(probs)
        if total > 1 + 1e-9:
            detail = " + ".join("%s %s" % (t.get("label") or "第%d档" % (i + 1), ck.pct(t["probability"]))
                                for i, t in enumerate(tiers) if isinstance(t.get("probability"), (int, float)))
            issues.append({"path": "tiers[*].probability", "type": "invalid",
                           "message": "各档中奖概率合计 %s（%s），超过 100%%，配置无法成立" % (ck.pct(total), detail)})
            questions.append("各档中奖概率合计不能超过 100%。请重新给出头奖、二等奖、三等奖的概率（例如 1% / 5% / 20%，其余为未中奖）。")
        pud, puw = slots.get("per_user_draws"), slots.get("per_user_wins")
        if isinstance(pud, int) and isinstance(puw, int) and puw > pud:
            issues.append({"path": "limits.per_user_wins", "type": "invalid",
                           "message": "每人最多中 %d 次，但只有 %d 次参与机会" % (puw, pud)})
        st, en = slots.get("start") or {}, slots.get("end") or {}
        if st.get("date") and en.get("date") and st["date"] > en["date"]:
            issues.append({"path": "time_window", "type": "invalid", "message": "开始日期晚于结束日期"})
        if issues:
            if tiers and all(not t.get("reward_type") for t in tiers):
                issues.append({"path": "tiers[*].reward", "type": "ambiguous", "message": "需求没有说明各档奖品是什么"})
                questions.append("各档奖品分别是什么（券面值、免邮或积分）？各准备多少份？")
            elif not tiers:
                issues.append({"path": "tiers", "type": "ambiguous", "message": "需求没有给出奖品档位、内容、库存和概率（“一模一样”没有可参照的配置）"})
                questions.append("奖品分几档？每档的内容、库存和中奖概率分别是多少？如果要沿用某场已有活动，请告诉我是哪一场。")
            if not st.get("date") and not en.get("date"):
                ev = _event(slots.get("event"))
                hint = "（例如黑五当天 11-27，还是黑五周 11-27 至 11-30）" if ev and ev["slug"] == "blackfriday" else ""
                questions.append("活动从哪天开始、到哪天结束%s？" % hint)
        status = None
        if any(i["type"] == "invalid" for i in issues):
            status = "blocked"
        elif issues:
            status = "clarification_required"
        return status, issues, questions, regions

    def currency_choice(self, text, slots, regions):
        """Which of the six site-supported currencies to pre-select in 我听懂的, or None (operator must pick).

        A currency the prompt mentions is kept if it is supported; an unsupported or conflicting one is not
        guessed at. With no currency mentioned, the site's own currency is pre-selected if it is supported."""
        mentioned = []
        for t in slots.get("tiers") or []:
            c = str((t or {}).get("currency") or "").strip().upper()
            if c and c not in mentioned:
                mentioned.append(c)
        squashed = re.sub(r"\s+", "", text or "")
        for w, code in offline.CURRENCIES:  # 长词在前；匹配到的词抹掉，免得“菲律宾比索”又被“比索”算成 MXN
            if w in squashed:
                squashed = squashed.replace(w, "#")
                if code not in mentioned:
                    mentioned.append(code)
        for code in re.findall(r"(?<![A-Za-z])([A-Z]{3})(?![A-Za-z])", text or ""):
            if code in USD_RATE and code not in mentioned:
                mentioned.append(code)
        sup = "支持的 %d 种币种" % len(ALLOWED_CURRENCIES)

        def out(value, source, note):
            return {"value": value, "source": source, "mentioned": mentioned, "options": list(ALLOWED_CURRENCIES),
                    "labels": {c: CURRENCY_ZH.get(c, c) for c in ALLOWED_CURRENCIES}, "note": note}

        def zh(c):
            return "%s（%s）" % (CURRENCY_ZH.get(c, c), c)
        if len(mentioned) > 1:
            return out(None, "multiple", "需求里出现了多个币种（%s），一场活动只能用一个币种，请手动选择" % "、".join(zh(c) for c in mentioned))
        if mentioned:
            c = mentioned[0]
            if c in ALLOWED_CURRENCIES:
                return out(c, "said", "按需求原文：%s" % zh(c))
            return out(None, "unsupported", "需求里的 %s 不在网站%s里，请手动选择" % (zh(c), sup))
        s = site(regions[0]) if len(regions) == 1 else None
        if s and s["currency"] in ALLOWED_CURRENCIES:
            return out(s["currency"], "site", "需求没说币种，按%s币种 %s 预选，请确认" % (s["name_zh"], zh(s["currency"])))
        if s:
            return out(None, "unsupported", "需求没说币种，%s的币种 %s 不在网站%s里，请手动选择" % (s["name_zh"], zh(s["currency"]), sup))
        return out(None, "none", "需求没说币种，请手动选择")

    def locale_choice(self, slots, regions):
        """Which supported page language to pre-select in 我听懂的, or None (operator must pick).

        Applies to every gameplay except quiz (the quiz banks carry their own en/zh text).
        A language the prompt names is kept only if every named language is supported; with no language named,
        the site's main language is pre-selected if it is supported."""
        mentioned = []
        for l in slots.get("locales") or []:
            c = _locale_norm(l)
            if c and c.split("-")[0] not in mentioned:
                mentioned.append(c.split("-")[0])
        sup = "支持的语言（%s）" % "、".join(LOCALE_ZH.get(l, l) for l in ALLOWED_LOCALES)

        def out(value, source, note):
            return {"value": value, "source": source, "mentioned": mentioned, "options": list(ALLOWED_LOCALES),
                    "labels": {l: LOCALE_ZH.get(l, l) for l in ALLOWED_LOCALES}, "note": note}

        def zh(l):
            return "%s（%s）" % (LOCALE_ZH.get(l, l), l)
        if mentioned:
            bad = [l for l in mentioned if l not in ALLOWED_LOCALES]
            if bad:
                return out(None, "unsupported", "需求里的 %s 暂不在页面%s里，请手动选择" % ("、".join(zh(l) for l in bad), sup))
            return out(mentioned[0], "said", "按需求原文：%s" % zh(mentioned[0]))
        s = site(regions[0]) if len(regions) == 1 else None
        main = s["main_locale"].split("-")[0] if s else None
        if main in ALLOWED_LOCALES:
            return out(main, "site", "需求没说语言，按%s主语言 %s 预选，请确认" % (s["name_zh"], zh(main)))
        if s:
            return out(None, "unsupported", "需求没说语言，%s的主语言 %s 暂不在页面%s里，请手动选择" % (s["name_zh"], zh(main), sup))
        return out(None, "none", "需求没说语言，请手动选择")

    # ------------------------------------------------------------------ defaults
    def build_config(self, text, slots, region, currency=None, locale=None):
        s = site(region)
        if currency:
            s = dict(s, currency=currency)
        A = []  # assumptions

        def assume(path, value, reason):
            A.append({"path": path, "value": value, "reason": reason})

        gameplay = slots.get("gameplay") or "quiz"
        if not slots.get("gameplay"):
            assume("gameplay", gameplay, "需求没说玩法，默认用已实现完整链路的“购物人格测试 + 开盒”")
        ev = _event(slots.get("event"))
        # locales
        locs = [l for l in (_locale_norm(x) for x in (slots.get("locales") or [])) if l]
        if locale:
            # 运营在“我听懂的”里选定的页面语言（非测试导购玩法必填），覆盖需求原文和站点默认
            said = list(dict.fromkeys(l.split("-")[0] for l in locs))
            locs, dl = [locale], locale
            if said != [locale]:
                why = ("需求要求 %s，页面暂不支持" % "、".join(said)) if said else ("需求没说语言，%s主语言 %s" % (s["name_zh"], s["main_locale"]))
                assume("locales", locale, "%s；按运营在控制台选定的 %s 设置" % (why, locale))
                assume("default_locale", locale, "按运营在控制台选定的语言")
        elif locs:
            locs = list(dict.fromkeys(locs))
            dl = _locale_norm(slots.get("default_locale"))
            if not dl or dl not in locs:
                dl = s["main_locale"] if s["main_locale"] in locs else locs[0]
                if len(locs) > 1:
                    assume("default_locale", dl, "需求要求 %s 多语言，未指定默认语言，按站点主语言 %s 补全" % ("、".join(locs), dl))
        else:
            locs = [s["main_locale"]]
            dl = s["main_locale"]
            assume("locales", ", ".join(locs), "需求没说语言，按%s主语言补全" % s["name_zh"])
            assume("default_locale", dl, "按%s主语言补全" % s["name_zh"])
        # timezone + window
        tz = slots.get("timezone")
        tz_given = bool(tz and valid_tz(tz))
        if not tz_given:
            tz = s["default_timezone"]
        st, en = slots.get("start") or {}, slots.get("end") or {}
        filled = []
        if not tz_given:
            filled.append("时区按%s默认时区 %s%s" % (s["name_zh"], tz, "（该站点横跨多个时区，以站点主时区为准）" if s["multi_timezone"] else ""))
        if st.get("date"):
            sd = st["date"]
        else:
            sd = "2026-%s" % ev["start"] if ev and ev.get("start") else (datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%d")
            filled.append("开始日期按%s档期取 %s" % (ev["name"] if ev else "近期", sd))
        if en.get("date"):
            ed = en["date"]
        else:
            if ev and ev.get("end") and not st.get("date"):
                ed = "2026-%s" % ev["end"]
            else:
                ed = (datetime.strptime(sd, "%Y-%m-%d") + timedelta(days=6)).strftime("%Y-%m-%d")
            filled.append("结束日期取 %s" % ed)
        stime = st.get("time") or "00:00:00"
        etime = en.get("time") or "23:59:59"
        if not st.get("time"):
            filled.append("开始时刻按当地 00:00:00")
        if not en.get("time"):
            filled.append("结束时刻按当地 23:59:59")
        time_window = {"start": local_iso(sd, stime, tz), "end": local_iso(ed, etime, tz), "timezone": tz}
        if filled:
            assume("time_window", "%s ~ %s（%s）" % (time_window["start"], time_window["end"], tz),
                   "需求" + ("给了日期，但" if st.get("date") else "") + "未说明：" + "；".join(filled))
        # limits
        pud = slots.get("per_user_draws")
        if not isinstance(pud, int) or pud < 1:
            pud = 3
            assume("limits.per_user_draws", "3", "需求没说每人几次机会，按 3 次（足够体验又不至于刷屏）")
        scope = slots.get("draws_scope")
        reset = "daily" if scope == "daily" else "none"
        if scope not in ("daily", "whole"):
            assume("limits.reset_period", "none", "需求说“每人 %d 次”但没说“每天”，按整场活动累计" % pud)
        if slots.get("wins_unlimited"):
            puw = None
        elif isinstance(slots.get("per_user_wins"), int):
            puw = slots["per_user_wins"]
        else:
            puw = 1
            assume("limits.per_user_wins", "1", "需求没说中奖上限；为控制成本、让更多人中奖，每人整场最多中 1 次")
        limits = {"per_user_draws": pud, "per_user_wins": puw, "reset_period": reset}
        # gameplay rules
        rules = {}
        for k, v in (slots.get("gameplay_rules") or {}).items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                rules[k] = int(v) if float(v).is_integer() else v
        if gameplay in RULE_DEFAULTS:
            k, v, why = RULE_DEFAULTS[gameplay]
            if k not in rules:
                rules[k] = v
                assume("gameplay_rules." + k, str(v), why)
        if gameplay == "quiz":
            bank = slots.get("quiz_bank") or (offline.QUIZ_BANKS["redflags"] if offline.REDFLAG_RE.search(text or "") else None)
            ok = bank in offline.QUIZ_BANKS.values() or (isinstance(bank, str) and bank.startswith("gen_"))
            rules.setdefault("quiz_bank", bank if ok else "bf_persona_v1")
        # tiers
        tiers = self._build_tiers(slots, s, pud, assume)
        style = slots.get("style")
        slug = (ev["slug"] if ev else "promo")
        cfg = {
            "schema_version": "o4-team-1",
            "activity_id": "%s_%s_%s_2026" % (s["region"].lower(), slug,
                                              "redflags" if rules.get("quiz_bank") == offline.QUIZ_BANKS["redflags"] else gameplay),
            "source_prompt": text,
            "gameplay": gameplay,
            "region": s["region"],
            "locales": locs,
            "default_locale": dl,
            "time_window": time_window,
            "limits": limits,
            "tiers": tiers,
            "gameplay_rules": rules,
            "assumptions": A,
            "compliance": {"show_probabilities": True, "share_rewards": bool(rules.get("share_bonus_draws"))},
            "meta": {"event": ev["name"] if ev else None, "event_en": ev["en"] if ev else None, "style_hint": style},
        }
        if currency:
            cfg["meta"]["currency"] = currency
        return cfg

    def _build_tiers(self, slots, s, pud, assume):
        raw = [t for t in (slots.get("tiers") or []) if isinstance(t, dict)]
        count = slots.get("tier_count") if isinstance(slots.get("tier_count"), int) else None
        cur = s["currency"]
        rate = USD_RATE.get(cur, 1.0)  # 表里没有的币种按约 20 / 5 美元换算，取 1/2/3/5×10ⁿ 这样的整面值
        hi, lo = COUPON_SCALE.get(cur) or ((20, 5) if 0.5 <= rate <= 2 else (_face(20 * rate), _face(5 * rate)))
        tiers = []
        for t in raw:
            rt = t.get("reward_type")
            r = {"type": rt, "value": t.get("value")}
            tiers.append({"_r": r, "_label": t.get("label"), "stock_total": t.get("stock_total"),
                          "probability": t.get("probability"), "_min": t.get("min_spend"), "_given_reward": bool(rt)})
        n_named = len(tiers)
        target = count or n_named or 3
        defaults = [{"type": "coupon", "value": hi}, {"type": "coupon", "value": lo}, {"type": "free_shipping", "value": 1},
                    {"type": "points", "value": 100}, {"type": "points", "value": 50}]
        while len(tiers) < target:
            tiers.append({"_r": dict(defaults[min(len(tiers), len(defaults) - 1)]), "_label": None, "stock_total": None,
                          "probability": None, "_min": None, "_given_reward": False})
        missing_reward = [i for i, t in enumerate(tiers) if not t["_given_reward"]]
        for t in tiers:
            r = t["_r"]
            if r.get("type") in ("free_shipping", "gift"):
                r["value"] = 1
            if not isinstance(r.get("value"), (int, float)):
                r["value"] = 1 if r.get("type") in ("free_shipping", "gift") else (100 if r.get("type") == "points" else lo)
            if r.get("type") in ("coupon", "product"):
                r["currency"] = cur
            else:
                r.pop("currency", None)
        if missing_reward:
            if len(missing_reward) == len(tiers):
                assume("tiers[*].reward", " / ".join(ck.reward_label_zh(t["_r"]) for t in tiers),
                       "需求没有点名奖品，按“大额券少量、小额券和免邮多一些”的不亏本基础版补全")
            else:
                for i in missing_reward:
                    assume("tiers[%d]" % i, ck.reward_label_zh(tiers[i]["_r"]), "需求写了 %d 档但没说第 %d 档是什么，按递减原则补全" % (len(tiers), i + 1))
        # probabilities
        probs = [t["probability"] if isinstance(t["probability"], (int, float)) else None for t in tiers]
        stocks = [t["stock_total"] if isinstance(t["stock_total"], int) else None for t in tiers]
        if all(p is None for p in probs):
            if all(x is not None for x in stocks) and sum(stocks) > 0:
                S = float(sum(stocks))
                probs = [max(0.0005, round(TARGET_WIN_RATE * x / S, 4)) for x in stocks]
                why = "需求没给概率：总中奖率按 %d%% 设定，按各档库存占比分配，这样各档会在相近的时间发完、不会头奖先空" % int(TARGET_WIN_RATE * 100)
            else:
                probs = list(DEFAULT_PROBS.get(len(tiers), [round(0.3 / len(tiers), 4)] * len(tiers)))
                why = "需求没给概率：按“头奖稀有、低档常见”的递减梯度补全，整体中奖率 %s" % ck.pct(sum(probs))
            assume("tiers[*].probability", " / ".join(_fmt_num(p) for p in probs), why)
        elif any(p is None for p in probs):
            rest = max(0.0, 1 - sum(p for p in probs if p is not None))
            missing = [i for i, p in enumerate(probs) if p is None]
            each = round(min(0.3, rest) / len(missing), 4)
            for i in missing:
                probs[i] = each
                assume("tiers[%d].probability" % i, _fmt_num(each), "需求没给这一档的概率，在剩余概率内按均分补全")
        if all(x is None for x in stocks):
            stocks = [max(1, _nice(p * DRAWS_ESTIMATE)) for p in probs]
            assume("tiers[*].stock_total", " / ".join(str(x) for x in stocks),
                   "需求没给库存：按预估 %d 次参与 × 各档概率估算，库存与概率匹配" % DRAWS_ESTIMATE)
        else:
            for i, x in enumerate(stocks):
                if x is None:
                    stocks[i] = max(1, _nice(probs[i] * DRAWS_ESTIMATE))
                    assume("tiers[%d].stock_total" % i, str(stocks[i]), "需求没给这一档库存，按预估参与次数 × 概率估算")
        min_filled = False
        out = []
        for i, t in enumerate(tiers):
            r = t["_r"]
            if r["type"] == "coupon":
                if isinstance(t["_min"], (int, float)):
                    r["min_spend"] = t["_min"]
                else:
                    r["min_spend"] = int(r["value"]) * 2 - (1 if r["value"] >= 5 else 0)
                    min_filled = True
            out.append({"prize_id": _prize_id(i, r), "probability": probs[i], "stock_total": stocks[i], "reward": r})
        if min_filled:
            assume("tiers[*].reward.min_spend", " / ".join(_fmt_num(t["reward"].get("min_spend")) if t["reward"].get("min_spend") is not None else "—" for t in out),
                   "需求没说券的使用门槛；按“面值约一半”的有门槛券设置，带动下单、控制成本（PRD 成本推荐）")
        if slots.get("tier_order") == "unspecified" and len(out) > 1:
            assume("tiers", "顺序：" + " > ".join(ck.reward_label_zh(t["reward"]) for t in out), "需求只罗列了奖品、没说档次，按同类面值从高到低排列")
        return out

    # ------------------------------------------------------------------ copy
    def _facts(self, cfg):
        s = site(cfg["region"])
        meta = cfg.get("meta") or {}
        tw = cfg["time_window"]
        return {
            "site": s["name_en"], "region": cfg["region"], "event": meta.get("event_en") or meta.get("event"),
            "gameplay": cfg["gameplay"], "gameplay_meaning": GAMEPLAY_EN.get(cfg["gameplay"], cfg["gameplay"]),
            "locales": cfg["locales"], "default_locale": cfg["default_locale"],
            "dates_local": "%s to %s (%s)" % (tw["start"][:10], tw["end"][:10], tw["timezone"]),
            "chances_per_user": cfg["limits"]["per_user_draws"],
            "chances_reset": "daily" if cfg["limits"]["reset_period"] == "daily" else "whole event",
            "win_cap": cfg["limits"]["per_user_wins"] if cfg["limits"]["per_user_wins"] is not None else "unlimited",
            "gameplay_rules": {k: v for k, v in (cfg.get("gameplay_rules") or {}).items() if k != "quiz_bank"},
            "quiz_theme": ("3 Red Flags: modeled on the popular social-media red flag filter, reveals 3 light, relatable shopping habits that feel too accurate. Playful, never insulting; "
                           "share_text must contain the literal placeholder {persona}")
            if (cfg.get("gameplay_rules") or {}).get("quiz_bank") == offline.QUIZ_BANKS["redflags"]
            else ("Quiz written for this activity: %s. The page title is set to the quiz title; keep subtitle and share_text on the same theme; "
                  "share_text must contain the literal placeholder {persona}" % ((cfg.get("meta") or {}).get("quiz_theme") or ""))
            if (cfg.get("meta") or {}).get("quiz_theme") else None,
            "tiers": [{"prize_id": t["prize_id"], "reward": t["reward"], "label_en": ck.reward_label_en(t["reward"]),
                       "stock": t["stock_total"], "odds": ck.pct(t["probability"])} for t in cfg["tiers"]],
            "style_hint": meta.get("style_hint"),
        }

    def template_copy(self, cfg):
        self._merge_copy(cfg, offline.copy_for(cfg))
        for e in ck.check_copy(cfg):
            self._drop_text(cfg, e["path"])
        extra = [l for l in cfg["locales"] if l.split("-")[0] not in ("en", "zh", "es")]
        return ["文案使用系统模板（规则模式，未调用 AI）" + ("；%s 暂用英文模板，上线前需翻译" % "、".join(extra) if extra else "")]

    def make_bank(self, text, slots, calls):
        from . import quizgen
        bid = quizgen.bank_id_for(text)
        bank = self._try(lambda: quizgen.generate(self.llm.json_call, text, slots.get("event"), calls),
                         lambda: quizgen.fallback(text, slots.get("event"), bid))
        quizgen.save(bank, self.bank_dir)
        return bank

    def write_copy(self, cfg, calls):
        if not self.use_ai:
            return self.template_copy(cfg)
        try:
            return self._write_copy_ai(cfg, calls)
        except AIUnavailable:
            return self.template_copy(cfg)

    def _write_copy_ai(self, cfg, calls):
        facts = self._facts(cfg)
        msg = "FACTS:\n" + json.dumps(facts, ensure_ascii=False, indent=1)
        notes = []
        out = None
        for attempt in range(self.max_copy_retries + 1):
            out = self.llm.json_call(COPY_SYSTEM, msg, "write_copy" if attempt == 0 else "write_copy_retry_%d" % attempt, calls)
            trial = copy.deepcopy(cfg)
            self._merge_copy(trial, out)
            errs = ck.check_copy(trial)
            if not errs:
                cfg.clear()
                cfg.update(trial)
                return notes
            notes.append("第 %d 次文案校验未通过：%s" % (attempt + 1, "；".join(e["message"] for e in errs[:5])))
            msg = ("FACTS:\n" + json.dumps(facts, ensure_ascii=False, indent=1) +
                   "\n\nYour previous answer failed validation. Fix exactly these problems and return the full JSON again:\n- " +
                   "\n- ".join("%s: %s" % (e["path"], e["message"]) for e in errs))
        self._merge_copy(cfg, out)
        for e in ck.check_copy(cfg):
            self._drop_text(cfg, e["path"])
        notes.append("重试后仍有问题的文案已改用系统模板文字")
        return notes

    def _merge_copy(self, cfg, out):
        locs = cfg["locales"]
        copy_ = {}
        for loc in locs:
            c = ((out or {}).get("copy") or {}).get(loc)
            if isinstance(c, dict):
                copy_[loc] = {k: v for k, v in c.items() if isinstance(v, str) and v.strip()}
        cfg["copy"] = copy_
        np_ = {loc: {"text": v} for loc, v in (((out or {}).get("no_prize") or {}).items()) if loc in locs and isinstance(v, str)}
        cfg["no_prize"] = {"i18n": np_}
        names = (out or {}).get("tier_names") or {}
        for t in cfg["tiers"]:
            n = names.get(t["prize_id"]) or {}
            t["i18n"] = {loc: {"name": v} for loc, v in n.items() if loc in locs and isinstance(v, str) and v.strip()}
        th = (out or {}).get("theme") or {}
        theme = {}
        for k in ("primary", "secondary", "background", "text"):
            v = th.get(k)
            if isinstance(v, str) and re.match(r"^#[0-9A-Fa-f]{6}$", v):
                theme[k] = v
        fallback = {"primary": "#111111", "secondary": "#F2C94C", "background": "#FFF8E7", "text": "#1B1B1B"}
        for k, v in fallback.items():
            theme.setdefault(k, v)
        theme["style"] = th.get("style") if isinstance(th.get("style"), str) else "bold-playful"
        theme["motifs"] = [m for m in (th.get("motifs") or []) if isinstance(m, str)][:4]
        theme["font_hint"] = th.get("font_hint") if isinstance(th.get("font_hint"), str) else ""
        theme["rtl"] = cfg["default_locale"].split("-")[0] in RTL_LANGS
        cfg["theme"] = theme

    def _sync_locales(self, base, new, calls):
        """After a change to `locales`, keep the text in step: drop text for removed languages and write
        copy for added ones. Languages that stay keep their existing text, and the theme is kept."""
        old_l, new_l = list(base.get("locales") or []), list(new.get("locales") or [])
        if not new_l or new_l == old_l:
            return []
        if new.get("default_locale") not in new_l:
            new["default_locale"] = new_l[0]
        kept = {"copy": {l: c for l, c in (new.get("copy") or {}).items() if l in new_l},
                "no_prize": {l: c for l, c in ((new.get("no_prize") or {}).get("i18n") or {}).items() if l in new_l},
                "tiers": [{l: c for l, c in (t.get("i18n") or {}).items() if l in new_l} for t in new.get("tiers") or []]}
        notes = []
        if any(l not in kept["copy"] for l in new_l):
            theme = copy.deepcopy(new.get("theme"))
            notes = self.write_copy(new, calls)
            if theme:
                theme["rtl"] = new["default_locale"].split("-")[0] in RTL_LANGS
                new["theme"] = theme
        new["copy"] = dict(new.get("copy") or {}, **kept["copy"])
        new.setdefault("no_prize", {})["i18n"] = dict((new.get("no_prize") or {}).get("i18n") or {}, **kept["no_prize"])
        for t, names in zip(new.get("tiers") or [], kept["tiers"]):
            t["i18n"] = dict(t.get("i18n") or {}, **names)
        new["copy"] = {l: c for l, c in new["copy"].items() if l in new_l}
        new["no_prize"]["i18n"] = {l: c for l, c in new["no_prize"]["i18n"].items() if l in new_l}
        for t in new.get("tiers") or []:
            t["i18n"] = {l: c for l, c in (t.get("i18n") or {}).items() if l in new_l}
        return notes

    def _drop_text(self, cfg, path):
        m = re.match(r"^copy\.([^.]+)\.(\w+)", path)
        if m:
            (cfg.get("copy") or {}).get(m.group(1), {}).pop(m.group(2), None)
            return
        m = re.match(r"^tiers\[(\d+)\]\.i18n\.([^.]+)\.name$", path)
        if m:
            t = cfg["tiers"][int(m.group(1))]
            t["i18n"][m.group(2)]["name"] = ck.reward_label_en(t["reward"])
            return
        m = re.match(r"^no_prize\.i18n\.([^.]+)\.text$", path)
        if m:
            cfg["no_prize"]["i18n"].pop(m.group(1), None)

    def _finish(self, cfg, calls):
        used_ai = bool(calls)
        cfg["ai"] = {"generated_by": "O4 one-sentence console" + ("" if used_ai else "（规则模式，未调用 AI）"),
                     "model": self.llm.model if used_ai else "rules",
                     "editable_fields": ["tiers", "limits", "copy", "theme", "time_window", "gameplay_rules"],
                     "notes": "非中英文文案由 AI 生成，上线前建议请母语同事看一眼" if used_ai else "槽位与文案由内置规则和模板生成"}
        refresh_assumption_values(cfg)
        return cfg

    # ------------------------------------------------------------------ public flows
    def create(self, text, budget=None, slots=None, currency=None, locale=None):
        calls = []
        if slots is None:
            slots = self.extract(text, calls)
        status, issues, questions, regions = self.precheck(slots)
        if status:
            return {"status": status, "config": None, "issues": issues, "questions": questions, "calls": calls,
                    "slots": slots, "mode": "ai" if calls else "rules",
                    "validation": {"passed": False, "errors": [i["message"] for i in issues]}}
        bank = None
        if slots.get("quiz_bank") == "ai":   # 玩法方向选了"AI 定制测试"：按本场主题现写题库
            bank = self.make_bank(text, slots, calls)
            slots = dict(slots, quiz_bank=bank["id"], gameplay="quiz")
        cfg = self.build_config(text, slots, regions[0], currency=currency, locale=locale)
        if bank:
            cfg.setdefault("meta", {})["quiz_bank_title"] = bank["title"]
            cfg["meta"]["quiz_theme"] = bank.get("theme")
            cfg["meta"]["quiz_bank_generated"] = bool(bank.get("generated"))
        notes = self.write_copy(cfg, calls)
        if bank:   # 页面标题统一用题库标题，保证题目和标题是同一个主题
            for loc, c in (cfg.get("copy") or {}).items():
                if loc in bank["title"] and isinstance(c, dict):
                    c["title"] = bank["title"][loc]
            if not bank.get("generated"):
                msg = "规则模式：题目沿用通用购物人格题库，只按本场主题改了标题；配置 AI key 后会按主题现写题目"
                notes = (notes or []) + [msg] if isinstance(notes, list) else ((notes + "；" if notes else "") + msg)
        self._finish(cfg, calls)
        v = ck.validate(cfg, budget=budget)
        return {"status": "generated", "config": cfg, "issues": [], "questions": [], "calls": calls, "slots": slots,
                "mode": "ai" if calls else "rules",
                "notes": notes, "validation": {"passed": v["ok"], "errors": [e["message"] for e in v["errors"]],
                                               "warnings": [w["message"] for w in v["warnings"]]}, "check": v}

    def modify(self, base, text, live_stats=None, live=False):
        calls = []
        view = {k: base.get(k) for k in ("activity_id", "gameplay", "region", "locales", "default_locale", "time_window",
                                          "limits", "gameplay_rules")}
        view["tiers"] = [{"index": i, "prize_id": t["prize_id"], "label": ck.reward_label_zh(t.get("reward")),
                          "probability": t["probability"], "stock_total": t["stock_total"], "reward": t.get("reward")}
                         for i, t in enumerate(base.get("tiers") or [])]
        view["copy_keys"] = {loc: sorted((c or {}).keys()) for loc, c in (base.get("copy") or {}).items()}
        if live_stats:
            view["live_issued"] = {t["prize_id"]: t["issued"] for t in live_stats.get("tiers", [])}
        out = self._try(lambda: self.llm.json_call(MODIFY_SYSTEM, "当前配置：\n%s\n\n修改需求：%s" % (
            json.dumps(view, ensure_ascii=False), text), "change_list", calls), lambda: offline.modify_ops(base, text))
        ops = out.get("ops") or []
        if out.get("questions") and not ops:
            return {"status": "clarification_required", "config": None, "calls": calls, "questions": out["questions"],
                    "issues": [{"path": "", "type": "ambiguous", "message": q} for q in out["questions"]],
                    "validation": {"passed": False, "errors": out["questions"]}}
        new, applied, op_errors = ck.apply_ops(base, ops)
        _fix_offsets(base, new)
        copy_notes = self._sync_locales(base, new, calls)
        refresh_assumption_values(new)
        changes = ck.diff(base, new)
        v = ck.validate(new, live_stats=live_stats)
        errors = [e["message"] for e in op_errors] + [e["message"] for e in v["errors"]]
        return {"status": "modified", "config": new, "changes": changes, "ops": applied, "summary": out.get("summary_zh"), "notes": copy_notes,
                "risk": ck.classify_risk(changes, live=live), "calls": calls, "issues": [], "questions": [],
                "validation": {"passed": not errors, "errors": errors, "warnings": [w["message"] for w in v["warnings"]]},
                "check": v}

    def reuse(self, base, text):
        calls = []
        out = self._try(lambda: self.llm.json_call(REUSE_SYSTEM, "原活动：%s（活动节点 %s，站点 %s，%s，%s ~ %s，时区 %s，语言 %s）\n\n复用需求：%s" % (
            base.get("activity_id"), (base.get("meta") or {}).get("event") or "未知",
            base.get("region"), base.get("gameplay"), base["time_window"]["start"],
            base["time_window"]["end"], base["time_window"]["timezone"], ",".join(base.get("locales") or []), text),
            "reuse_params", calls), lambda: offline.reuse_params(base, text))
        regions = [norm_region((x or {}).get("region")) for x in out.get("target_sites") or []]
        regions = [r for r in dict.fromkeys(regions) if r]
        if len(regions) != 1 or not site(regions[0]):
            q = "要复用到哪一个站点？（一次只能复用到一个站点）"
            return {"status": "clarification_required", "config": None, "calls": calls, "questions": [q],
                    "issues": [{"path": "region", "type": "ambiguous", "message": "目标站点不明确：%s" % (regions or "未识别")}],
                    "validation": {"passed": False, "errors": [q]}}
        target = site(regions[0])
        new = copy.deepcopy(base)
        new["source_prompt"] = text
        new["region"] = target["region"]
        (new.get("meta") or {}).pop("currency", None)  # 复用后奖品换成目标站点币种
        A = [a for a in new.get("assumptions") or [] if a.get("path") not in ("time_window", "time_window.timezone", "locales", "default_locale")]
        # 币种：活动只能用目标站点的币种；需求点名了别的币种就追问，否则按参考汇率换算面值和门槛
        dst = target["currency"]
        want = str(out.get("currency") or "").strip().upper()
        if want in USD_RATE and want != dst:
            q = "需求要求用 %s，但%s的币种是 %s，活动只能用站点币种。按 %s 设置奖品可以吗？" % (want, target["name_zh"], dst, dst)
            return {"status": "clarification_required", "config": None, "calls": calls, "questions": [q],
                    "issues": [{"path": "tiers[*].reward.currency", "type": "conflict", "message": q}],
                    "validation": {"passed": False, "errors": [q]}}
        for i, t in enumerate(new["tiers"]):
            r = t.get("reward") or {}
            src = r.get("currency")
            if r.get("type") not in ("coupon", "product") or not src or src == dst:
                continue
            nv, nm = _convert(r.get("value"), src, dst), _convert(r.get("min_spend"), src, dst)
            if nv is None:
                q = "没有 %s→%s 的参考汇率，第 %d 档奖品在%s应该是多少 %s？" % (src, dst, i + 1, target["name_zh"], dst)
                return {"status": "clarification_required", "config": None, "calls": calls, "questions": [q],
                        "issues": [{"path": "tiers[%d].reward" % i, "type": "ambiguous", "message": q}],
                        "validation": {"passed": False, "errors": [q]}}
            before = ck.reward_label_zh(r)
            r["value"], r["currency"] = nv, dst
            if r.get("min_spend") is not None:
                r["min_spend"] = nm
            t["prize_id"] = _prize_id(i, r)
            A = [a for a in A if a.get("path") != "tiers[%d].reward" % i]
            A.append({"path": "tiers[%d].reward" % i, "value": ck.reward_label_zh(r),
                      "reason": "复用到%s，币种由 %s 换成 %s：原「%s」按参考汇率（%s）换算%s并取整，请运营确认"
                                % (target["name_zh"], src, dst, before, _rate_note(src, dst),
                                   "面值和门槛" if r.get("min_spend") is not None else "面值")})
        locs = [l for l in (_locale_norm(x) for x in (out.get("locales") or [])) if l]
        if locs:
            new["locales"] = list(dict.fromkeys(locs))
            if new.get("default_locale") not in new["locales"]:
                new["default_locale"] = target["main_locale"] if target["main_locale"] in new["locales"] else new["locales"][0]
            if len(new["locales"]) > 1:
                A.append({"path": "default_locale", "value": new["default_locale"],
                          "reason": "需求要求 %s，未指定默认语言，按%s主语言补全" % ("、".join(new["locales"]), target["name_zh"])})
        else:
            prim = {l.split("-")[0] for l in target["locales"]}
            if all(l.split("-")[0] in prim for l in new.get("locales") or []):
                pass
            else:
                new["locales"] = [target["main_locale"]]
                new["default_locale"] = target["main_locale"]
                A.append({"path": "locales", "value": target["main_locale"], "reason": "原活动语言不适用于%s，按站点主语言替换" % target["name_zh"]})
        tz_given = bool(out.get("timezone") and valid_tz(out.get("timezone")))
        tz = out["timezone"] if tz_given else (base["time_window"]["timezone"]
                                                if base["time_window"]["timezone"] == target["default_timezone"] else target["default_timezone"])
        old_tw = base["time_window"]
        st, en = out.get("start") or {}, out.get("end") or {}
        filled = []
        if not tz_given:
            filled.append("时区按%s默认时区 %s" % (target["name_zh"], tz))
        if st.get("date") or en.get("date"):
            sd = st.get("date") or old_tw["start"][:10]
            ed = en.get("date") or old_tw["end"][:10]
            stime = st.get("time") or old_tw["start"][11:19]
            etime = en.get("time") or old_tw["end"][11:19]
            if not st.get("time"):
                filled.append("开始时刻沿用原活动的当地 %s" % stime)
            if not en.get("time"):
                filled.append("结束时刻沿用原活动的当地 %s" % etime)
        else:
            sd, ed = old_tw["start"][:10], old_tw["end"][:10]
            stime, etime = old_tw["start"][11:19], old_tw["end"][11:19]
            filled.append("日期与时刻沿用原活动的当地时间")
        new["time_window"] = {"start": local_iso(sd, stime, tz), "end": local_iso(ed, etime, tz), "timezone": tz}
        if not tz_given or not (st.get("time") and en.get("time")):
            A.append({"path": "time_window", "value": "", "reason": "复用时：" + "；".join(filled)})
        ev = _reuse_event(out.get("event"))
        meta = new.setdefault("meta", {})
        if ev:
            meta["event"], meta["event_en"] = ev["name"], ev["en"]
        slug = ev["slug"] if ev else (base.get("activity_id", "").split("_")[1] if "_" in base.get("activity_id", "") else "promo")
        new["activity_id"] = "%s_%s_%s_2026" % (target["region"].lower(), slug,
                                                "redflags" if (new.get("gameplay_rules") or {}).get("quiz_bank") == offline.QUIZ_BANKS["redflags"]
                                                else new["gameplay"])
        if new["activity_id"] == base.get("activity_id"):
            new["activity_id"] += "_copy"
        new["assumptions"] = A
        meta["reused_from"] = base.get("activity_id")
        notes = self.write_copy(new, calls)
        self._finish(new, calls)
        changes = ck.diff(base, new)
        v = ck.validate(new)
        return {"status": "reused", "config": new, "changes": changes, "calls": calls, "issues": [], "questions": [],
                "notes": notes, "risk": ck.classify_risk(ck.scored_changes(changes)),
                "validation": {"passed": v["ok"], "errors": [e["message"] for e in v["errors"]],
                               "warnings": [w["message"] for w in v["warnings"]]}, "check": v}
