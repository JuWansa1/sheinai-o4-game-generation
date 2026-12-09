"""AI-adapted quiz banks: one sentence in, a themed personality quiz out.

The quiz engine (app/web/play.js) is fixed: 3 two-pole dimensions -> 8 personas, 6 two-option questions,
attribute bars, 8 duo relations. Only the *content* changes per activity. With an API key the model writes
a bank for the occasion in the request ("返校季" -> campus outfit types, "情人节" -> date-night styles ...);
without one we fall back to the preset shopper-persona bank re-titled for the occasion.

Every generated bank is validated against the same structure the page expects before it is saved, and the
products on the result cards always come from the fictional catalog already in app/content (never from the model).
"""
import hashlib
import json
import os
import re

from .llm import AIUnavailable, BadJSON

CONTENT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "content")
PRESET = "bf_persona_v1"

# Occasion -> theme used for the direction card title and as the hint for the model / fallback.
THEMES = [
    (r"返校|开学|back.?to.?school|校园", "返校季校园穿搭人格测试", "campus outfit type",
     "6 道校园情景题，测出你是哪种校园穿搭 type，配一件本命单品再开盲盒"),
    (r"情人节|七夕|valentine|约会", "约会穿搭人格测试", "date-night style type",
     "6 道约会情景题，测出你的约会穿搭人格，拿到角色卡再开盲盒"),
    (r"圣诞|新年|跨年|年末|christmas|new.?year|holiday", "节日派对穿搭人格测试", "holiday party style type",
     "6 道节日情景题，测出你是哪种派对穿搭人格，测完开盲盒"),
    (r"夏|泳|度假|summer|vacation", "夏日出行穿搭人格测试", "summer getaway style type",
     "6 道出行情景题，测出你的夏日穿搭人格，测完开盲盒"),
    (r"母亲节|mother", "给妈妈挑礼物人格测试", "gift-picking style for mom",
     "6 道送礼情景题，测出你是哪种送礼人格，配一件推荐单品再开盲盒"),
    (r"黑五|black.?friday|网一|cyber|双\s*1[12]|大促|清仓|年中", "大促购物人格测试", "big-sale shopper type",
     "6 道抢购情景题，测出你的大促购物人格，拿到角色卡再开盲盒"),
]


def theme_for(text, event=None):
    s = " ".join(x for x in (event or "", text or "") if x)
    for pat, title, en, hook in THEMES:
        if re.search(pat, s, re.I):
            if title == "大促购物人格测试" and event:
                title = "%s购物人格测试" % event
            return {"title": title, "en": en, "hook": hook}
    ev = (event or "").strip()
    return {"title": "%s穿搭人格测试" % ev if ev else "穿搭人格测试", "en": "style type",
            "hook": "6 道情景题测出你的穿搭人格，拿到角色卡再开盲盒"}


BANK_SYSTEM = """You design a short, playful personality quiz for a promo mini-game on a fictional cross-border fashion platform.
The quiz is themed on the occasion in the operator's request (e.g. back-to-school -> "which campus outfit type are you",
date night -> "your date-night style"). It ends with a persona card and a mystery-box draw.

Output ONE JSON object with exactly this shape (all text in both "en" and "zh"):
{
 "title": {"en": "...", "zh": "..."},                  // the quiz name shown to shoppers, <= 40 chars
 "theme": "one English sentence describing the theme and tone",
 "dimensions": [                                       // exactly 3, each with two poles
   {"key": "a_snake_case_key", "en": ["Pole A", "Pole B"], "zh": ["甲", "乙"], "codes": ["shortA", "shortB"]}
 ],
 "questions": [                                        // exactly 6, two options each, a concrete scene from the occasion
   {"emoji": "one emoji", "text": {"en": "...", "zh": "..."},
    "options": [
      {"emoji": "one emoji", "text": {"en": "...", "zh": "..."}, "dim": "<dimension key>", "pole": 0, "reaction": {"en": "...", "zh": "..."}},
      {"emoji": "one emoji", "text": {"en": "...", "zh": "..."}, "dim": "<same dimension key>", "pole": 1, "reaction": {"en": "...", "zh": "..."}}
    ]}
 ],
 "personas": [                                         // exactly 8 = every combination of the 3 dimensions' poles
   {"poles": [0, 1, 0], "emoji": "one emoji", "name": {"en": "The ...", "zh": "..."},
    "praise": {"en": "one warm, specific line", "zh": "..."}, "roast": {"en": "one gentle self-deprecating line", "zh": "..."}}
 ],
 "attributes": [                                       // exactly 4 bars on the card
   {"label": {"en": "...", "zh": "..."}, "dim": "<dimension key>", "sign": 1}
 ],
 "relations": {                                        // exactly 8 duo cards; key = S (same pole) / D (different) per dimension, in dimension order
   "SSS": {"emoji": "...", "name": {"en": "...", "zh": "..."}, "line": {"en": "...", "zh": "..."}}
 }
}
Rules: each dimension is used by exactly 2 questions. Personas cover all 8 pole combinations exactly once.
Relations keys are exactly SSS, SSD, SDS, SDD, DSS, DSD, DDS, DDD.
Barnum style: most people should nod; praise plus a light roast; never mean.
No real brands, products, people, schools, universities, cities' landmarks or organizations; nothing about religion,
ethnicity, politics, body size or money trouble. Entertainment only, not a psychological test.
Chinese must read naturally (not translated word by word)."""

