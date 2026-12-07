"""Hand-written demo activity so the game works on first launch without calling the AI."""
from datetime import datetime, timedelta, timezone

from .core.sites import local_iso, tzinfo_for


def demo_config():
    tz = "America/New_York"
    today = datetime.now(tzinfo_for(tz)).date()
    end = max(datetime(2026, 11, 30).date(), today + timedelta(days=14))
    return {
        "schema_version": "o4-team-1",
        "activity_id": "us_blackfriday_quiz_2026",
        "source_prompt": "给美国站做一个黑五购物人格测试：6 道情景题测出购物人格，测完开盲盒，奖品 10 美元券 20 张、5 美元券 100 张、免邮 650 份，每人每天 2 次开盒机会，整场最多中 1 次，英语和中文。",
        "gameplay": "quiz",
        "region": "US",
        "locales": ["en", "zh"],
        "default_locale": "en",
        "time_window": {"start": local_iso(today.isoformat(), "00:00:00", tz),
                        "end": local_iso(end.isoformat(), "23:59:59", tz), "timezone": tz},
        "limits": {"per_user_draws": 2, "per_user_wins": 1, "reset_period": "daily"},
        "tiers": [
            {"prize_id": "T1_COUPON_10", "probability": 0.02, "stock_total": 20,
             "reward": {"type": "coupon", "value": 10, "currency": "USD", "min_spend": 49},
             "i18n": {"en": {"name": "$10 off orders $49+"}, "zh": {"name": "满 49 减 10 美元券"}},
             "display": {"color": "#E4572E", "emoji": "💎"}},
            {"prize_id": "T2_COUPON_5", "probability": 0.1, "stock_total": 100,
             "reward": {"type": "coupon", "value": 5, "currency": "USD", "min_spend": 29},
             "i18n": {"en": {"name": "$5 off orders $29+"}, "zh": {"name": "满 29 减 5 美元券"}},
             "display": {"color": "#F2A541", "emoji": "🎟️"}},
            {"prize_id": "T3_FREESHIP", "probability": 0.38, "stock_total": 650,
             "reward": {"type": "free_shipping", "value": 1},
             "i18n": {"en": {"name": "Free shipping"}, "zh": {"name": "免邮券"}},
             "display": {"color": "#3E8E7E", "emoji": "📦"}},
        ],
        "gameplay_rules": {"quiz_bank": "bf_persona_v1", "quiz_questions": 6},
        "no_prize": {"i18n": {"en": {"text": "Empty box this time. Your shopper card is still yours, and it's a good one."},
                              "zh": {"text": "这次是空盒，不过你的购物人格卡还在，而且挺好看的。"}}},
        "copy": {
            "en": {"title": "What's your Black Friday shopper type?",
                   "subtitle": "6 quick picks to find your type, then 2 mystery boxes a day. Top prize: $10 off $49+.",
                   "cta": "Start the quiz",
                   "rules": "2 mystery boxes per day, up to 1 prize for the whole event. Odds and boxes left are public below.",
                   "how_to_use": "It's in Account > Coupons now. It applies automatically at checkout when your order meets the minimum.",
                   "share_text": "I'm a {persona}. What kind of Black Friday shopper are you?"},
            "zh": {"title": "测测你是哪种黑五购物人格",
                   "subtitle": "6 道二选一测出你的购物人格，每天 2 次开盒，头奖满 49 减 10 美元券",
                   "cta": "开始测试",
                   "rules": "每天 2 次开盒机会，整场最多中 1 次奖。各档概率和剩余名额都在下方公示。",
                   "how_to_use": "奖品已放进「我的 > 优惠券」，下单满足门槛时结账自动抵扣。",
                   "share_text": "我是{persona}，你是哪种黑五购物人格？"},
        },
        "theme": {"style": "bold-playful", "primary": "#111111", "secondary": "#F2C94C", "background": "#FFF6DA",
                  "text": "#161616", "rtl": False, "motifs": ["price-tag", "confetti"], "font_hint": "Heavy grotesk headlines"},
        "assumptions": [],
        "compliance": {"show_probabilities": True, "share_rewards": False},
        "meta": {"event": "黑五", "event_en": "Black Friday", "seed": True},
        "ai": {"generated_by": "team seed (hand-written demo config, not AI-generated)"},
    }


