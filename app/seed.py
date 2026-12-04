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
                   "subtitle": "6 quick this-or-that picks. Go with your gut.",
                   "cta": "Start the quiz",
                   "rules": "2 mystery boxes per day, up to 1 prize for the whole event. Odds and boxes left are public below.",
                   "how_to_use": "It's in Account > Coupons now. It applies automatically at checkout when your order meets the minimum.",
                   "share_text": "I'm a {persona}. What kind of Black Friday shopper are you?"},
            "zh": {"title": "测测你是哪种黑五购物人格",
                   "subtitle": "6 道二选一，凭直觉选就好",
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