REL_KEYS = [a + b + c for a in "SD" for b in "SD" for c in "SD"]
COLORS = [["#FF5F6D", "#FFC371"], ["#4568DC", "#B06AB3"], ["#11998E", "#38EF7D"], ["#F7971E", "#FFD200"],
          ["#C471F5", "#FA71CD"], ["#2193B0", "#6DD5ED"], ["#EE9CA7", "#FFDDE1"], ["#8E9EAB", "#EEF2F3"]]


class BankError(ValueError):
    pass


def _bi(x, what, limit=160):
    if not isinstance(x, dict):
        raise BankError("%s needs en and zh" % what)
    out = {}
    for k in ("en", "zh"):
        v = x.get(k)
        if not isinstance(v, str) or not v.strip():
            raise BankError("%s.%s missing" % (what, k))
        out[k] = v.strip()[:limit]
    return out


def _item_pool():
    pool = []
    for name in (PRESET, "bf_redflags_v1"):
        try:
            with open(os.path.join(CONTENT, name + ".json"), encoding="utf-8") as f:
                b = json.load(f)
        except (OSError, ValueError):
            continue
        for p in b.get("personas", {}).values():
            it = dict(p.get("item") or {})
            it.pop("url", None)   # never link real product pages
            if it.get("id") and all(it["id"] != x["id"] for x in pool):
                pool.append(it)
    return pool


def normalize(raw, bank_id):
    """Turn the model's JSON into the bank format play.js reads, or raise BankError."""
    if not isinstance(raw, dict):
        raise BankError("not an object")
    dims = raw.get("dimensions")
    if not isinstance(dims, list) or len(dims) != 3:
        raise BankError("need exactly 3 dimensions")
    dimensions, keys = {}, []
    for i, d in enumerate(dims):
        k = re.sub(r"[^a-z0-9_]", "", str((d or {}).get("key") or "").lower())[:20] or "d%d" % i
        if k in dimensions:
            k = "%s%d" % (k, i)
        en, zh, codes = d.get("en"), d.get("zh"), d.get("codes")
        if not (isinstance(en, list) and isinstance(zh, list) and len(en) == 2 and len(zh) == 2):
            raise BankError("dimension %s needs two poles" % k)
        codes = [re.sub(r"[^a-z0-9]", "", str(c).lower())[:12] for c in (codes or [])] if isinstance(codes, list) else []
        if len(codes) != 2 or not all(codes) or codes[0] == codes[1]:
            codes = ["%s_a" % k, "%s_b" % k]
        dimensions[k] = {"en": [str(x)[:24] for x in en], "zh": [str(x)[:12] for x in zh], "codes": codes}
        keys.append((d.get("key"), k))
    keymap = {str(a): b for a, b in keys}
    order = list(dimensions)
    dimensions[order[0]]["tie"] = "last"

    qs = raw.get("questions")
    if not isinstance(qs, list) or len(qs) != 6:
        raise BankError("need exactly 6 questions")
    questions, used = [], {k: 0 for k in order}
    for i, q in enumerate(qs):
        opts = (q or {}).get("options")
        if not isinstance(opts, list) or len(opts) != 2:
            raise BankError("question %d needs 2 options" % (i + 1))
        dk = keymap.get(str(opts[0].get("dim")), str(opts[0].get("dim")))
        if dk not in dimensions:
            raise BankError("question %d uses an unknown dimension" % (i + 1))
        used[dk] += 1
        out_opts = []
        for o in opts:
            pole = 1 if o.get("pole") in (1, "1", "B", "b") else 0
            out_opts.append({"emoji": str(o.get("emoji") or "•")[:4], "text": _bi(o.get("text"), "option"),
                             "scores": {dk: -2 if pole == 0 else 2}, "reaction": _bi(o.get("reaction"), "reaction", 80)})
        if out_opts[0]["scores"][dk] == out_opts[1]["scores"][dk]:
            out_opts[1]["scores"][dk] = -out_opts[0]["scores"][dk]
        questions.append({"id": "q%d" % (i + 1), "emoji": str(q.get("emoji") or "✨")[:4], "text": _bi(q.get("text"), "question"),
                          "options": out_opts})
    if any(n == 0 for n in used.values()):
        raise BankError("every dimension needs at least one question")

    ps = raw.get("personas")
    if not isinstance(ps, list) or len(ps) != 8:
        raise BankError("need exactly 8 personas")
    pool, personas, seen = _item_pool(), {}, set()
    for i, p in enumerate(ps):
        poles = p.get("poles")
        if not (isinstance(poles, list) and len(poles) == 3 and all(x in (0, 1) for x in poles)):
            raise BankError("persona %d needs poles like [0,1,0]" % (i + 1))
        t = tuple(poles)
        if t in seen:
            raise BankError("two personas share the same poles")
        seen.add(t)
        code = [dimensions[order[j]]["codes"][poles[j]] for j in range(3)]
        key = re.sub(r"[^a-z0-9]+", "_", _bi(p.get("name"), "persona name")["en"].lower()).strip("_")[:28] or "p%d" % i
        if key in personas:
            key = "%s_%d" % (key, i)
        personas[key] = {"code": code, "emoji": str(p.get("emoji") or "✨")[:4], "color": COLORS[i % len(COLORS)],
                         "name": _bi(p.get("name"), "persona name", 40), "praise": _bi(p.get("praise"), "praise"),
                         "roast": _bi(p.get("roast"), "roast")}
        if pool:
            personas[key]["item"] = pool[i % len(pool)]

    attributes = []
    for i, a in enumerate((raw.get("attributes") or [])[:4]):
        dk = keymap.get(str((a or {}).get("dim")), str((a or {}).get("dim")))
        if dk not in dimensions:
            continue
        attributes.append({"key": "a%d" % i, "label": _bi(a.get("label"), "attribute", 16),
                           "weights": {dk: -1 if a.get("sign") in (-1, "-1") else 1}})
    if len(attributes) < 3:
        attributes = [{"key": "a%d" % i, "label": {"en": dimensions[k]["en"][1], "zh": dimensions[k]["zh"][1]}, "weights": {k: 1}}
                      for i, k in enumerate(order)]

    rel = raw.get("relations") or {}
    relations = {}
    for k in REL_KEYS:
        r = rel.get(k) if isinstance(rel, dict) else None
        if not isinstance(r, dict):
            raise BankError("relation %s missing" % k)
        relations[k] = {"emoji": str(r.get("emoji") or "✨")[:4], "name": _bi(r.get("name"), "relation name", 24),
                        "line": _bi(r.get("line"), "relation line", 100)}

    title = _bi(raw.get("title"), "title", 40)
    return {"id": bank_id, "generated": True, "title": title, "theme": str(raw.get("theme") or "")[:240],
            "note": "AI-generated for this activity; structure checked by app/ai/quizgen.py; products are fictional samples.",
            "dimensions": dimensions, "attributes": attributes,
            "relations_note": "Key = same (S) / different (D) on each dimension, in the order of `dimensions`.",
            "relations": relations, "questions": questions, "personas": personas, "ui": GENERIC_UI}


