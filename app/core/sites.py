"""Site table (from the brief's sites.csv) and timezone helpers."""
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

# region: (name_zh, name_en, currency, main_locale, locales, default_timezone, multi_timezone)
SITES = {
    "AE": ("阿联酋站", "UAE", "AED", "ar", ["ar", "en"], "Asia/Dubai", False),
    "AU": ("澳大利亚站", "Australia", "AUD", "en", ["en"], "Australia/Sydney", True),
    "BR": ("巴西站", "Brazil", "BRL", "pt", ["pt"], "America/Sao_Paulo", True),
    "CA": ("加拿大站", "Canada", "CAD", "en", ["en", "fr"], "America/Toronto", True),
    "DE": ("德国站", "Germany", "EUR", "de", ["de"], "Europe/Berlin", False),
    "ES": ("西班牙站", "Spain", "EUR", "es", ["es"], "Europe/Madrid", True),
    "FR": ("法国站", "France", "EUR", "fr", ["fr"], "Europe/Paris", False),
    "GB": ("英国站", "UK", "GBP", "en", ["en"], "Europe/London", False),
    "ID": ("印度尼西亚站", "Indonesia", "IDR", "id", ["id"], "Asia/Jakarta", True),
    "IE": ("爱尔兰站", "Ireland", "EUR", "en", ["en"], "Europe/Dublin", False),
    "IN": ("印度站", "India", "INR", "hi", ["hi", "en"], "Asia/Kolkata", False),
    "IT": ("意大利站", "Italy", "EUR", "it", ["it"], "Europe/Rome", False),
    "JP": ("日本站", "Japan", "JPY", "ja", ["ja"], "Asia/Tokyo", False),
    "KR": ("韩国站", "Korea", "KRW", "ko", ["ko"], "Asia/Seoul", False),
    "MENA": ("中东与北非站", "Middle East & North Africa", "USD", "ar", ["ar", "en", "fr"], "Asia/Riyadh", True),
    "MX": ("墨西哥站", "Mexico", "MXN", "es", ["es"], "America/Mexico_City", True),
    "NL": ("荷兰站", "Netherlands", "EUR", "nl", ["nl"], "Europe/Amsterdam", False),
    "PL": ("波兰站", "Poland", "PLN", "pl", ["pl"], "Europe/Warsaw", False),
    "SA": ("沙特阿拉伯站", "Saudi Arabia", "SAR", "ar", ["ar", "en"], "Asia/Riyadh", False),
    "SE": ("瑞典站", "Sweden", "SEK", "sv", ["sv"], "Europe/Stockholm", False),
    "SG": ("新加坡站", "Singapore", "SGD", "en", ["en"], "Asia/Singapore", False),
    "TH": ("泰国站", "Thailand", "THB", "th", ["th"], "Asia/Bangkok", False),
    "US": ("美国站", "US", "USD", "en", ["en"], "America/New_York", True),
}
ALIASES = {"UK": "GB", "KSA": "SA"}

CURRENCY_ZH = {"USD": "美元", "AUD": "澳元", "BRL": "巴西雷亚尔", "CAD": "加元", "EUR": "欧元", "GBP": "英镑",
               "IDR": "印尼盾", "INR": "卢比", "JPY": "日元", "KRW": "韩元", "MXN": "墨西哥比索", "PLN": "兹罗提",
               "SAR": "沙特里亚尔", "SEK": "瑞典克朗", "SGD": "新加坡元", "THB": "泰铢", "AED": "迪拉姆", "CHF": "瑞士法郎"}
# 网站发奖只支持这六种币种；新建活动时运营必须在其中选定一个
ALLOWED_CURRENCIES = ["USD", "CAD", "MXN", "EUR", "GBP", "CHF"]
CURRENCY_SYMBOL = {"USD": "$", "AUD": "A$", "BRL": "R$", "CAD": "C$", "EUR": "€", "GBP": "£", "JPY": "¥",
                   "MXN": "MX$", "SGD": "S$", "INR": "₹", "KRW": "₩"}
RTL_LANGS = {"ar", "he", "fa", "ur"}

#汇率
USD_RATE = {"USD": 1.0, "EUR": 0.86, "GBP": 0.74, "JPY": 150.0, "KRW": 1400.0, "IDR": 16500.0, "INR": 88.0,
            "AUD": 1.52, "CAD": 1.38, "BRL": 5.4, "MXN": 18.5, "PLN": 3.65, "SEK": 9.4, "SGD": 1.29,
            "THB": 32.5, "SAR": 3.75, "AED": 3.6725, "CNY": 7.1, "CHF": 0.80}


def norm_region(code):
    if not code:
        return None
    c = str(code).strip().upper()
    c = ALIASES.get(c, c)
    return c


def site(region):
    r = norm_region(region)
    s = SITES.get(r)
    if not s:
        return None
    return {"region": r, "name_zh": s[0], "name_en": s[1], "currency": s[2], "main_locale": s[3],
            "locales": list(s[4]), "default_timezone": s[5], "multi_timezone": s[6]}


def tzinfo_for(name, fallback_offset=None):
    """IANA zone if tz data is available, otherwise a fixed offset."""
    if name and ZoneInfo is not None:
        try:
            return ZoneInfo(name)
        except Exception:
            pass
    if fallback_offset is not None:
        return timezone(fallback_offset)
    return timezone.utc


def local_iso(date_str, time_str, tz_name):
    """'2026-11-27', '23:59:59', 'America/New_York' -> RFC 3339 with the zone's real offset at that moment."""
    y, m, d = (int(x) for x in date_str.split("-"))
    parts = [int(x) for x in (time_str or "00:00:00").split(":")]
    while len(parts) < 3:
        parts.append(0)
    dt = datetime(y, m, d, parts[0], parts[1], parts[2], tzinfo=tzinfo_for(tz_name))
    off = dt.utcoffset() or timedelta(0)
    sign = "+" if off >= timedelta(0) else "-"
    off = abs(off)
    hh, rem = divmod(int(off.total_seconds()), 3600)
    return dt.strftime("%Y-%m-%dT%H:%M:%S") + "%s%02d:%02d" % (sign, hh, rem // 60)


def parse_ts(s):
    if not isinstance(s, str):
        raise ValueError("time must be a string")
    s2 = s.strip()
    if s2.endswith("Z") or s2.endswith("z"):
        s2 = s2[:-1] + "+00:00"
    dt = datetime.fromisoformat(s2)
    if dt.tzinfo is None:
        raise ValueError("time needs an offset")
    return dt


def offset_matches(ts, tz_name):
    """True/False, or None when tz data is unavailable."""
    if ZoneInfo is None:
        return None
    try:
        z = ZoneInfo(tz_name)
    except Exception:
        return None
    dt = parse_ts(ts)
    return dt.utcoffset() == dt.astimezone(z).utcoffset()


def valid_tz(name):
    if not isinstance(name, str) or "/" not in name and name != "UTC":
        return False
    if ZoneInfo is None:
        return True
    try:
        ZoneInfo(name)
        return True
    except Exception:
        return False