# ---------------------------------------------------------------------------
# One hand-written demo activity per extra gameplay, so every play page can be
# opened on first launch (/play?activity_id=...). All of them reuse the same
# /api/draw engine; only the stage the shopper interacts with differs.
def _tier(pid, p, stock, rtype, value, zh, en, emoji, min_spend=None, currency="USD"):
    reward = {"type": rtype, "value": value}
    if rtype == "coupon":
        reward.update({"currency": currency, "min_spend": min_spend})
    return {"prize_id": pid, "probability": p, "stock_total": stock, "reward": reward,
            "i18n": {"en": {"name": en}, "zh": {"name": zh}}, "display": {"emoji": emoji}}


def _base(aid, gameplay, start, end, limits, tiers, rules, copy, no_prize, event, event_en, prompt, tz="America/New_York"):
    return {
        "schema_version": "o4-team-1", "activity_id": aid, "source_prompt": prompt, "gameplay": gameplay,
        "region": "US", "locales": ["en", "zh"], "default_locale": "en",
        "time_window": {"start": local_iso(start.isoformat(), "00:00:00", tz), "end": local_iso(end.isoformat(), "23:59:59", tz), "timezone": tz},
        "limits": limits, "tiers": tiers, "gameplay_rules": rules,
        "no_prize": {"i18n": {"en": {"text": no_prize[0]}, "zh": {"text": no_prize[1]}}},
        "copy": copy,
        "theme": {"style": "editorial", "primary": "#111111", "secondary": "#F2C94C", "background": "#FFF6DA", "text": "#161616", "rtl": False},
        "assumptions": [], "compliance": {"show_probabilities": True, "share_rewards": False},
        "meta": {"event": event, "event_en": event_en, "seed": True},
        "ai": {"generated_by": "team seed (hand-written demo config, not AI-generated)"},
    }


