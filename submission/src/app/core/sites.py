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
               "SAR": "沙特里亚尔", "SEK": "瑞典克朗", "SGD": "新加坡元", "THB": "泰铢", "AED": "迪拉姆", "CHF": "瑞士法郎",
               "NOK": "挪威克朗", "RUB": "卢布", "DKK": "丹麦克朗", "HKD": "港元", "KWD": "科威特第纳尔", "QAR": "卡塔尔里亚尔",
               "BHD": "巴林第纳尔", "NZD": "新西兰元", "TWD": "新台币", "TRY": "土耳其里拉", "MAD": "摩洛哥迪拉姆",
               "ZAR": "南非兰特", "PHP": "菲律宾比索", "EGP": "埃及镑", "COP": "哥伦比亚比索", "JOD": "约旦第纳尔",
               "VND": "越南盾", "NGN": "尼日利亚奈拉", "PKR": "巴基斯坦卢比", "UYU": "乌拉圭比索", "GHS": "加纳塞地",
               "CRC": "哥斯达黎加科朗", "DOP": "多米尼加比索", "DZD": "阿尔及利亚第纳尔", "GTQ": "危地马拉格查尔",
               "KZT": "哈萨克斯坦坚戈", "MNT": "蒙古图格里克", "LKR": "斯里兰卡卢比", "MVR": "马尔代夫拉菲亚",
               "AOA": "安哥拉宽扎", "ZMW": "赞比亚克瓦查", "GYD": "圭亚那元", "TTD": "特立尼达和多巴哥元"}
# 网站发奖支持的币种及展示符号（顺序即控制台下拉框顺序）；新建活动时运营必须在其中选定一个
CURRENCY_SYMBOL = {"USD": "$", "EUR": "€", "GBP": "£", "NOK": "kr", "AUD": "AU$", "CHF": "CHF", "CAD": "CA$", "SEK": "kr",
                   "BRL": "R$", "PLN": "zł", "RUB": "₽", "MXN": "$MXN", "DKK": "kr.", "SAR": "SR", "JPY": "¥", "HKD": "HK$",
                   "SGD": "S$", "KWD": "KWD", "AED": "AED", "QAR": "QR", "BHD": "BD", "NZD": "NZ$", "TWD": "NT$", "INR": "₹",
                   "IDR": "Rp", "TRY": "TL", "MAD": "DH", "ZAR": "R", "PHP": "₱", "EGP": "EGP", "COP": "$", "JOD": "JOD",
                   "VND": "₫", "NGN": "₦", "PKR": "Rs", "UYU": "N.＄", "GHS": "GH₵", "CRC": "₡", "DOP": "RD$", "DZD": "DA",
                   "GTQ": "Q", "KZT": "〒", "MNT": "₮", "LKR": "LKR", "MVR": "Rf", "AOA": "Kz", "ZMW": "K", "GYD": "GYD",
                   "TTD": "TT$"}
ALLOWED_CURRENCIES = list(CURRENCY_SYMBOL)
CURRENCY_SYMBOL.update({"KRW": "₩", "THB": "฿"})  # 站点表里有、但网站不支持发奖的币种，只用于展示
RTL_LANGS = {"ar", "he", "fa", "ur"}

# 页面文案目前只做了这些语言（顺序即控制台下拉框顺序）；新建活动（测试导购除外）时运营必须在其中选定一个。
# 测试导购的题库自带中英两种语言，不走这个限制。
ALLOWED_LOCALES = ["en", "es"]
LOCALE_ZH = {"en": "英语", "zh": "中文", "ar": "阿拉伯语", "fr": "法语", "es": "西班牙语", "pt": "葡萄牙语",
             "de": "德语", "it": "意大利语", "nl": "荷兰语", "pl": "波兰语", "sv": "瑞典语", "ja": "日语",
             "ko": "韩语", "th": "泰语", "id": "印尼语", "hi": "印地语"}

# 参考汇率：1 美元约合多少该币种（复用到其他币种站点时换算面值，运营需确认）
USD_RATE = {"USD": 1.0, "EUR": 0.86, "GBP": 0.74, "NOK": 10.1, "AUD": 1.52, "CHF": 0.80, "CAD": 1.38, "SEK": 9.4,
            "BRL": 5.4, "PLN": 3.65, "RUB": 80.0, "MXN": 18.5, "DKK": 6.4, "SAR": 3.75, "JPY": 150.0, "HKD": 7.78,
            "SGD": 1.29, "KWD": 0.306, "AED": 3.6725, "QAR": 3.64, "BHD": 0.376, "NZD": 1.72, "TWD": 30.5, "INR": 88.0,
            "IDR": 16500.0, "TRY": 41.0, "MAD": 9.1, "ZAR": 17.5, "PHP": 58.0, "EGP": 48.0, "COP": 3900.0, "JOD": 0.709,
            "VND": 26300.0, "NGN": 1500.0, "PKR": 282.0, "UYU": 40.0, "GHS": 11.0, "CRC": 505.0, "DOP": 63.0,
            "DZD": 130.0, "GTQ": 7.7, "KZT": 530.0, "MNT": 3600.0, "LKR": 300.0, "MVR": 15.42, "AOA": 915.0,
            "ZMW": 23.0, "GYD": 209.0, "TTD": 6.78, "KRW": 1400.0, "THB": 32.5, "CNY": 7.1}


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