# 生成的题库不一定和购物有关（返校季、约会……），页面上把固定的"购物"字样换成中性说法
GENERIC_UI = {
    "zh": {"how2": "生成你的人格卡", "rarityNew": "{t} 种人格之一", "roastLabel": "小小吐槽",
           "collection": "已收集的人格：{n} / {t}", "relAlbum": "已收集的组合：{n} / {t}"},
    "en": {"how2": "Get your type card", "rarityNew": "1 of {t} types", "roastLabel": "Too accurate?",
           "collection": "Types unlocked: {n} / {t}", "relAlbum": "Duos unlocked: {n} / {t}"},
}


def bank_id_for(text):
    return "gen_" + hashlib.sha1((text or "").encode("utf-8")).hexdigest()[:10]


def save(bank, bank_dir):
    os.makedirs(bank_dir, exist_ok=True)
    path = os.path.join(bank_dir, bank["id"] + ".json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    return path


def fallback(text, event, bank_id):
    """No AI: the preset shopper-persona bank, re-titled for the occasion (content unchanged)."""
    with open(os.path.join(CONTENT, PRESET + ".json"), encoding="utf-8") as f:
        b = json.load(f)
    th = theme_for(text, event)
    for p in b["personas"].values():
        (p.get("item") or {}).pop("url", None)
    b.update({"id": bank_id, "generated": False, "title": {"zh": th["title"], "en": th["en"].title() + " Quiz"},
              "theme": "Preset shopper-persona questions (rules mode, no AI), re-titled for: " + th["en"],
              "note": "Rules mode: preset bank re-titled for this activity; with an API key the questions are written for the occasion."})
    return b


def generate(llm_call, text, event, calls):
    """llm_call(system, user, purpose, calls) -> dict. Two attempts, the second told what was wrong."""
    bid = bank_id_for(text)
    th = theme_for(text, event)
    user = "Operator request: %s\nOccasion: %s\nSuggested theme: %s (%s)" % (text, event or "not stated", th["title"], th["en"])
    err = None
    for attempt in range(2):
        try:
            raw = llm_call(BANK_SYSTEM, user + ("\n\nYour previous answer was rejected: %s. Fix it and output the full JSON again." % err if err else ""),
                           "quiz_bank", calls)
        except BadJSON as e:
            err = str(e)
            continue
        try:
            return normalize(raw, bid)
        except BankError as e:
            err = str(e)
    # AIUnavailable so the pipeline falls back to the preset bank instead of failing the request
    raise AIUnavailable("bank generation failed: %s" % (err or "unknown"))