def extra_demo_configs():
    tz = "America/New_York"
    today = datetime.now(tzinfo_for(tz)).date()
    dec1 = datetime(2026, 12, 1).date()
    cal_start = dec1 if today >= dec1 else today
    cal_end = max(datetime(2026, 12, 24).date(), today + timedelta(days=7))
    out = []
    out.append(_base(
        "us_yearend_wheel_2026", "wheel", today, today + timedelta(days=14),
        {"per_user_draws": 3, "per_user_wins": 1, "reset_period": "none"},
        [_tier("T1_COUPON_10", 0.05, 40, "coupon", 10, "满 49 减 10 美元券", "$10 off $49+", "💎", 49),
         _tier("T2_COUPON_5", 0.15, 150, "coupon", 5, "满 29 减 5 美元券", "$5 off $29+", "🎟️", 29),
         _tier("T3_FREESHIP", 0.30, 500, "free_shipping", 1, "免邮券", "Free shipping", "📦"),
         _tier("T4_POINTS_100", 0.20, 1000, "points", 100, "100 积分", "100 points", "⭐")],
        {},
        {"en": {"title": "Year-End Wheel", "subtitle": "Three spins for the whole event. Every slice is drawn to its real odds.",
                "cta": "Spin", "rules": "3 spins per person for the event, up to 1 prize. Slice sizes match the published odds.",
                "how_to_use": "It's in Account > Coupons now and applies at checkout when your order meets the minimum.",
                "share_text": "Spinning the Year-End Wheel. Your turn?"},
         "zh": {"title": "年末幸运转盘", "subtitle": "整场 3 次机会。每一格的大小，就是它真实的中奖概率。",
                "cta": "转一次", "rules": "每人整场 3 次，最多中 1 次。扇区大小与公示概率一致。",
                "how_to_use": "奖品已放进「我的 > 优惠券」，下单满足门槛时结账自动抵扣。",
                "share_text": "我在转年末幸运转盘，你也来试试？"}},
        ("Not this slice. The wheel is honest: what you see is the real odds.", "这次没转中。转盘是诚实的：你看到的扇区大小就是真实概率。"),
        "年末大促", "Year-End Sale",
        "给美国站做一个年末大促幸运转盘，四档：10 美元券 40 张、5 美元券 150 张、免邮 500 张、100 积分 1000 份，每人整场 3 次，最多中 1 次，两周，英语和中文。"))
    out.append(_base(
        "us_memberday_checkin_2026", "checkin", today - timedelta(days=6), today + timedelta(days=21),
        {"per_user_draws": 1, "per_user_wins": 1, "reset_period": "none"},
        [_tier("T1_COUPON_15", 0.10, 100, "coupon", 15, "满 59 减 15 美元券", "$15 off $59+", "💎", 59),
         _tier("T2_FREESHIP", 0.60, 1500, "free_shipping", 1, "免邮券", "Free shipping", "📦")],
        {"checkin_days_required": 7, "checkin_mode": "consecutive"},
        {"en": {"title": "7-Day Check-in", "subtitle": "Check in 7 days in a row to unlock 1 draw. Top prize: $15 off $59+.",
                "cta": "Check in today", "rules": "Check in once a day (site time). 7 days in a row unlocks 1 draw.",
                "how_to_use": "It's in Account > Coupons now and applies at checkout when your order meets the minimum.",
                "share_text": "Day 7 of my check-in streak."},
         "zh": {"title": "连续签到 7 天", "subtitle": "连续签到 7 天解锁 1 次抽奖，头奖满 59 减 15 美元券。",
                "cta": "今日签到", "rules": "每天签到 1 次（按站点时间）。连续 7 天解锁 1 次抽奖。",
                "how_to_use": "奖品已放进「我的 > 优惠券」，下单满足门槛时结账自动抵扣。",
                "share_text": "我已经连续签到 7 天了。"}},
        ("No prize this time, but your 7-day streak is yours. Thanks for showing up.", "这次没中，但 7 天的连续签到是你的。谢谢你每天都来。"),
        "会员日", "Member Day",
        "美国站会员日做连续签到，连续签到 7 天解锁 1 次抽奖：15 美元券 100 张、免邮 1500 张，最多中 1 次，英语和中文。"))
    out.append(_base(
        "us_countdown_calendar_2026", "calendar", cal_start, cal_end,
        {"per_user_draws": 1, "per_user_wins": None, "reset_period": "daily"},
        [_tier("T1_COUPON_10", 0.05, 60, "coupon", 10, "满 49 减 10 美元券", "$10 off $49+", "💎", 49),
         _tier("T2_FREESHIP", 0.35, 900, "free_shipping", 1, "免邮券", "Free shipping", "📦"),
         _tier("T3_POINTS_50", 0.30, 3000, "points", 50, "50 积分", "50 points", "⭐")],
        {"calendar_backfill": False,
         "calendar_cells": {"2026-12-12": {"zh": "加码日", "en": "Bonus day"}, "2026-12-24": {"zh": "最后一格", "en": "Last door"}}},
        {"en": {"title": "Countdown Calendar", "subtitle": "One door a day, Dec 1–24. Top prize: $10 off $49+.",
                "cta": "Open today's door", "rules": "1 door per day (site time). Missed days stay closed.",
                "how_to_use": "It's in Account > Coupons now and applies at checkout when your order meets the minimum.",
                "share_text": "Opened today's door on the Countdown Calendar."},
         "zh": {"title": "年末倒数日历", "subtitle": "12 月 1 日到 24 日每天开一格，头奖满 49 减 10 美元券。",
                "cta": "打开今天这一格", "rules": "每天 1 格（按站点时间），错过的日子不补开。",
                "how_to_use": "奖品已放进「我的 > 优惠券」，下单满足门槛时结账自动抵扣。",
                "share_text": "我打开了今天的倒数日历。"}},
        ("Today's door was empty. Tomorrow's is a new one.", "今天这一格是空的，明天又是新的一格。"),
        "新年倒计时", "Countdown",
        "美国站做年末倒数日历，12 月 1 日到 24 日每天开一格：10 美元券 60 张、免邮 900 张、50 积分 3000 份，每天 1 次，不限中奖次数，英语和中文。"))
    return out
