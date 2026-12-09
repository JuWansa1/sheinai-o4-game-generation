(function () {
  "use strict";
  var Q = new URLSearchParams(location.search);
  var $app = document.getElementById("app");
  var $modal = document.getElementById("modal");
  var $sheet = document.getElementById("sheet");
  var $toast = document.getElementById("toast");
  var S = {
    lang: "en", act: null, bank: null, me: null, pstats: {}, uid: null, answers: [], persona: null,
    busy: false, failNext: false, draft: Q.get("draft"), aid: Q.get("activity_id"), demo: Q.has("demo"),
    ref: Q.get("ref"), refBy: Q.get("by"), relation: null, previewLeft: null, previewWins: 0
  };

  // 非盲盒玩法（转盘 / 签到 / 日历）共用的中性文案：不再说"开盒""空盒"
  var STAGED = { wheel: 1, checkin: 1, calendar: 1 };
  var TG = {
    en: {
      odds: "{p} chance per draw", chancesDaily: "{n} of {t} draws left today", chancesEvent: "{n} of {t} draws left",
      noneDaily: "No draws left today. New ones at midnight ({tz}).", noneEvent: "You've used all your draws for this event.",
      notStartedBody: "It goes live at {start} ({tz}).", soldOutBody: "You can still play, but draws can't contain prizes any more.",
      opening: "Drawing…", empty: "No prize this time", openAnother: "Try again ({n} left)",
      backTomorrow: "New draws tomorrow at midnight ({tz}).", allUsed: "That was your last draw for this event.",
      winCapNote: "You've already won your prize for this event. More draws are just for fun.", capReached: "You've already won your prize for this event. More draws are just for fun.",
      netErrBody: "We couldn't confirm what happened. Nothing is lost: if the draw went through, the result is saved to your account. Retrying never uses an extra draw.",
      serverErrBody: "Something went wrong on our side. Retrying is safe and never uses an extra draw.",
      noChancesTitle: "No draws left", pending: "Your last draw didn't finish.", recovered: "Found it. That's the draw you made earlier.",
      rule1: "{n} draws per person {per}.", rule2: "Every draw is decided by our server using the odds above.",
      rule3: "When a prize runs out, a draw that would have won it wins nothing. We never swap in a different prize.",
      rule4: "Sharing is optional and never earns extra draws.", myBoxes: "My draws", noneYet: "No draws yet.", emptyR: "No prize",
      drawNo: "Draw #{n} · decided by our server at {time}",
      loginTitle: "Log in to play", loginBody: "Prizes go to your account and apply at checkout.", endedBody: "Thanks for playing. Prizes you won are still in your account."
    },
    zh: {
      odds: "每次中奖概率 {p}", chancesDaily: "今天还剩 {n} / {t} 次机会", chancesEvent: "还剩 {n} / {t} 次机会",
      noneDaily: "今天的机会用完了，明天零点（{tz}）刷新。", noneEvent: "本场活动的机会已经用完。",
      notStartedBody: "{start}（{tz}）开始。", soldOutBody: "奖品已经发完了，还能继续玩，但不会再中奖。",
      opening: "开奖中…", empty: "这次没中", openAnother: "再来一次（还剩 {n} 次）",
      backTomorrow: "明天零点（{tz}）会有新的机会。", allUsed: "这是你本场最后一次机会。",
      winCapNote: "你这场已经中过奖了，再抽不会中奖，可以随便玩玩。", capReached: "你这场已经中过奖了，再抽不会中奖。",
      netErrBody: "暂时拿不到结果，别担心：如果已经开奖，结果会存在你的账户里。重试不会多扣次数。",
      serverErrBody: "系统出了点问题，请重试，不会多扣次数。",
      noChancesTitle: "机会用完了", pending: "你上一次抽奖没有完成。", recovered: "这是你上次抽奖的结果。",
      rule1: "每人{per} {n} 次机会。", rule2: "每次结果都由服务器按上面的概率决定。",
      rule3: "某个奖品发完后，再抽到它就算未中奖，不会换成别的奖品。",
      rule4: "分享完全自愿，不会获得额外次数。", myBoxes: "我的记录", noneYet: "还没抽过", emptyR: "未中",
      drawNo: "第 {n} 次 · {time} 由服务器开奖",
      loginTitle: "登录后参与", loginBody: "奖品会存进你的账户，结账时直接可用。", endedBody: "感谢参与！已中的奖品仍在你的账户里。"
    },
    es: {
      odds: "{p} de probabilidad por intento", chancesDaily: "Te quedan {n} de {t} intentos hoy", chancesEvent: "Te quedan {n} de {t} intentos",
      noneDaily: "No te quedan intentos hoy. Habrá nuevos a medianoche ({tz}).", noneEvent: "Ya usaste todos tus intentos de este evento.",
      notStartedBody: "Empieza el {start} ({tz}).", soldOutBody: "Puedes seguir jugando, pero los intentos ya no pueden tener premio.",
      opening: "Sorteando…", empty: "Esta vez no hubo premio", openAnother: "Intentar de nuevo (quedan {n})",
      backTomorrow: "Mañana a medianoche ({tz}) tendrás nuevos intentos.", allUsed: "Ese fue tu último intento de este evento.",
      winCapNote: "Ya ganaste tu premio de este evento. Los demás intentos son solo por diversión.", capReached: "Ya ganaste tu premio de este evento. Los demás intentos son solo por diversión.",
      netErrBody: "No pudimos confirmar qué pasó. No pierdes nada: si el intento se registró, el resultado está guardado en tu cuenta. Reintentar nunca gasta un intento extra.",
      serverErrBody: "Algo falló de nuestro lado. Reintentar es seguro y nunca gasta un intento extra.",
      noChancesTitle: "No te quedan intentos", pending: "Tu último intento no terminó.", recovered: "Lo encontramos. Este es el intento que hiciste antes.",
      rule1: "{n} intentos por persona {per}.", rule2: "Cada resultado lo decide nuestro servidor con las probabilidades de arriba.",
      rule3: "Cuando un premio se agota, el intento que lo habría ganado queda sin premio. Nunca lo cambiamos por otro.",
      rule4: "Compartir es opcional y nunca da intentos extra.", myBoxes: "Mis intentos", noneYet: "Aún no hay intentos.", emptyR: "Sin premio",
      drawNo: "Intento #{n} · decidido por nuestro servidor a las {time}",
      loginTitle: "Inicia sesión para jugar", loginBody: "Los premios van a tu cuenta y se aplican al pagar.", endedBody: "Gracias por participar. Los premios que ganaste siguen en tu cuenta."
    }
  };

  var T = {
    en: {
      rules: "Rules & odds", how1: "6 quick picks", how2: "Get your shopper card", how3: "Open a mystery box",
      prizesTitle: "Finish the quiz, open a mystery box", prizesTitleGeneric: "Open a mystery box",
      left: "<b>{n}</b> / {t} left", gone: "Gone", odds: "{p} chance per box",
      chancesDaily: "{n} of {t} boxes left today", chancesEvent: "{n} of {t} boxes left",
      noneDaily: "No boxes left today. New ones at midnight ({tz}).", noneEvent: "You've opened all your boxes for this event.",
      start: "Start the quiz", seeCard: "See my card", openBox: "Open a mystery box",
      notStarted: "Opens {when}", notStartedBody: "The quiz and boxes go live at {start} ({tz}).",
      ended: "This drop has ended", endedBody: "Thanks for playing. Your shopper card is still yours to share.",
      soldOut: "All prizes have been claimed", soldOutBody: "The quiz is still open and still fun, but boxes can't contain prizes any more.",
      computing: "Reading your cart energy…", you: "You're", rarity: "{p}% of players so far", rarityNew: "1 of {t} shopper types",
      a_speed: "Speed", a_deal: "Deal radar", a_trend: "Trend sense", a_disc: "Cart discipline",
      roastLabel: "Shopping data, roasted", item: "Your signature piece", fictional: "fictional item · USD",
      savePoster: "Save poster", share: "Share", retake: "Retake", collection: "Shopper types you've unlocked: {n} / {t}",
      tapToOpen: "Tap the box to open it", opening: "Opening…", youGot: "You got", howToUse: "How to use",
      empty: "Empty box", emptyRel: "See what kind of duo you and a friend make.", invite: "Invite a friend", cardKept: "Your shopper card is still yours.", openAnother: "Open another box ({n} left)",
      backTomorrow: "New boxes tomorrow at midnight ({tz}).", allUsed: "That was your last box for this event.",
      done: "Done", shareCard: "Share my card",
      winCapNote: "You've already won your prize for this event, so boxes can't hold another one. You can still open them for fun.",
      capReached: "You've already won your prize for this event. Extra boxes are just for fun now.",
      tierGone: "This one would have been {prize}, but they just ran out. We never swap in a different prize.",
      netErr: "Connection hiccup", netErrBody: "We couldn't confirm what happened. Nothing is lost: if the box opened, the result is saved to your account. Retrying never uses an extra box.",
      serverErr: "Our server tripped", serverErrBody: "Something went wrong on our side. Retrying is safe and never uses an extra box.",
      retry: "Retry", later: "Later", noChancesTitle: "No boxes left",
      pending: "Your last box didn't finish opening.", pendingBtn: "Check it",
      recovered: "Found it. That's the box you opened earlier.",
      preview: "Preview mode: results are simulated and use no real stock.",
      friend: "Your friend is {name}. What kind of shopper are you?",
      friendRel: "Your friend is {name}. Take the quiz to unlock what you two are.", relWith: "You × {name}",
      relSendBack: "Send it back", relAlbum: "Shopping duos unlocked: {n} / {t}", relFull: "Album complete! Your card now has a gold frame.",
      relShareText: "We're {rel}! What are we? Find out:", relHint: "Share your card. When a friend finishes, you both unlock your duo card.",
      colPrize: "Prize", colOdds: "Chance", colTotal: "Total", colLeft: "Left", noPrize: "No prize", prizePool: "{total} prizes in this event · {left} left",
      perDaily: "per day (resets at midnight, {tz})", perEvent: "for the whole event",
      rule1: "{n} boxes per person {per}.", ruleWins: "Up to {w} prize(s) per person for the whole event.", ruleUnlimited: "No limit on prizes per person.",
      rule2: "Every box is decided by our server using the odds above. Your quiz answers don't change the odds.",
      rule3: "When a prize runs out, a box that would have held it is empty. We never swap in a different prize.",
      rule4: "Sharing is optional and never earns extra boxes.", rule5: "Event time: {start} to {end} ({tz}).",
      myBoxes: "My boxes", noneYet: "No boxes opened yet.", won: "Won", emptyR: "Empty",
      copied: "Link copied. Send it to a friend!", posterTitle: "Your poster", posterHint: "Long-press the image or tap Download to save it.",
      download: "Download", footer: "All brands, products and prizes in this demo are fictional.",
      drawNo: "Box #{n} · decided by our server at {time}", sharePrompt: "Who would you bet is the opposite type?", sharePromptLink: "Send it to them →",
      loginTitle: "Log in to open your box", loginBody: "Prizes go to your account and apply at checkout.", loginField: "Phone or email",
      loginBtn: "Confirm login", loginLater: "Not now", loginNote: "Demo: not connected to a real account system. Tapping confirm counts as logged in.", loggedIn: "Logged in",
      unavailable: "This activity isn't available right now.", reload: "Reload",
      generic: "Preview of a {g} activity, shown with the generic box page.",
      deco_quiz: "Shopper type", deco_mystery_box: "Surprise", deco_wheel: "Spin", deco_checkin: "Check-in", deco_calendar: "Countdown",
      deco_box: "Mystery box", deco_draw: "Prize draw", deco_drop: "Drop {y}", deco_limited: "Limited", exclusive: "Exclusive"
    },
    zh: {
      rules: "规则与概率", how1: "6 道二选一", how2: "生成你的购物人格卡", how3: "开一个盲盒",
      prizesTitle: "测完就能开盲盒", prizesTitleGeneric: "开盲盒抽奖品",
      left: "剩 <b>{n}</b> / {t}", gone: "已抢光", odds: "每次中奖概率 {p}",
      chancesDaily: "今天还剩 {n} / {t} 次开盒机会", chancesEvent: "还剩 {n} / {t} 次开盒机会",
      noneDaily: "今天的机会用完了，明天零点（{tz}）刷新。", noneEvent: "本场活动的开盒机会已经用完。",
      start: "开始测试", seeCard: "查看我的人格卡", openBox: "开一个盲盒",
      notStarted: "{when}开始", notStartedBody: "{start}（{tz}）开始，到时就能测试和开盒。",
      ended: "活动已结束", endedBody: "感谢参与！你的人格卡还可以继续分享。",
      soldOut: "奖品已全部发完", soldOutBody: "奖品已经发完了。测试还能玩，但盲盒不会再开出奖品。",
      computing: "正在生成你的结果…", you: "你是", rarity: "目前有 {p}% 的人和你同一型", rarityNew: "{t} 种购物人格之一",
      a_speed: "手速", a_deal: "比价能力", a_trend: "潮流敏感度", a_disc: "克制力",
      roastLabel: "购物习惯吐槽", item: "最适合你的单品", fictional: "虚构商品 · 美元价",
      savePoster: "保存海报", share: "分享", retake: "再测一次", collection: "已收集的购物人格：{n} / {t}",
      tapToOpen: "点击打开盲盒", opening: "正在开盒…", youGot: "恭喜获得", howToUse: "使用方法",
      empty: "这次没中", emptyRel: "看看你和朋友是什么组合", invite: "邀请朋友来测", cardKept: "你的人格卡还在，随时可以分享。", openAnother: "再开一个（还剩 {n} 次）",
      backTomorrow: "明天零点（{tz}）会有新的开盒机会。", allUsed: "这是你本场最后一次开盒机会。",
      done: "好的", shareCard: "分享我的人格卡",
      winCapNote: "你这场已经中过奖了，之后开盲盒不会再中奖，可以随便玩玩。",
      capReached: "你这场已经中过奖了，再开盲盒不会中奖。",
      tierGone: "这次抽到的是「{prize}」，但它刚好发完了，按规则算未中奖，不会换成别的奖品。",
      netErr: "网络连接失败", netErrBody: "暂时拿不到结果，别担心：如果盒子已经打开，结果会存在你的账户里。重试不会多扣次数。",
      serverErr: "系统出错了", serverErrBody: "系统出了点问题，请重试，不会多扣次数。",
      retry: "重试", later: "稍后", noChancesTitle: "开盒机会用完了",
      pending: "你上一次开盒没有完成。", pendingBtn: "查看结果",
      recovered: "这是你上次开盒的结果。",
      preview: "预览模式：结果为模拟，不消耗真实库存。",
      friend: "你的朋友测出来是「{name}」，你呢？",
      friendRel: "你的朋友测出来是「{name}」。你测完后，就能看到你们俩的组合卡。", relWith: "你 × 「{name}」",
      relSendBack: "发给朋友", relAlbum: "已收集的购物组合：{n} / {t}", relFull: "组合全部集齐了！你的人格卡换上了金色边框。",
      relShareText: "我们是「{rel}」组合，来看看：", relHint: "把人格卡发给朋友，等对方测完，你们俩都能拿到一张组合卡。",
      colPrize: "奖品", colOdds: "概率", colTotal: "总量", colLeft: "剩余", noPrize: "未中奖", prizePool: "本场奖品共 {total} 份，还剩 {left} 份",
      perDaily: "每天（按{tz}零点刷新）", perEvent: "整场活动",
      rule1: "每人{per} {n} 次开盒机会。", ruleWins: "每人整场最多中奖 {w} 次。", ruleUnlimited: "不限每人中奖次数。",
      rule2: "每次开盒的结果都由服务器按上面的概率决定，测试答案不影响概率。",
      rule3: "某个奖品发完后，再开到它就算空盒，不会换成别的奖品。",
      rule4: "分享完全自愿，不会获得额外的开盒机会。", rule5: "活动时间：{start} 至 {end}（{tz}）。",
      myBoxes: "我的记录", noneYet: "还没开过", won: "获得", emptyR: "空盒",
      copied: "链接已复制，发给朋友吧！", posterTitle: "你的海报", posterHint: "长按图片或点“下载”保存。",
      download: "下载", footer: "本演示中的品牌、商品和奖品均为虚构。",
      drawNo: "第 {n} 次 · {time} 由服务器开奖", sharePrompt: "你觉得哪个朋友和你完全相反？", sharePromptLink: "发给对方测一测 →",
      loginTitle: "登录后开盒", loginBody: "奖品会存进你的账户，结账时直接可用。", loginField: "手机号或邮箱",
      loginBtn: "确认登录", loginLater: "稍后再说", loginNote: "演示：未接入真实账号系统，点击确认即视为已登录。", loggedIn: "已登录",
      unavailable: "这个活动暂时无法访问。", reload: "重新加载",
      generic: "这是「{g}」活动的预览，先用通用的开盒页面展示。",
      deco_quiz: "人格", deco_mystery_box: "惊喜", deco_wheel: "转盘", deco_checkin: "签到", deco_calendar: "倒计时",
      deco_box: "盲盒", deco_draw: "抽奖", deco_drop: "{y} 限定", deco_limited: "限时", exclusive: "限时"
    },
    // 西班牙语：测试导购不用（题库只有中英文），只给其他玩法的页面用；缺的键自动回退到英文
    es: {
      rules: "Reglas y probabilidades", how3: "Abre una caja sorpresa",
      prizesTitleGeneric: "Abre una caja sorpresa",
      left: "Quedan <b>{n}</b> / {t}", gone: "Agotado", odds: "{p} de probabilidad por caja",
      chancesDaily: "Te quedan {n} de {t} cajas hoy", chancesEvent: "Te quedan {n} de {t} cajas",
      noneDaily: "No te quedan cajas hoy. Habrá nuevas a medianoche ({tz}).", noneEvent: "Ya abriste todas tus cajas de este evento.",
      openBox: "Abrir una caja sorpresa",
      notStarted: "Empieza {when}", notStartedBody: "Las cajas se abren el {start} ({tz}).",
      ended: "Este evento ha terminado", endedBody: "Gracias por participar.",
      soldOut: "Ya se entregaron todos los premios", soldOutBody: "Puedes seguir jugando, pero las cajas ya no pueden tener premio.",
      tapToOpen: "Toca la caja para abrirla", opening: "Abriendo…", youGot: "Ganaste", howToUse: "Cómo usarlo",
      empty: "Caja vacía", invite: "Invita a un amigo", cardKept: "Gracias por participar.", openAnother: "Abrir otra caja (quedan {n})",
      backTomorrow: "Mañana a medianoche ({tz}) tendrás nuevas cajas.", allUsed: "Esa fue tu última caja de este evento.",
      done: "Listo",
      winCapNote: "Ya ganaste tu premio de este evento, así que las cajas no pueden tener otro. Puedes seguir abriéndolas por diversión.",
      capReached: "Ya ganaste tu premio de este evento. Las cajas extra ahora son solo por diversión.",
      tierGone: "Esta habría sido {prize}, pero se acaban de agotar. Nunca la cambiamos por otro premio.",
      netErr: "Fallo de conexión", netErrBody: "No pudimos confirmar qué pasó. No pierdes nada: si la caja se abrió, el resultado está guardado en tu cuenta. Reintentar nunca gasta una caja extra.",
      serverErr: "Nuestro servidor falló", serverErrBody: "Algo falló de nuestro lado. Reintentar es seguro y nunca gasta una caja extra.",
      retry: "Reintentar", later: "Más tarde", noChancesTitle: "No te quedan cajas",
      pending: "Tu última caja no terminó de abrirse.", pendingBtn: "Ver resultado",
      recovered: "La encontramos. Esta es la caja que abriste antes.",
      preview: "Modo vista previa: los resultados son simulados y no usan stock real.",
      colPrize: "Premio", colOdds: "Probabilidad", colTotal: "Total", colLeft: "Quedan", noPrize: "Sin premio", prizePool: "{total} premios en este evento · quedan {left}",
      perDaily: "por día (se reinicia a medianoche, {tz})", perEvent: "durante todo el evento",
      rule1: "{n} cajas por persona {per}.", ruleWins: "Hasta {w} premio(s) por persona durante todo el evento.", ruleUnlimited: "Sin límite de premios por persona.",
      rule2: "El contenido de cada caja lo decide nuestro servidor con las probabilidades de arriba.",
      rule3: "Cuando un premio se agota, la caja que lo habría tenido sale vacía. Nunca lo cambiamos por otro.",
      rule4: "Compartir es opcional y nunca da cajas extra.", rule5: "Horario del evento: del {start} al {end} ({tz}).",
      myBoxes: "Mis cajas", noneYet: "Aún no has abierto cajas.", won: "Ganado", emptyR: "Vacía",
      copied: "Enlace copiado. ¡Envíaselo a un amigo!",
      footer: "Todas las marcas, productos y premios de esta demo son ficticios.",
      drawNo: "Caja #{n} · decidida por nuestro servidor a las {time}",
      loginTitle: "Inicia sesión para abrir tu caja", loginBody: "Los premios van a tu cuenta y se aplican al pagar.", loginField: "Teléfono o correo",
      loginBtn: "Confirmar", loginLater: "Ahora no", loginNote: "Demo: no está conectado a un sistema de cuentas real. Al confirmar se considera que iniciaste sesión.", loggedIn: "Sesión iniciada",
      unavailable: "Esta actividad no está disponible ahora.", reload: "Recargar",
      generic: "Vista previa de una actividad de tipo {g}, mostrada con la página genérica de cajas.",
      deco_mystery_box: "Sorpresa", deco_wheel: "Gira", deco_checkin: "Check-in", deco_calendar: "Cuenta regresiva",
      deco_box: "Caja sorpresa", deco_draw: "Sorteo", deco_drop: "Edición {y}", deco_limited: "Edición limitada", exclusive: "Exclusivo"
    }
  };

  function t(k, v) {
    // 题库可以用 ui 字段覆盖页面文案（例如 3 Red Flags 题库把“人格卡”换成“red flags”）；转盘 / 签到 / 日历用中性文案
    var ui = (S.bank && S.act && S.act.gameplay === "quiz" && S.bank.ui) || {};
    var G = S.act && STAGED[S.act.gameplay] ? (TG[S.lang] || TG.en) : {};
    var s = (ui[S.lang] && ui[S.lang][k]) || (ui.en && ui.en[k]) || G[k] || (T[S.lang] && T[S.lang][k]) || T.en[k] || k;
    if (v) Object.keys(v).forEach(function (x) { s = s.split("{" + x + "}").join(v[x]); });
    return s;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(html) { var d = document.createElement("div"); d.innerHTML = html; return d; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function newId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function pct(p) { return (Math.round(p * 10000) / 100).toString().replace(/\.0+$/, "") + "%"; }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function key(k) { return "o4:" + (S.act ? S.act.activity_id : "x") + ":" + k; }

  function api(path, body) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 9000);
    var opt = { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, signal: ctrl ? ctrl.signal : undefined };
    if (body) opt.body = JSON.stringify(body);
    return fetch(path, opt).then(function (r) {
      clearTimeout(timer);
      return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
    }, function (e) { clearTimeout(timer); throw e; });
  }
  function track(type) {
    if (!S.act || S.act.preview) return;
    api("/api/events", { activity_id: S.act.activity_id, type: type }).catch(function () {});
  }
  function toast(msg, ms) {
    $toast.textContent = msg; $toast.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { $toast.hidden = true; }, ms || 2600);
  }

  // ------------------------------------------------------------------ data helpers
  function copy(k) {
    var c = S.act.copy || {};
    return (c[S.lang] && c[S.lang][k]) || (c[S.act.default_locale] && c[S.act.default_locale][k]) || "";
  }
  function tierName(tr) {
    var i = tr.i18n || {};
    return (i[S.lang] && i[S.lang].name) || (i[S.act.default_locale] && i[S.act.default_locale].name) || tr.prize_id;
  }
  function tierEmoji(tr) {
    if (tr.display && tr.display.emoji) return tr.display.emoji;
    return { coupon: "🎟️", free_shipping: "📦", points: "⭐", product: "🛍️", gift: "🎁" }[(tr.reward || {}).type] || "🎁";
  }

  // ------------------------------------------------------------------ icons
  // 页面上不再显示 emoji，统一换成一套线描图标（复古版画风：圆头描边，颜色跟 currentColor 走，所有配色都能用）。
  // 活动配置 / 题库里给的 emoji 不改，只在渲染时按意思映射成图标；没映射到的一律用四角星，换别的模板也不会空着。
  var ICONS = {
    spark: "M12 3c.6 5.2 2.8 8.4 9 9-6.2.6-8.4 3.8-9 9-.6-5.2-2.8-8.4-9-9 6.2-.6 8.4-3.8 9-9z",
    gift: "M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C10.5 4.5 6.5 4.5 7.5 7.2 8 8 12 8 12 8zM12 8c1.5-3.5 5.5-3.5 4.5-.8C16 8 12 8 12 8z",
    ticket: "M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14.5 7v2M14.5 11v2M14.5 15v2",
    parcel: "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9M7.5 5.3l9 4.5",
    star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z",
    gem: "M6.5 4h11L21 9l-9 11L3 9zM3 9h18M9.5 4 12 9l2.5-5M12 9v11",
    bag: "M5 8h14l-1 13H6zM9 8V6.5a3 3 0 0 1 6 0V8",
    cart: "M3 4h2.2l2.3 11h10.8L20.5 8H6.2M9 19.5h.01M17 19.5h.01",
    lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5",
    eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
    clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
    hourglass: "M6 3h12M6 21h12M7 3c0 4.5 5 5.5 5 9s-5 4.5-5 9M17 3c0 4.5-5 5.5-5 9s5 4.5 5 9",
    flag: "M5 21V4M5 4h12l-2.5 4L17 12H5",
    mail: "M3 6h18v12H3zM3 6l9 7 9-7",
    refresh: "M19.5 9A8 8 0 0 0 5 7.5M4.5 3.5v4h4M4.5 15A8 8 0 0 0 19 16.5M19.5 20.5v-4h-4",
    question: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5M12 17v.01",
    idcard: "M3 5h18v14H3zM9 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5.5 16c.5-1.8 2-2.8 3.5-2.8s3 1 3.5 2.8M15 9h3.5M15 12h3.5M15 15h2.5",
    jar: "M8 3h8v3H8zM7 6h10a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1z",
    wheel: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
    door: "M6 21V3h12v18M3 21h18M14.5 12v.01",
    alert: "M12 3.5 2.5 20h19zM12 10v4M12 17v.01",
    signal: "M5 12.5a10 10 0 0 1 14 0M8 15.5a5.5 5.5 0 0 1 8 0M12 19v.01M3.5 3.5l17 17",
    shirt: "M8 3 3 6l2 4 3-1v12h8V9l3 1 2-4-5-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z",
    image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9h.01",
    medal: "M8 3l4 7 4-7M12 21a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 14v4",
    crown: "M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z",
    heart: "M12 20s-8-4.6-8-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.8C20 15.4 12 20 12 20z",
    bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
    moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z",
    chart: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6",
    list: "M6 4h12v17H6zM9 2.5h6v3H9zM9 10h6M9 14h6M9 18h4",
    truck: "M2 6h12v10H2zM14 9h4l3 3v4h-7M6.5 18.5h.01M17.5 18.5h.01",
    card: "M3 6h18v12H3zM3 10h18M7 15h4",
    tag: "M3 12V4h8l10 10-8 8zM7.5 8h.01",
    chat: "M4 5h16v11H9l-5 4z",
    camera: "M3 8h4l2-3h6l2 3h4v12H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 12h.01",
    smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5c1.8 2 5.2 2 7 0M9 9.5v.01M15 9.5v.01"
  };
  // emoji → 图标名（按意思分组；同一组的 emoji 共用一个图标）。新题库里没列到的 emoji 会落到四角星
  var EMOJI_ICON = (function () {
    var groups = {
      gift: "🎁", ticket: "🎟", parcel: "📦", star: "⭐", gem: "💎", bag: "🛍", cart: "🛒", lock: "🔐🔒", eye: "👀",
      clock: "⏰🕛", hourglass: "⏳", flag: "🏁🚩", mail: "📭📬", refresh: "🔄🔁", question: "🤔🧐", idcard: "🪪", jar: "🫙",
      wheel: "🎡", calendar: "🗓📅", door: "🚪", alert: "🤧", signal: "📡", shirt: "👕🧥🧦", image: "🖼", medal: "🏅🏆",
      crown: "👑", heart: "💖💞❤🎀", bolt: "⚡", moon: "🌙😴", chart: "📊🧮", list: "📋🗂📎", truck: "🚚", card: "💳",
      tag: "🏷", chat: "💬📣", camera: "📸", link: "🔗", target: "🎯", spark: "✨🌟🌈🎉",
      smile: "🙂😇🤫👯🤝🥷🦉🧠🏃👌🖤"
    }, m = {};
    Object.keys(groups).forEach(function (k) { Array.from(groups[k]).forEach(function (e) { m[e] = k; }); });
    return m;
  })();
  // icon(name)：返回内联 SVG 字符串，aria-hidden（旁边的文字照常给读屏用）；extra 是额外的 svg 属性（转盘里定位用）
  function icon(name, extra) {
    return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"' + (extra || "") + '><path d="' + (ICONS[name] || ICONS.spark) + '"/></svg>';
  }
  function iconName(emoji) { return EMOJI_ICON[String(emoji || "").replace(/[️‍]/g, "")] || "spark"; }
  function iconFor(emoji, extra) { return icon(iconName(emoji), extra); }
  function tierIcon(tr) { return iconFor(tierEmoji(tr)); }
  function noPrizeText() {
    var n = (S.act.no_prize || {}).i18n || {};
    return (n[S.lang] && n[S.lang].text) || (n[S.act.default_locale] && n[S.act.default_locale].text) || t("cardKept");
  }
  function isQuiz() { return S.act.gameplay === "quiz" && S.bank; }
  function tz() { return (S.act.time_window || {}).timezone || ""; }
  // 日期、月份等用浏览器的本地化格式
  var INTL = { zh: "zh-CN", en: "en-US", es: "es-ES" };
  function intlLocale() { return INTL[S.lang] || "en-US"; }
  // 活动节点名：配置里只有中文和英文，西班牙语页面用这里的译名，没有译名的用英文名
  var EVENT_ES = { "New Year Countdown": "Cuenta regresiva de Año Nuevo", "Year-End Sale": "Rebajas de fin de año", "Anniversary Sale": "Aniversario",
    "Member Day": "Día de miembros", "Back to School": "Regreso a clases", "Mid-Year Clearance": "Liquidación de mitad de año" };
  function eventName(zhOk) {
    var m = S.act.meta || {};
    if (zhOk && S.lang === "zh" && m.event) return m.event;
    if (S.lang === "es" && m.event_en) return EVENT_ES[m.event_en] || m.event_en;
    return m.event_en || "";
  }
  // 给人看的时区名：中文用浏览器自带的本地化名称（如「北美东部时间」），英文和不支持时显示原始值；只用于文案，不参与计算
  function tzLabel() {
    if (S.lang === "en" || !tz()) return tz();
    try { var p = new Intl.DateTimeFormat(intlLocale(), { timeZone: tz(), timeZoneName: "longGeneric" }).formatToParts(new Date()); for (var i = 0; i < p.length; i++) if (p[i].type === "timeZoneName") return p[i].value; } catch (e) {}
    return tz();
  }
  function fmtTime(iso) {
    try {
      return new Date(iso).toLocaleString(intlLocale(), { timeZone: tz() || undefined, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return iso; }
  }
  function remaining() {
    if (S.act.preview) return S.previewLeft;
    return S.me ? S.me.remaining_chances : S.act.limits.per_user_draws;
  }
  function winsCapped() {
    var cap = S.act.limits.per_user_wins;
    var wins = S.act.preview ? S.previewWins : (S.me ? S.me.wins : 0);
    return cap !== null && cap !== undefined && wins >= cap;
  }
  function questions() {
    var n = (S.act.gameplay_rules || {}).quiz_questions || 6;
    return S.bank.questions.slice(0, Math.max(1, Math.min(n, S.bank.questions.length)));
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    var uid = store("o4:uid");
    if (!uid) { uid = "u_" + newId(); store("o4:uid", uid); }
    S.uid = uid;
    var q = S.draft ? "draft=" + encodeURIComponent(S.draft) : (S.aid ? "activity_id=" + encodeURIComponent(S.aid) : "");
    api("/api/public/activity" + (q ? "?" + q : "")).then(function (r) {
      if (r.status !== 200) throw new Error("no activity");
      S.act = r.data;
      applyTheme();
      var langs = Object.keys(T);
      var want = Q.get("lang") || store("o4:lang") || S.act.default_locale;
      if (S.act.gameplay === "quiz") {
        S.lang = langs.indexOf(want) >= 0 && (S.act.locales.indexOf(want) >= 0 || want === "en") ? want : (S.act.locales.indexOf("zh") >= 0 && want === "zh" ? "zh" : "en");
      } else {
        // 其他玩法：只用活动自己的语言，整页（文案 + 页面自带文字）同一种语言；之前存的语言偏好不适用时改用活动默认语言
        var has = function (l) { return langs.indexOf(l) >= 0 && S.act.locales.some(function (x) { return x.split("-")[0] === l; }); };
        var dl = String(S.act.default_locale || "").split("-")[0];
        want = String(want || "").split("-")[0];
        S.lang = has(want) ? want : has(dl) ? dl : (S.act.locales.map(function (x) { return x.split("-")[0]; }).filter(has)[0] || "en");
      }
      if (S.act.preview) S.previewLeft = S.act.limits.per_user_draws;
      var jobs = [refreshMe(), loadCheckin()];
      if (S.act.gameplay === "quiz") {
        jobs.push(api("/api/content/" + ((S.act.gameplay_rules || {}).quiz_bank || "bf_persona_v1")).then(function (b) { if (b.status === 200) S.bank = b.data; }));
        jobs.push(api("/api/public/persona_stats?activity_id=" + encodeURIComponent(S.act.activity_id)).then(function (p) { S.pstats = p.data || {}; }, function () {}));
      }
      return Promise.all(jobs);
    }).then(function () {
      var saved = store(key("persona"));
      if (saved && S.bank && S.bank.personas[saved.key]) S.persona = saved;
      syncRelation();
      track("view");
      renderHome();
      if (S.demo) renderDemo();
    }).catch(function () {
      $app.innerHTML = '<div class="card center" style="margin-top:30vh"><p>' + esc(t("unavailable")) + '</p><button class="cta" onclick="location.reload()">' + esc(t("reload")) + "</button></div>";
    });
  }
  function refreshMe() {
    if (!S.act || S.act.preview) return Promise.resolve();
    return api("/api/me?activity_id=" + encodeURIComponent(S.act.activity_id) + "&user_id=" + encodeURIComponent(S.uid)).then(function (r) {
      if (r.status === 200) S.me = r.data;
    }, function () {});
  }
  function refreshAct() {
    if (!S.act || S.act.preview) return Promise.resolve();
    return api("/api/public/activity?activity_id=" + encodeURIComponent(S.act.activity_id)).then(function (r) {
      if (r.status === 200) S.act = r.data;
    }, function () {});
  }
  function applyTheme() {
    var th = S.act.theme || {}, r = document.documentElement.style;
    if (th.primary) r.setProperty("--primary", th.primary);
    if (th.secondary) r.setProperty("--secondary", th.secondary);
    if (th.background) r.setProperty("--bg", th.background);
    if (th.text) r.setProperty("--text", th.text);
    document.title = copy("title") || (S.act.gameplay === "quiz" ? "Mystery box" : t("deco_box"));
  }
  function setDir() {
    var rtl = S.act.theme && S.act.theme.rtl && ["ar", "he", "fa", "ur"].indexOf(S.lang.split("-")[0]) >= 0;
    document.documentElement.setAttribute("dir", rtl ? "rtl" : "ltr");
    document.documentElement.setAttribute("lang", S.lang);
  }

  // ------------------------------------------------------------------ shared bits
  function topbar() {
    var ev = eventName() || (S.act.gameplay === "quiz" ? "Mystery box" : t("deco_box"));
    var hasZh = S.act.locales.indexOf("zh") >= 0;
    return '<div class="topbar"><button type="button" class="chip dark home-link" data-act="home">' + esc(ev) + "</button><div class=\"top-actions\">" +
      (store("o4:login") ? '<span class="chip login-chip">✓ ' + esc(t("loggedIn")) + "</span>" : "") +
      (hasZh ? '<button class="iconbtn" data-act="lang" aria-label="Switch language">' + (S.lang === "zh" ? "EN" : "中") + "</button>" : "") +
      '<button class="iconbtn" data-act="rules" aria-label="' + esc(t("rules")) + '">ⓘ</button></div></div>';
  }
  // 首页四周若隐若现的装饰小字：全部取自活动配置（活动名 / 站点 / 日期 / 时区 / 玩法），换活动自动跟着变；纯展示，不响应点击
  function decoText() {
    var a = S.act, tw = a.time_window || {}, meta = a.meta || {};
    var ev = eventName(true);
    var md = function (iso) {
      try {
        var p = {};
        new Intl.DateTimeFormat("en-US", { timeZone: tz() || undefined, month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
        return p.month + "." + p.day;
      } catch (e) { return ""; }
    };
    var year = (tw.start || "").slice(0, 4);
    var side = function (k) { var l = t(k); return "(" + esc(l === k ? a.gameplay : l) + ")"; };
    return '<div class="deco" aria-hidden="true">' +
      '<div class="deco-top"><span>' + esc(ev) + "</span><span>" + esc(a.region || "") + "</span><span>" + esc(year) + "</span></div>" +
      '<div class="deco-left">' + side("deco_" + a.gameplay) + "</div>" +
      '<div class="deco-right">' + side(STAGED[a.gameplay] ? "deco_draw" : "deco_box") + "</div>" +
      '<div class="deco-bl">' + esc(tw.start ? md(tw.start) + " — " + md(tw.end) : "") + "<br>" + esc(tz().split("/").join(" / ")) + "</div>" +
      '<div class="deco-br">' + esc(t("deco_drop", { y: year })) + "<br>" + esc(t("deco_limited")) + "</div></div>";
  }
  function chancesLine() {
    var n = remaining(), total = S.act.limits.per_user_draws + (S.me && S.me.bonus_granted ? Object.values(S.me.bonus_granted).reduce(function (a, b) { return a + b; }, 0) : 0);
    var daily = S.act.limits.reset_period === "daily";
    if (n <= 0) return '<p class="chances">' + esc(daily ? t("noneDaily", { tz: tzLabel() }) : t("noneEvent")) + "</p>";
    var dots = "";
    for (var i = 0; i < total; i++) dots += '<span class="dot' + (i < total - n ? " used" : "") + '"></span>';
    return '<p class="chances">' + dots + "&nbsp; " + handMark(esc(t(daily ? "chancesDaily" : "chancesEvent", { n: n, t: total }))) + "</p>";
  }
  function statusBanner() {
    var a = S.act;
    if (a.preview) return '<div class="banner preview"><span class="emo">' + icon("eye") + '</span><div>' + esc(t("preview")) +
      (a.gameplay !== "quiz" && a.gameplay !== "mystery_box" && !hasStage() ? "<br>" + esc(t("generic", { g: a.gameplay })) : "") + "</div></div>";
    if (a.status === "not_started") {
      var ms = new Date(a.time_window.start) - new Date(), d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5);
      var when = S.lang === "zh" ? (d > 0 ? d + " 天 " : "") + h + " 小时后" : (S.lang === "es" ? "en " : "in ") + (d > 0 ? d + "d " : "") + h + "h";
      return '<div class="banner info"><span class="emo">' + icon("clock") + '</span><div><b>' + esc(t("notStarted", { when: when })) + "</b>" +
        esc(t("notStartedBody", { start: fmtTime(a.time_window.start), tz: tzLabel() })) + "</div></div>";
    }
    if (a.status === "ended") return '<div class="banner stop"><span class="emo">' + icon("flag") + '</span><div><b>' + esc(t("ended")) + "</b>" + esc(t("endedBody")) + "</div></div>";
    if (a.sold_out) return '<div class="banner warn"><span class="emo">' + icon("mail") + '</span><div><b>' + esc(t("soldOut")) + "</b>" + esc(t("soldOutBody")) + "</div></div>";
    return "";
  }
  // 纯展示：把已转义文案里的数字 / 金额 / 百分比包成 <mark class="hand-mark">，CSS 画手绘圈或荧光笔。
  // 必须传入 esc() 之后的 HTML；&amp; &#39; 这类实体原样跳过，不会被拆开
  function handMark(html) {
    return html.replace(/&[#\w]+;|[$€£¥]?\d+(?:[.,]\d+)*\+?%?/g, function (m) { return m.charAt(0) === "&" ? m : '<mark class="hand-mark">' + m + "</mark>"; });
  }
  // 各档剩余名额：服务器按 总量 − 已发放 返回 remaining，每次抽奖后 refreshAct 重新拉取；预览模式在本地模拟扣减
  function tierLeft(tr) { return tr.remaining == null ? (tr.stock_total || 0) : tr.remaining; }
  function leftHTML(tr) { return t("left", { n: tierLeft(tr).toLocaleString(), t: (tr.stock_total || 0).toLocaleString() }); }
  function prizeList() {
    var rows = S.act.tiers.map(function (tr) {
      // 首页奖品列表公示每档概率和剩余名额
      var gone = tierLeft(tr) <= 0;
      return '<div class="prize' + (gone ? " gone" : "") + '"><div class="pe">' + tierIcon(tr) + '</div><div><div class="pn">' + handMark(esc(tierName(tr))) +
        (gone ? '<span class="tag">' + esc(t("gone")) + "</span>" : "") + '</div><div class="ps">' + esc(t("odds", { p: pct(tr.probability) })) + " · " + leftHTML(tr) +
        "</div></div></div>";
    }).join("");
    return '<div class="card"><h2>' + esc(isQuiz() ? t("prizesTitle") : S.act.gameplay === "wheel" ? t("wheelPrizes") : hasStage() ? t("stagePrizes") : t("prizesTitleGeneric")) + "</h2>" + rows +
      '<p class="fineprint">' + esc(copy("rules")) + ' <button class="linkish" data-act="rules" style="text-decoration:underline;font-weight:700">' + esc(t("rules")) + "</button></p></div>";
  }
  function pendingBanner() {
    if (S.act.preview || !store(key("pending"))) return "";
    return '<div class="banner warn"><span class="emo">' + icon("refresh") + '</span><div><b>' + esc(t("pending")) + '</b><button class="btn2" style="margin-top:8px" data-act="resume">' + esc(t("pendingBtn")) + "</button></div></div>";
  }
  function bind(root) {
    root.querySelectorAll("[data-act]").forEach(function (b) {
      b.addEventListener("click", function (e) { e.preventDefault(); actions[b.getAttribute("data-act")](b); });
    });
  }

  // ------------------------------------------------------------------ screens
  function renderHome() {
    setDir();
    var a = S.act, open = a.status === "open" || a.preview;
    var friend = "";
    if (S.ref && S.bank && S.bank.personas[S.ref]) {
      var fp = S.bank.personas[S.ref];
      friend = '<div class="friend"><span class="emo">' + iconFor(fp.emoji) + "</span><div>" + esc(t(S.bank.relations && !S.persona ? "friendRel" : "friend", { name: fp.name[S.lang] || fp.name.en })) + "</div></div>";
    }
    var cta;
    if (isQuiz()) {
      cta = S.persona ? '<button class="cta" data-act="card">' + esc(t("seeCard")) + "</button>" +
        '<button class="ghost" data-act="start">' + esc(t("retake")) + "</button>"
        : '<button class="cta" data-act="start"' + (a.status === "ended" || a.status === "not_started" ? " disabled" : "") + ">" + esc(copy("cta") || t("start")) + " →</button>";
    } else if (hasStage()) {
      cta = "";
    } else {
      cta = '<button class="cta" data-act="box"' + (!open || remaining() <= 0 ? " disabled" : "") + ">" + icon("gift") + " " + esc(copy("cta") || t("openBox")) + "</button>";
    }
    var html = decoText() + topbar() + statusBanner() + pendingBanner() + friend + (S.relation ? relationHTML() : "") +
      '<div class="hero"><span class="badge">' + esc((eventName() ? eventName() + " · " : "") + t("exclusive")) + "</span>" +
      "<h1>" + esc(copy("title")) + "</h1><p>" + handMark(esc(copy("subtitle"))) + "</p></div>" +
      (isQuiz() ? '<div class="steps"><div class="step"><span class="n">' + icon("question") + '</span>' + esc(t("how1")) + '</div><div class="step"><span class="n">' + icon("idcard") + '</span>' +
        esc(t("how2")) + '</div><div class="step"><span class="n">' + icon("gift") + '</span>' + esc(t("how3")) + "</div></div>" : "") +
      (hasStage() ? stageHTML() + prizeList() : prizeList() + cta + (open ? chancesLine() : "")) + '<p class="footer">' + esc(t("footer")) + "</p>";
    $app.innerHTML = html;
    bind($app);
    if (hasStage()) stageBind();
  }

  var FEEDBACK_MS = 1250;   // 选完答案后评语停留多久再跳下一题（毫秒）
  function renderQuiz(i) {
    var qs = questions(), q = qs[i];
    var html = topbar() + '<div class="qhead"><div class="progress"><i style="width:' + (i / qs.length * 100) + '%"></i></div><span class="qcount">' +
      (i + 1) + " / " + qs.length + '</span></div><div class="qemoji">' + iconFor(q.emoji) + '</div><p class="qtext">' + esc(q.text[S.lang] || q.text.en) + "</p>" +
      q.options.map(function (o, k) {
        return '<button class="opt" data-k="' + k + '"><span class="oe">' + iconFor(o.emoji) + "</span><span>" + esc(o.text[S.lang] || o.text.en) + "</span></button>";
      }).join("") + '<div class="reaction" id="reaction"></div>';
    $app.innerHTML = html;
    bind($app);
    var locked = false;
    $app.querySelectorAll(".opt").forEach(function (b) {
      b.addEventListener("click", function () {
        if (locked) return;
        locked = true;
        var k = +b.getAttribute("data-k");
        S.answers[i] = k;
        $app.querySelectorAll(".opt").forEach(function (x) { x.classList.add(x === b ? "picked" : "dim"); });
        var r = q.options[k].reaction;
        document.getElementById("reaction").textContent = r[S.lang] || r.en;
        $app.querySelector(".progress > i").style.width = ((i + 1) / qs.length * 100) + "%";
        setTimeout(function () { if (i + 1 < qs.length) renderQuiz(i + 1); else finishQuiz(); }, FEEDBACK_MS);
      });
    });
  }

  // 题库包的维度与能力条都从题库 JSON 读取（dimensions[d].codes = [负向代码, 正向代码]，attributes = 能力条定义），
  // 换一个题库包（如 4 维 16 型）不需要改这里。旧题库缺这些字段时用下面的默认值，行为与原来一致。
  var V1_CODES = { pace: ["plan", "dash"], wallet: ["deal", "treat"], vibe: ["classic", "trend"] };
  var V1_ATTRS = [{ key: "speed", label: "a_speed", weights: { pace: 1 } }, { key: "deal", label: "a_deal", weights: { wallet: -1 } },
    { key: "trend", label: "a_trend", weights: { vibe: 1 } }, { key: "disc", label: "a_disc", weights: { pace: -0.5, wallet: -0.5 } }];
  function bankDims() { return Object.keys(S.bank.dimensions || V1_CODES); }
  function bankAttrs() { return S.bank.attributes || V1_ATTRS; }
  function attrLabel(a) { return typeof a.label === "string" ? t(a.label) : (a.label[S.lang] || a.label.en); }

  function computePersona() {
    var qs = questions(), dims = bankDims(), s = {}, max = {}, last = {};
    dims.forEach(function (d) { s[d] = 0; max[d] = 0; last[d] = 0; });
    qs.forEach(function (q, i) {
      var o = q.options[S.answers[i] || 0];
      Object.keys(o.scores).forEach(function (d) { s[d] += o.scores[d]; if (o.scores[d]) last[d] = o.scores[d]; });
      Object.keys(q.options[0].scores).forEach(function (d) { max[d] += Math.abs(q.options[0].scores[d]); });
    });
    var code = dims.map(function (d) {
      var def = (S.bank.dimensions || {})[d] || {}, codes = def.codes || V1_CODES[d];
      var tie = def.codes ? def.tie : (d === "pace" ? "last" : undefined);   // 旧题库：沿用原来"节奏平分看最后一次作答"的规则
      var pos = s[d] > 0 || (s[d] === 0 && tie === "last" && last[d] > 0);   // 平分时：tie 为 "last" 看最后一次作答，否则取负向
      return codes[pos ? 1 : 0];
    });
    var k = Object.keys(S.bank.personas).filter(function (x) { return S.bank.personas[x].code.join() === code.join(); })[0];
    function n(v, m) { return m ? v / m : 0; }
    function clamp(v) { return Math.round(Math.max(8, Math.min(98, v))); }
    var attrs = {};
    bankAttrs().forEach(function (a) {
      var sum = 0;
      Object.keys(a.weights).forEach(function (d) { sum += a.weights[d] * n(s[d] || 0, max[d] || 0); });
      attrs[a.key] = clamp(50 + sum * 46);
    });
    return { key: k, attrs: attrs, at: Date.now() };
  }

  function attrBars(pv) {
    var a = (pv || S.persona).attrs;
    return bankAttrs().map(function (d) { return [attrLabel(d), a[d.key]]; });
  }

  // ------------------------------------------------------------------ duo cards（关系卡）
  // 关系 = 两人在每个维度上"同 S / 异 D"的组合，查题库里的 relations 表。纯前端、只存本机，与开盒和中奖无关。
  function selfTag() { return (S.uid || "").slice(2, 8); }
  function relationKey(a, b) {
    var pa = S.bank.personas[a], pb = S.bank.personas[b];
    if (!pa || !pb || !S.bank.relations) return null;
    var k = pa.code.map(function (c, i) { return c === pb.code[i] ? "S" : "D"; }).join("");
    return S.bank.relations[k] ? k : null;
  }
  function relAlbum() { return store(key("relations")) || []; }
  function albumFull() { return !!(S.bank && S.bank.relations) && relAlbum().length >= Object.keys(S.bank.relations).length; }
  function syncRelation() {
    S.relation = null;
    if (!S.persona || !S.ref || !S.bank || (S.refBy && S.refBy === selfTag())) return;   // 自己点开自己的链接不算
    var k = relationKey(S.persona.key, S.ref);
    if (!k) return;                                                                      // 链接里的人格无效：当普通链接
    S.relation = { key: k, ref: S.ref };
    var album = relAlbum();
    if (album.indexOf(k) < 0) { album.push(k); store(key("relations"), album); track("relation"); }
  }
  function relationHTML() {
    if (!S.bank || !S.bank.relations) return "";
    if (!S.relation) return '<p class="muted center">' + esc(t("relHint")) + "</p>";
    var r = S.bank.relations[S.relation.key], fp = S.bank.personas[S.relation.ref], L = S.lang;
    return '<div class="duo"><div class="duo-emoji">' + iconFor(r.emoji) + '</div><div class="duo-body"><small>' + esc(t("relWith", { name: fp.name[L] || fp.name.en })) + "</small><h3>" + esc(r.name[L] || r.name.en) + "</h3><p>" + esc(r.line[L] || r.line.en) +
      '</p><button class="btn2" data-act="shareRel">↗ ' + esc(t("relSendBack")) + "</button></div></div>";
  }
  // 集邮册的一格：收集到的是按钮（点开看卡），没收集的是不能点的空位
  function albumSlot(got, act, k, name, emoji) {
    return got ? '<button type="button" data-act="' + act + '" data-k="' + esc(k) + '" title="' + esc(name) + '" aria-label="' + esc(name) + '">' + iconFor(emoji) + "</button>"
      : '<span class="locked" title="' + esc(name) + '" aria-disabled="true">' + iconFor(emoji) + "</span>";
  }
  function relAlbumHTML() {
    if (!S.bank || !S.bank.relations) return "";
    var album = relAlbum(), keys = Object.keys(S.bank.relations);
    return '<p class="muted center" style="margin-top:14px">' + esc(t("relAlbum", { n: album.length, t: keys.length })) + '</p><div class="collection">' +
      keys.map(function (k) { var r = S.bank.relations[k]; return albumSlot(album.indexOf(k) >= 0, "viewDuo", k, r.name[S.lang] || r.name.en, r.emoji); }).join("") +
      "</div>" + (albumFull() ? '<p class="center" style="font-weight:800">' + icon("medal") + " " + esc(t("relFull")) + "</p>" : "");
  }

  function finishQuiz() {
    $app.innerHTML = topbar() + '<div class="computing"><span class="big">' + icon("bag") + '</span><p>' + esc(t("computing")) + "</p></div>";
    bind($app);
    track("quiz_done");
    setTimeout(function () {
      S.persona = computePersona();
      store(key("persona"), S.persona);
      syncRelation();
      var col = store("o4:collection") || [];
      if (col.indexOf(S.persona.key) < 0) col.push(S.persona.key);
      store("o4:collection", col);
      track("persona:" + S.persona.key);
      S.pstats[S.persona.key] = (S.pstats[S.persona.key] || 0) + 1;
      renderCard();
    }, 1300);
  }

  function rarityText(k) {
    var total = Object.keys(S.pstats).reduce(function (a, x) { return a + S.pstats[x]; }, 0);
    if (total < 20) return t("rarityNew", { t: Object.keys(S.bank.personas).length });
    return t("rarity", { p: Math.max(1, Math.round((S.pstats[k] || 0) / total * 100)) });
  }

  // 人格卡底色：从 CSS 变量 --card-N-a / --card-N-b 里按人格 id 的哈希固定取一组（同一人格永远同色，分享出去也一致）；取不到时退回题库里的颜色
  function cardTone(key, p) {
    var cs = getComputedStyle(document.documentElement), n = parseInt(cs.getPropertyValue("--card-tones"), 10) || 0, h = 2166136261;
    for (var i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;   // FNV-1a，分布比较均匀
    var a = n ? cs.getPropertyValue("--card-" + (h % n + 1) + "-a").trim() : "", b = n ? cs.getPropertyValue("--card-" + (h % n + 1) + "-b").trim() : "";
    return a && b ? [a, b] : p.color;
  }
  // pv = 要显示的人格 { key, attrs }，默认是自己的结果；从集邮册点开别的人格时没有能力值，就不画能力条
  function cardHTML(pv) {
    pv = pv || S.persona;
    var p = S.bank.personas[pv.key], L = S.lang;
    var bars = (pv.attrs ? attrBars(pv) : []).map(function (x) {
      return '<div class="attr"><span>' + esc(x[0]) + '</span><span class="track"><i style="width:' + x[1] + '%"></i></span><span>' + x[1] + "</span></div>";
    }).join("");
    return '<div class="pcard' + (albumFull() ? " gold" : "") + '" style="background:linear-gradient(135deg,' + cardTone(pv.key, p).join(",") + ')"><div class="you">' + esc(t("you")) +
      '</div><div class="pemoji">' + iconFor(p.emoji) + "</div><h2>" + esc(p.name[L] || p.name.en) + '</h2><span class="rar">' + esc(rarityText(pv.key)) +
      '</span>' + flagsHTML(p) + '<p class="praise">“' + esc(p.praise[L] || p.praise.en) + '”</p><div class="attrs">' + bars + '</div><div class="roast"><small>' + esc(t("roastLabel")) +
      "</small>" + esc(p.roast[L] || p.roast.en) + '</div><div class="item"><div class="thumb">' + itemThumb(p.item) + '</div><div><div class="muted" style="font-size:11.5px;font-weight:800;text-transform:uppercase">' +
      esc(t("item")) + '</div><div class="iname">' + itemName(p.item) + '</div><div class="iprice">$' + usd(p.item.price_usd) +
      (p.item.orig_usd > p.item.price_usd ? "<s>$" + usd(p.item.orig_usd) + "</s>" : "") + (itemUrl(p.item) ? "" : " · " + esc(t("fictional"))) + "</div></div></div></div>";
  }
  // 题库设置 result_flags 时，把结果对应的每个维度端点列成 🚩（3 Red Flags 玩法）
  function flagsHTML(p) {
    if (!S.bank.result_flags) return "";
    var dims = bankDims(), L = S.lang;
    var items = dims.map(function (d, i) {
      var def = S.bank.dimensions[d], idx = (def.codes || []).indexOf(p.code[i]);
      var names = def[L] || def.en;
      return idx < 0 ? "" : '<li>' + icon("flag") + " " + esc(names[idx]) + "</li>";
    }).join("");
    return '<div class="flags"><small>' + esc(t("flagsLabel")) + '</small><ul>' + items + "</ul></div>";
  }
  // 商品可选 url 字段：有链接时商品名可点击，新标签页打开商品详情（只接受 https 链接）
  function usd(v) { return Number(v).toFixed(2); }
  function itemUrl(item) { return item && typeof item.url === "string" && /^https:\/\//.test(item.url) ? item.url : ""; }
  // 商品可选 image 字段：站内图片路径（/static/...）；没有时显示通用图标 👕
  function itemThumb(item) {
    var img = item && typeof item.image === "string" && /^\/static\//.test(item.image) ? item.image : "";
    return img ? '<img src="' + esc(img) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block">' : icon("shirt");
  }
  function itemName(item) {
    var name = esc(item.name[S.lang] || item.name.en), url = itemUrl(item);
    return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">' + name + " ↗</a>" : name;
  }

  function renderCard() {
    setDir();
    var col = store("o4:collection") || [];
    var open = S.act.status === "open" || S.act.preview;
    var n = remaining();
    var boxBtn = '<button class="cta" data-act="box"' + (!open || n <= 0 ? " disabled" : "") + ">" + icon("gift") + " " + esc(t("openBox")) + "</button>";
    var html = topbar() + statusBanner() + pendingBanner() + cardHTML() + relationHTML() + boxBtn + (open ? chancesLine() : "") +
      (winsCapped() && open && n > 0 ? '<p class="muted center">' + esc(t("winCapNote")) + "</p>" : "") +
      '<div class="row" style="margin-top:12px"><button class="btn2" data-act="poster">' + icon("image") + " " + esc(t("savePoster")) + '</button><button class="btn2" data-act="share">↗ ' +
      esc(t("share")) + '</button><button class="btn2" data-act="start">↻ ' + esc(t("retake")) + "</button></div>" +
      '<p class="muted center" style="margin-top:18px">' + esc(t("collection", { n: col.length, t: Object.keys(S.bank.personas).length })) + '</p><div class="collection">' +
      Object.keys(S.bank.personas).map(function (k) { return albumSlot(col.indexOf(k) >= 0, "viewPersona", k, S.bank.personas[k].name[S.lang] || S.bank.personas[k].name.en || "", S.bank.personas[k].emoji); }).join("") +
      "</div>" + relAlbumHTML() + '<p class="muted center">' + esc(t("sharePrompt")) + ' <a class="linkish" data-act="share" href="' + esc(shareUrl()) +
      '" style="color:inherit;text-decoration:underline;font-weight:700">' + esc(t("sharePromptLink")) + '</a></p><p class="footer">' + esc(t("footer")) + "</p>";
    $app.innerHTML = html;
    bind($app);
    track("result_view");
  }

  // ------------------------------------------------------------------ mystery box
  function showModal(html) {
    $modal.innerHTML = '<div class="mbox" role="dialog" aria-modal="true">' + html + "</div>";
    $modal.hidden = false;
    bind($modal);
  }
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ""; }

  // 登录：纯前端演示，不连任何账号系统、不发给服务器；抽奖仍用匿名 S.uid
  function showLogin() {
    showModal('<button class="close" data-act="closeModal" aria-label="close">✕</button><div class="giftbox">' + icon("lock") + '</div><h3>' + esc(t("loginTitle")) + "</h3><p>" +
      esc(t("loginBody")) + '</p><input class="login" id="loginId" type="text" autocomplete="off" placeholder="' + esc(t("loginField")) + '">' +
      '<button class="cta" data-act="loginConfirm">' + esc(t("loginBtn")) + '</button><button class="ghost" data-act="closeModal">' + esc(t("loginLater")) +
      '</button><p class="muted" style="font-size:12px">' + esc(t("loginNote")) + "</p>");
  }
  function loginConfirm() {
    var inp = document.getElementById("loginId"), name = inp && inp.value.trim();
    store("o4:login", { name: name || "demo", at: new Date().toISOString() });
    toast(t("loggedIn"));
    var next = S.afterLogin || openBoxModal;
    S.afterLogin = null;
    closeModal();
    if (hasStage()) { renderAfter(); setTimeout(next, 60); } else next();
  }
  // 每种玩法参与前都要先登录（演示登录）；登录后接着做刚才那一步
  function needLogin(next) {
    if (store("o4:login")) return false;
    S.afterLogin = next; showLogin(); return true;
  }

  function openBoxModal() {
    if (S.busy) return;
    if (needLogin(openBoxModal)) return;
    var n = remaining();
    if (n <= 0) return showNoChances();
    showModal('<button class="close" data-act="closeModal" aria-label="close">✕</button><p class="muted">' + esc(t("tapToOpen")) + '</p><button class="giftbox" id="gift" aria-label="' +
      esc(t("openBox")) + '">' + icon("gift") + "</button>" + (winsCapped() ? '<p class="muted">' + esc(t("winCapNote")) + "</p>" : "") +
      '<button class="cta" id="openbtn">' + esc(t("openBox")) + "</button>");
    document.getElementById("gift").addEventListener("click", doDraw);
    document.getElementById("openbtn").addEventListener("click", doDraw);
  }

  function simulateDraw() {
    if (S.previewLeft <= 0) return Promise.resolve({ status: 429, data: { error: "no_chances_left", remaining_chances: 0 } });
    S.previewLeft -= 1;
    var r = Math.random(), acc = 0, hit = null;
    for (var i = 0; i < S.act.tiers.length; i++) { acc += S.act.tiers[i].probability; if (r < acc) { hit = S.act.tiers[i]; break; } }
    var cap = S.act.limits.per_user_wins;
    if (hit && cap !== null && S.previewWins >= cap) hit = null;
    if (hit && tierLeft(hit) <= 0) hit = null;   // 和服务器一样：该档发完就算未中奖，不换档
    if (hit) { S.previewWins += 1; hit.remaining = tierLeft(hit) - 1; }
    return Promise.resolve({ status: 200, data: { prize_id: hit ? hit.prize_id : null, remaining_chances: S.previewLeft, draw_no: S.act.limits.per_user_draws - S.previewLeft } });
  }

  function doDraw(h) {
    if (S.busy) return;
    h = h && h.land ? h : null;   // 舞台玩法传入 start/land/abort；盲盒沿用原来的开盒动画
    S.busy = true;
    if (h) h.start();
    else {
      var gift = document.getElementById("gift"), btn = document.getElementById("openbtn");
      if (gift) { gift.classList.add("shake"); gift.disabled = true; }
      if (btn) { btn.disabled = true; btn.textContent = t("opening"); }
    }
    var rid = store(key("pending"));
    if (!rid && !S.act.preview) { rid = newId(); store(key("pending"), rid); }
    var req;
    if (S.act.preview) req = simulateDraw();
    else if (S.failNext) {
      S.failNext = false; updateDemo();
      req = api("/api/draw", { user_id: S.uid, activity_id: S.act.activity_id, request_id: rid }).then(function () { throw new Error("simulated: response lost"); });
    }
    else req = api("/api/draw", { user_id: S.uid, activity_id: S.act.activity_id, request_id: rid });
    Promise.all([req, wait(h ? 250 : 1100)]).then(function (res) {
      var r = res[0];
      if (r.status >= 500) { S.busy = false; if (h) h.abort(); return showError(true); }
      if (!S.act.preview) store(key("pending"), null);
      var show = r.status === 200 && h ? h.land(r.data) : Promise.resolve();
      return Promise.all([refreshMe(), refreshAct(), show]).then(function () {
        S.busy = false;
        if (r.status === 200) showResult(r.data);
        else if (r.status === 429) showNoChances();
        else if (r.status === 403) { closeModal(); if (h) loadCheckin().then(renderAfter); else renderAfter(); }
        else showError(false);
      });
    }, function () { S.busy = false; if (h) h.abort(); showError(false); });
  }

  function confetti() {
    var c = document.createElement("div"), colors = ["#E4572E", "#F2C94C", "#3E8E7E", "#8E2DE2", "#2193B0", "#111"];
    c.className = "confetti";
    for (var i = 0; i < 70; i++) {
      var p = document.createElement("i");
      p.style.left = Math.random() * 100 + "vw";
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (1.6 + Math.random() * 1.6) + "s";
      p.style.animationDelay = Math.random() * .4 + "s";
      c.appendChild(p);
    }
    document.body.appendChild(c);
    setTimeout(function () { c.remove(); }, 3800);
  }

  function nextStepHTML(n) {
    var daily = S.act.limits.reset_period === "daily";
    if (n > 0) return '<button class="cta" data-act="again">' + (hasStage() ? "↻ " : icon("gift") + " ") + esc(t("openAnother", { n: n })) + "</button>";
    return '<p class="muted">' + esc(daily ? t("backTomorrow", { tz: tzLabel() }) : t("allUsed")) + "</p>" +
      (isQuiz() ? '<button class="cta" data-act="shareFromModal">↗ ' + esc(t("shareCard")) + "</button>" : '<button class="cta" data-act="closeModal">' + esc(t("done")) + "</button>");
  }

  function showResult(d) {
    var n = d.remaining_chances, meta = '<p class="meta">' + esc(t("drawNo", { n: d.draw_no || "?", time: new Date().toLocaleTimeString() })) + (d.replayed ? " · " + esc(t("recovered")) : "") + "</p>";
    if (d.prize_id) {
      var tr = S.act.tiers.filter(function (x) { return x.prize_id === d.prize_id; })[0] || { prize_id: d.prize_id };
      showModal('<button class="close" data-act="closeModal">✕</button><div class="giftbox open">' + tierIcon(tr) + '</div><p class="muted" style="font-weight:800">' + esc(t("youGot")) +
        '</p><div class="prizebig">' + esc(tierName(tr)) + '</div><div class="howto"><b>' + esc(t("howToUse")) + "</b><br>" + esc(copy("how_to_use")) + "</div>" + meta + nextStepHTML(n));
      confetti();
    } else {
      var why = "";
      if (d.no_prize_reason === "win_cap_reached") why = '<p class="muted">' + esc(t("capReached")) + "</p>";
      // 有关系卡的题库：未中奖时把用户引向"测测你和 TA 的关系"；其他玩法沿用配置里的未中奖文案
      var rel = isQuiz() && S.persona && S.bank && S.bank.relations;
      var body = rel ? "<p><b>" + esc(t("emptyRel")) + "</b></p>" + (n > 0 ? '<button class="btn2" data-act="shareFromModal">↗ ' + esc(t("invite")) + "</button>" : "")
        : "<p>" + esc(noPrizeText()) + "</p>" + (isQuiz() && S.persona ? '<p class="muted">' + iconFor(S.bank.personas[S.persona.key].emoji) + " " + esc(t("cardKept")) + "</p>" : "");
      showModal('<button class="close" data-act="closeModal">✕</button><div class="giftbox open">' + icon(hasStage() ? ({ wheel: "wheel", checkin: "calendar", calendar: "door" })[S.act.gameplay] : "jar") + '</div><h3>' + esc(t("empty")) + "</h3>" + body + why + meta + nextStepHTML(n));
    }
  }

  function showNoChances() {
    var daily = S.act.limits.reset_period === "daily";
    showModal('<button class="close" data-act="closeModal">✕</button><div class="giftbox">' + icon("calendar") + '</div><h3>' + esc(t("noChancesTitle")) + "</h3><p>" +
      esc(daily ? t("noneDaily", { tz: tzLabel() }) : t("noneEvent")) + "</p>" + (isQuiz() ? '<button class="cta" data-act="shareFromModal">↗ ' + esc(t("shareCard")) + "</button>" : "") +
      '<button class="ghost" data-act="closeModal">' + esc(t("done")) + "</button>");
  }

  function showError(server) {
    showModal('<div class="giftbox">' + icon(server ? "alert" : "signal") + "</div><h3>" + esc(t(server ? "serverErr" : "netErr")) + "</h3><p>" + esc(t(server ? "serverErrBody" : "netErrBody")) +
      '</p><button class="cta" data-act="retry">↻ ' + esc(t("retry")) + '</button><button class="ghost" data-act="closeLater">' + esc(t("later")) + "</button>");
  }

  function renderAfter() { if (isQuiz() && S.persona) renderCard(); else renderHome(); }

  // ------------------------------------------------------------------ rules sheet
  function openRules() {
    track("rules_open");
    var a = S.act, lim = a.limits, psum = 0;
    var rows = a.tiers.map(function (tr) {
      psum += tr.probability;
      return "<tr><td>" + tierIcon(tr) + " " + esc(tierName(tr)) + '</td><td class="num">' + pct(tr.probability) + '</td><td class="num">' +
        tierLeft(tr).toLocaleString() + " / " + (tr.stock_total || 0).toLocaleString() + "</td></tr>";
    }).join("") + "<tr><td>" + esc(t("noPrize")) + '</td><td class="num">' + pct(Math.max(0, 1 - psum)) + '</td><td class="num">—</td></tr>';
    // 公示每档剩余 / 总量，以及全场合计（剩余 = Σ(总量 − 已发放)，每次抽奖后随活动数据刷新）
    var poolTotal = 0, poolLeft = 0;
    a.tiers.forEach(function (tr) { poolTotal += tr.stock_total || 0; poolLeft += tierLeft(tr); });
    var pool = '<p class="muted" style="margin-top:8px">' + esc(t("prizePool", { total: poolTotal.toLocaleString(), left: poolLeft.toLocaleString() })) + "</p>";
    var per = lim.reset_period === "daily" ? t("perDaily", { tz: tzLabel() }) : t("perEvent");
    var rules = [t("rule1", { n: lim.per_user_draws, per: per }), lim.per_user_wins === null ? t("ruleUnlimited") : t("ruleWins", { w: lim.per_user_wins }),
      t("rule2"), t("rule3"), t("rule4"), t("rule5", { start: fmtTime(a.time_window.start), end: fmtTime(a.time_window.end), tz: tzLabel() })];
    var hist = (S.me && S.me.history || []).slice().reverse();
    var tiersById = {};
    a.tiers.forEach(function (x) { tiersById[x.prize_id] = x; });
    $sheet.innerHTML = '<div class="sheet-body" role="dialog" aria-modal="true"><button class="close" style="position:sticky;float:right" data-act="closeSheet">✕</button><h3>' + esc(t("rules")) +
      '</h3><table class="odds"><thead><tr><th>' + esc(t("colPrize")) + '</th><th class="num">' + esc(t("colOdds")) + '</th><th class="num">' + esc(t("colLeft")) + " / " + esc(t("colTotal")) + "</th></tr></thead><tbody>" + rows + "</tbody></table>" + pool + '<ul class="rules">' +
      rules.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul><h4>" + esc(t("myBoxes")) + '</h4><ul class="history">' +
      (hist.length ? hist.map(function (h) {
        var tr = h.prize_id && tiersById[h.prize_id];
        return "<li><span>" + esc(fmtTime(h.at)) + "</span><b>" + (tr ? esc(t("won")) + " · " + esc(tierName(tr)) : esc(t("emptyR"))) + "</b></li>";
      }).join("") : '<li class="muted">' + esc(t("noneYet")) + "</li>") + "</ul></div>";
    $sheet.hidden = false;
    bind($sheet);
  }

  // ------------------------------------------------------------------ poster & share
  function wrap(ctx, text, x, y, maxW, lh) {
    var words = /[\u4e00-\u9fff]/.test(text) ? text.split("") : text.split(" "), line = "", sep = /[\u4e00-\u9fff]/.test(text) ? "" : " ";
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + sep + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, y); line = words[i]; y += lh; } else line = test;
    }
    if (line) ctx.fillText(line, x, y);
    return y + lh;
  }
  function makePoster() {
    var p = S.bank.personas[S.persona.key], L = S.lang, W = 1080, H = 1350;
    var c = document.createElement("canvas"); c.width = W; c.height = H;
    var x = c.getContext("2d"), g = x.createLinearGradient(0, 0, W, H);
    var tone = cardTone(S.persona.key, p); g.addColorStop(0, tone[0]); g.addColorStop(1, tone[1]);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "rgba(255,255,255,.14)"; x.beginPath(); x.arc(W - 80, H - 120, 330, 0, Math.PI * 2); x.fill();
    var font = "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
    x.fillStyle = "#fff"; x.textBaseline = "top";
    x.font = "800 34px " + font; x.fillText(((S.act.meta && S.act.meta.event_en) || "").toUpperCase() + "  ·  " + t("you").toUpperCase(), 80, 80);
    x.font = "160px " + font; x.fillText(p.emoji, 80, 150);
    x.font = "900 86px " + font; var y = wrap(x, p.name[L] || p.name.en, 80, 350, W - 160, 96);
    x.font = "700 44px " + font; y = wrap(x, "“" + (p.praise[L] || p.praise.en) + "”", 80, y + 30, W - 160, 58);
    var bars = attrBars();
    y += 30;
    bars.forEach(function (b) {
      x.font = "700 32px " + font; x.fillStyle = "#fff"; x.fillText(b[0], 80, y);
      x.fillStyle = "rgba(255,255,255,.3)"; x.fillRect(420, y + 8, 520, 22);
      x.fillStyle = "#fff"; x.fillRect(420, y + 8, 520 * b[1] / 100, 22);
      y += 56;
    });
    x.fillStyle = "rgba(0,0,0,.22)"; x.fillRect(80, y + 20, W - 160, 200);
    x.fillStyle = "#fff"; x.font = "800 26px " + font; x.fillText(t("roastLabel").toUpperCase(), 110, y + 44);
    x.font = "600 34px " + font; wrap(x, p.roast[L] || p.roast.en, 110, y + 88, W - 220, 46);
    x.font = "800 38px " + font; x.fillText(copy("title"), 80, H - 130);
    x.font = "600 28px " + font; x.fillText(location.host + "/play", 80, H - 80);
    return c.toDataURL("image/png");
  }
  function openPoster() {
    var url = makePoster();
    track("poster_save");
    showModal('<button class="close" data-act="closeModal">✕</button><h3>' + esc(t("posterTitle")) + '</h3><img class="poster-img" alt="poster" src="' + url + '"><p class="muted">' +
      esc(t("posterHint")) + '</p><a class="cta" download="shopper-type.png" href="' + url + '" style="text-decoration:none">⬇ ' + esc(t("download")) + "</a>");
  }
  function shareUrl() {
    return location.origin + "/play?activity_id=" + encodeURIComponent(S.act.activity_id) + "&ref=" + S.persona.key + "&by=" + selfTag();
  }
  function share(relText) {
    var p = S.bank.personas[S.persona.key], name = p.name[S.lang] || p.name.en;
    var text = relText || (copy("share_text") || "{persona}").split("{persona}").join(name);
    var url = shareUrl();
    track("share");
    if (navigator.share) { navigator.share({ title: copy("title"), text: text, url: url }).catch(function () {}); return; }
    var done = function () { toast(t("copied")); };
    if (navigator.clipboard) navigator.clipboard.writeText(text + " " + url).then(done, done); else done();
  }


  // ------------------------------------------------------------------ gameplay stages
  // 8 种玩法共用同一个外壳（规则页、剩余次数、结果弹窗、断网重试）；每种玩法只换"舞台"：
  // 用户做什么动作、开奖动画长什么样。结果永远先由服务器 /api/draw 判定，舞台只负责把结果演出来。
  Object.assign(T.en, {
    spin: "Spin", spinning: "Spinning…", wheelNote: "Slice size = real odds. The server decides the result; the wheel only shows it to you.",
    thanks: "Try again", freeShipShort: "Free ship", ptsShort: "{n} pts", spinsLeft: "{n} of {t} spins left", noSpins: "No spins left.",
    ckStreak: "Day streak", ckCum: "Days checked in", ckGoal: "Goal: {n} days", ckToday: "Today", ckTomorrow: "Tomorrow", ckGift: "Draw",
    ckBtn: "Check in today", ckDone: "Checked in today · come back tomorrow", ckClaim: "Claim your reward draw", ckClaimed: "Reward claimed. Thanks for showing up.",
    ckRuleC: "Consecutive: miss a day and the streak starts again from 1.", ckRuleT: "Cumulative: any {n} days during the event count.",
    ckYay: "Checked in · day {n}", ckUnlocked: "{n} days. Your reward draw is unlocked.", ckNotOpen: "Check-in isn't open right now.",
    calOpened: "{n} of {t} doors opened", calToday: "Today", calMissed: "Missed", calOpen: "Open today's door", calDoneToday: "Today's door is open · next one at midnight ({tz})",
    calArchive: "All past quizzes", calArchiveSub: "Every quiz you can take, and the card you got", archiveTitle: "Past quizzes",
    archiveYour: "Your card: {name}", archiveNone: "Not taken yet", archiveGo: "Open", archiveEmpty: "No quizzes yet.",
    stagePrizes: "What's inside", wheelPrizes: "Prizes on the wheel"
  });
  Object.assign(T.zh, {
    spin: "转", spinning: "转动中…", wheelNote: "每块的大小就是真实的中奖概率。结果由服务器决定，转盘只是把结果转给你看。",
    thanks: "谢谢参与", freeShipShort: "免邮", ptsShort: "{n} 积分", spinsLeft: "还剩 {n} / {t} 次", noSpins: "次数已用完。",
    ckStreak: "已连续签到", ckCum: "已累计签到", ckGoal: "目标 {n} 天", ckToday: "今天", ckTomorrow: "明天", ckGift: "抽奖",
    ckBtn: "今日签到", ckDone: "今天已签到 · 明天再来", ckClaim: "领取签到抽奖", ckClaimed: "奖励已领取，谢谢你每天都来。",
    ckRuleC: "连续签到：断一天就从第 1 天重新算。", ckRuleT: "累计签到：活动期间任意 {n} 天都算。",
    ckYay: "签到成功 · 第 {n} 天", ckUnlocked: "已经签满 {n} 天，可以抽奖了。", ckNotOpen: "现在还不能签到。",
    calOpened: "已打开 {n} / {t} 格", calToday: "今天", calMissed: "已错过", calOpen: "打开今天这一格", calDoneToday: "今天这一格已打开 · 明天零点（{tz}）开下一格",
    calArchive: "往期测试", calArchiveSub: "所有测试和你的测试结果", archiveTitle: "往期测试",
    archiveYour: "你的结果：{name}", archiveNone: "还没测过", archiveGo: "去看看", archiveEmpty: "还没有测试。",
    stagePrizes: "奖品", wheelPrizes: "转盘上的奖品"
  });
  Object.assign(T.es, {
    spin: "Girar", spinning: "Girando…", wheelNote: "El tamaño de cada parte es la probabilidad real. El servidor decide el resultado; la ruleta solo te lo muestra.",
    thanks: "Sigue intentando", freeShipShort: "Envío gratis", ptsShort: "{n} pts", spinsLeft: "Te quedan {n} de {t} giros", noSpins: "No te quedan giros.",
    ckStreak: "Días seguidos", ckCum: "Días registrados", ckGoal: "Meta: {n} días", ckToday: "Hoy", ckTomorrow: "Mañana", ckGift: "Sorteo",
    ckBtn: "Registrarme hoy", ckDone: "Ya te registraste hoy · vuelve mañana", ckClaim: "Reclama tu sorteo de premio", ckClaimed: "Premio reclamado. Gracias por venir cada día.",
    ckRuleC: "Seguidos: si faltas un día, la racha vuelve a empezar desde 1.", ckRuleT: "Acumulados: cuentan {n} días cualesquiera durante el evento.",
    ckYay: "Registro hecho · día {n}", ckUnlocked: "{n} días. Tu sorteo de premio está desbloqueado.", ckNotOpen: "El registro no está abierto ahora.",
    calOpened: "{n} de {t} casillas abiertas", calToday: "Hoy", calMissed: "Perdida", calOpen: "Abrir la casilla de hoy", calDoneToday: "La casilla de hoy está abierta · la próxima a medianoche ({tz})",
    calArchive: "Todos los tests anteriores", calArchiveSub: "Cada test que puedes hacer y el resultado que obtuviste", archiveTitle: "Tests anteriores",
    archiveYour: "Tu resultado: {name}", archiveNone: "Aún no lo has hecho", archiveGo: "Abrir", archiveEmpty: "Aún no hay tests.", share: "Compartir",
    stagePrizes: "Qué hay dentro", wheelPrizes: "Premios de la ruleta"
  });

  function hasStage() { return !!STAGED[S.act.gameplay]; }
  function stageHTML() { return ({ wheel: wheelHTML, checkin: checkinHTML, calendar: calendarHTML })[S.act.gameplay](); }
  function stageBind() { var f = ({ wheel: wheelBind, checkin: checkinBind, calendar: calendarBind })[S.act.gameplay]; if (f) f(); }
  function stageDraw() { ({ wheel: wheelSpin, checkin: checkinClaim, calendar: calendarOpen })[S.act.gameplay](); }
  function isOpen() { return S.act.status === "open" || S.act.preview; }
  function siteDate(d) {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz() || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }
  function addDays(iso, n) { var d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function mmdd(iso) { return iso.slice(5, 7) + "/" + iso.slice(8, 10); }
  function shortPrize(tr) {
    var r = tr.reward || {};
    if (r.type === "coupon") return ({ USD: "$", EUR: "€", GBP: "£", AUD: "A$", CAD: "C$", MXN: "MX$", CHF: "CHF ", JPY: "¥" }[r.currency] || (r.currency ? r.currency + " " : "")) + r.value;
    if (r.type === "free_shipping") return t("freeShipShort");
    if (r.type === "points") return t("ptsShort", { n: r.value });
    return tierName(tr);
  }

  // ---- wheel：扇区面积按公示概率分配；指针停在哪一格由服务器结果决定
  function wheelSegs() {
    var segs = [], a = 0, sum = 0;
    S.act.tiers.forEach(function (tr) { sum += tr.probability; });
    var parts = S.act.tiers.map(function (tr) { return { tr: tr, p: tr.probability }; });
    if (1 - sum > 1e-4) {   // "谢谢参与"拆成两半，和奖品交错摆放，避免一大块空白
      var half = (1 - sum) / 2, mid = Math.ceil(parts.length / 2);
      parts.splice(mid, 0, { tr: null, p: half }); parts.push({ tr: null, p: half });
    }
    parts.forEach(function (x) { x.a0 = a; a += x.p * 360; x.a1 = a; segs.push(x); });
    return segs;
  }
  function pt(r, deg) { var rad = deg * Math.PI / 180; return [150 + r * Math.sin(rad), 150 - r * Math.cos(rad)]; }
  function wheelHTML() {
    var segs = wheelSegs(), R = 132, paths = "", labels = "", bulbs = "";
    segs.forEach(function (sg, i) {
      var p0 = pt(R, sg.a0), p1 = pt(R, sg.a1), large = sg.a1 - sg.a0 > 180 ? 1 : 0;
      var gone = sg.tr && tierLeft(sg.tr) <= 0;
      var top = sg.tr && sg.tr === S.act.tiers[0];
      // 颜色只用 play.css 里的 --wheel-* 变量（跟着活动的主题色走），这里只决定哪一格用哪一种
      var fill = gone ? "var(--wheel-gone)" : !sg.tr ? "var(--wheel-blank)" : top ? "var(--wheel-top)" : (i % 2 ? "var(--wheel-tint-a)" : "var(--wheel-tint-b)");
      paths += '<path class="seg" data-i="' + i + '" d="M150 150 L' + p0[0].toFixed(2) + " " + p0[1].toFixed(2) + " A" + R + " " + R + " 0 " + large + " 1 " +
        p1[0].toFixed(2) + " " + p1[1].toFixed(2) + ' Z" style="fill:' + fill + ';stroke:var(--wheel-line)" stroke-width="1"/>';
      var mid = (sg.a0 + sg.a1) / 2, span = sg.a1 - sg.a0, lp = pt(R * 0.64, mid);
      var txt = !sg.tr ? t("thanks") : (gone ? t("gone") : shortPrize(sg.tr));
      var color = top && !gone ? "var(--wheel-top-text)" : gone ? "var(--wheel-gone-text)" : "var(--wheel-text)";
      var fs = span < 22 ? 11 : 14;
      var tilt = mid > 90 && mid < 270 ? mid + 180 : mid;   // 下半圈的字翻正，不倒着读
      labels += '<g transform="translate(' + lp[0].toFixed(1) + " " + lp[1].toFixed(1) + ") rotate(" + tilt.toFixed(1) + ')">' +
        (sg.tr && span >= 16 ? iconFor(tierEmoji(sg.tr), ' x="-8" y="-24" width="16" height="16" style="color:' + color + '"') : "") +
        '<text y="' + (sg.tr && span >= 16 ? 10 : 4) + '" text-anchor="middle" font-size="' + fs + '" font-weight="700" style="fill:' + color + '">' + esc(txt) + "</text></g>";
    });
    for (var b = 0; b < 24; b++) { var q = pt(R + 9, b * 15); bulbs += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="1.8" style="fill:' + (b % 2 ? "var(--wheel-tick-b)" : "var(--wheel-tick-a)") + '"/>'; }
    var rot = S.wheelRot || 0, n = remaining(), total = S.act.limits.per_user_draws;
    var can = isOpen() && n > 0;
    return '<div class="stage wheel-stage"><div class="wheel-wrap">' +
      '<svg viewBox="0 0 300 300" class="wheel-svg" aria-hidden="true"><circle cx="150" cy="150" r="146" style="fill:var(--wheel-band);stroke:var(--wheel-rim)" stroke-width="2.5"/>' + bulbs +
      '<g id="wheel-rot" style="transform-origin:150px 150px;transform:rotate(' + rot + 'deg)">' + paths + labels + "</g>" +
      '<circle cx="150" cy="150" r="' + R + '" fill="none" style="stroke:var(--wheel-rim)" stroke-width="1"/>' +
      '<circle cx="150" cy="150" r="31" style="fill:var(--wheel-hub-bg);stroke:var(--wheel-rim)" stroke-width="1.5"/></svg>' +
      '<div class="wheel-pointer"></div>' +
      '<button class="wheel-hub" id="wheel-hub"' + (can ? "" : " disabled") + ">" + esc(t("spin")) + "</button></div>" +
      '<button class="cta" id="wheel-go"' + (can ? "" : " disabled") + ">" + esc(copy("cta") || t("spin")) + "</button>" +
      '<p class="chances">' + esc(n > 0 ? t("spinsLeft", { n: n, t: total }) : t("noSpins")) + "</p>" +
      '<p class="stage-note">' + esc(t("wheelNote")) + "</p></div>";
  }
  function wheelBind() {
    ["wheel-hub", "wheel-go"].forEach(function (id) { var b = document.getElementById(id); if (b) b.addEventListener("click", wheelSpin); });
  }
  function wheelSpin() {
    if (S.busy || !isOpen()) return;
    if (needLogin(wheelSpin)) return;
    if (remaining() <= 0) return showNoChances();
    var g = document.getElementById("wheel-rot");
    doDraw({
      start: function () { ["wheel-hub", "wheel-go"].forEach(function (id) { var b = document.getElementById(id); if (b) { b.disabled = true; } }); var go = document.getElementById("wheel-go"); if (go) go.textContent = t("spinning"); },
      abort: function () { renderHome(); },
      land: function (d) {
        var segs = wheelSegs(), cands = segs.filter(function (x) { return d.prize_id ? x.tr && x.tr.prize_id === d.prize_id : !x.tr; });
        var sg = cands[Math.floor(Math.random() * cands.length)] || segs[0];
        var c = (sg.a0 + sg.a1) / 2 + (Math.random() * 2 - 1) * (sg.a1 - sg.a0) * 0.3;
        var cur = S.wheelRot || 0, delta = ((360 - c) - (cur % 360) + 720) % 360, next = cur + 360 * 5 + delta;
        S.wheelRot = next;
        if (!g) return wait(0);
        g.style.transition = "transform 4.2s cubic-bezier(.12,.7,.08,1)";
        g.style.transform = "rotate(" + next + "deg)";
        return wait(4400).then(function () {
          var el2 = g.querySelector('.seg[data-i="' + segs.indexOf(sg) + '"]'); if (el2) el2.classList.add("hit");
          return wait(500);
        });
      }
    });
  }

  // ---- checkin：按天签到，达到天数后解锁抽奖（服务器记签到日期并校验）
  function ckState() {
    if (S.ck) return S.ck;
    var need = (S.act.gameplay_rules || {}).checkin_days_required || 7;
    return { days: [], count: 0, required: need, mode: (S.act.gameplay_rules || {}).checkin_mode || "consecutive", today: siteDate(new Date()), checked_today: false, unlocked: false };
  }
  function loadCheckin() {
    if (S.act.gameplay !== "checkin" || S.act.preview) return Promise.resolve();
    return api("/api/checkin?activity_id=" + encodeURIComponent(S.act.activity_id) + "&user_id=" + encodeURIComponent(S.uid)).then(function (r) { if (r.status === 200) S.ck = r.data; }, function () {});
  }
  function checkinHTML() {
    var c = ckState(), need = c.required, n = c.count, today = c.today, cells = "";
    var showN = Math.min(Math.max(need, 7), 14);
    for (var i = 0; i < showN; i++) {
      var date = c.checked_today ? addDays(today, i - (n - 1)) : addDays(today, i - n);
      var done = i < n, isToday = date === today, isTmr = date === addDays(today, 1), gift = i === need - 1;
      var label = isToday ? t("ckToday") : isTmr ? t("ckTomorrow") : mmdd(date);
      cells += '<div class="ck-cell' + (done ? " done" : "") + (isToday && !done ? " today" : "") + (gift ? " gift" : "") + '" data-i="' + i + '">' +
        '<span class="ck-d">' + esc(label) + '</span><span class="ck-i">' + (done ? "✓" : gift ? icon("gift") : (i + 1)) + '</span>' +
        (gift ? '<span class="ck-g">' + esc(t("ckGift")) + "</span>" : "") + "</div>";
    }
    var left = remaining(), btn;
    if (!isOpen()) btn = '<button class="cta" disabled>' + esc(t("ckNotOpen")) + "</button>";
    else if (c.unlocked && left > 0) btn = '<button class="cta gold" id="ck-claim">' + icon("gift") + " " + esc(t("ckClaim")) + "</button>";
    else if (c.unlocked) btn = '<p class="chances">' + esc(t("ckClaimed")) + "</p>";
    else if (c.checked_today) btn = '<button class="cta" disabled>' + esc(t("ckDone")) + "</button>";
    else btn = '<button class="cta" id="ck-go">' + esc(copy("cta") || t("ckBtn")) + "</button>";
    var pctDone = Math.min(100, n / need * 100);
    return '<div class="stage ck-stage card"><div class="ck-head"><div><small>' + esc(t(c.mode === "consecutive" ? "ckStreak" : "ckCum")) +
      '</small><div class="ck-num">' + n + "<span> / " + need + "</span></div></div><span class=\"ck-goal\">" + esc(t("ckGoal", { n: need })) + "</span></div>" +
      '<div class="ck-row">' + cells + '</div><div class="ck-bar"><i style="width:' + pctDone + '%"></i></div>' + btn +
      '<p class="stage-note">' + esc(c.mode === "consecutive" ? t("ckRuleC") : t("ckRuleT", { n: need })) + "</p></div>";
  }
  function checkinBind() {
    var go = document.getElementById("ck-go"), cl = document.getElementById("ck-claim");
    if (go) go.addEventListener("click", doCheckin);
    if (cl) cl.addEventListener("click", checkinClaim);
  }
  function doCheckin() {
    if (S.busy) return;
    if (needLogin(doCheckin)) return;
    S.busy = true;
    var go = document.getElementById("ck-go"); if (go) go.disabled = true;
    var req = S.act.preview ? Promise.resolve({ status: 200, data: (function () { var c = ckState(); c.count += 1; c.checked_today = true; c.unlocked = c.count >= c.required; return c; })() })
      : api("/api/checkin", { activity_id: S.act.activity_id, user_id: S.uid });
    req.then(function (r) {
      S.busy = false;
      if (r.status !== 200) { toast(t("ckNotOpen")); return renderHome(); }
      S.ck = r.data; renderHome();
      var cell = $app.querySelector('.ck-cell[data-i="' + (S.ck.count - 1) + '"]'); if (cell) cell.classList.add("pop");
      toast(S.ck.unlocked ? t("ckUnlocked", { n: S.ck.required }) : t("ckYay", { n: S.ck.count }));
    }, function () { S.busy = false; if (go) go.disabled = false; showError(false); });
  }
  function checkinClaim() {
    if (S.busy) return;
    if (needLogin(checkinClaim)) return;
    if (remaining() <= 0) return showNoChances();
    doDraw({
      start: function () { var b = document.getElementById("ck-claim"); if (b) { b.disabled = true; b.textContent = t("opening"); } },
      abort: function () { renderHome(); },
      land: function () { var g = $app.querySelector(".ck-cell.gift"); if (g) g.classList.add("flip"); return wait(700); }
    });
  }

  // ---- calendar：按日期每天开一格；每格可配不同主题（gameplay_rules.calendar_cells）
  function calendarDays() {
    var tw = S.act.time_window, s0 = siteDate(new Date(tw.start)), e0 = siteDate(new Date(tw.end)), out = [], d = s0;
    while (d <= e0 && out.length < 31) { out.push(d); d = addDays(d, 1); }
    return out;
  }
  function calendarOpened() {
    var m = {};
    (S.me && S.me.history || []).forEach(function (h) { var k = siteDate(new Date(h.at)); if (!m[k] || h.prize_id) m[k] = h; });
    (S.previewHist || []).forEach(function (h) { m[h.day] = h; });
    return m;
  }
  function calendarHTML() {
    var days = calendarDays(), today = siteDate(new Date()), opened = calendarOpened(), cells = "", nOpen = 0;
    var labels = (S.act.gameplay_rules || {}).calendar_cells || {};
    var tiersById = {}; S.act.tiers.forEach(function (x) { tiersById[x.prize_id] = x; });
    var lead = new Date(days[0] + "T12:00:00Z").getUTCDay();
    for (var k = 0; k < lead; k++) cells += '<div class="cal-cell pad"></div>';
    days.forEach(function (d) {
      var h = opened[d], cls = "cal-cell", inner;
      var lab = labels[d] ? (labels[d][S.lang] || labels[d].en || "") : "";
      if (h) { nOpen++; cls += " opened"; var tr = h.prize_id && tiersById[h.prize_id]; inner = '<span class="cal-e">' + (tr ? tierIcon(tr) : "·") + '</span><span class="cal-s">' + esc(tr ? shortPrize(tr) : t("emptyR")) + "</span>"; }
      else if (d === today) { cls += " today" + (isOpen() && remaining() > 0 ? " can" : ""); inner = '<span class="cal-s">' + esc(t("calToday")) + "</span>"; }
      else if (d < today) { cls += " missed"; inner = '<span class="cal-s">' + esc(t("calMissed")) + "</span>"; }
      else { cls += " locked"; inner = '<span class="cal-e">' + icon("lock") + '</span>'; }
      cells += '<div class="' + cls + '" data-d="' + d + '"><span class="cal-n">' + parseInt(d.slice(8), 10) + "</span>" + inner + (lab ? '<span class="cal-l">' + esc(lab) + "</span>" : "") + "</div>";
    });
    var todayOpen = !!opened[today], can = isOpen() && remaining() > 0 && !todayOpen;
    var wk = S.lang === "zh" ? ["日", "一", "二", "三", "四", "五", "六"] : S.lang === "es" ? ["D", "L", "M", "X", "J", "V", "S"] : ["S", "M", "T", "W", "T", "F", "S"];
    var month = new Date(days[0] + "T12:00:00Z").toLocaleString(intlLocale(), { month: "long", timeZone: "UTC" }).toUpperCase();
    return '<div class="stage cal-stage card"><div class="cal-head"><div class="cal-month">' + esc(month) + "</div><small>" + esc(t("calOpened", { n: nOpen, t: days.length })) + "</small></div>" +
      '<div class="cal-grid">' + wk.map(function (w) { return '<div class="cal-w">' + w + "</div>"; }).join("") + cells + "</div>" +
      (can ? '<button class="cta gold" id="cal-go">' + esc(copy("cta") || t("calOpen")) + "</button>" : '<p class="chances">' + esc(todayOpen ? t("calDoneToday", { tz: tzLabel() }) : (isOpen() ? t("noneDaily", { tz: tzLabel() }) : "")) + "</p>") +
      '<button class="archive" data-act="archive"><span><b>' + esc(t("calArchive")) + "</b><small>" + esc(t("calArchiveSub")) + "</small></span><i>→</i></button></div>";
  }
  function calendarBind() {
    var go = document.getElementById("cal-go"), td = $app.querySelector(".cal-cell.today.can");
    if (go) go.addEventListener("click", calendarOpen);
    if (td) td.addEventListener("click", calendarOpen);
  }
  function calendarOpen() {
    if (S.busy) return;
    if (needLogin(calendarOpen)) return;
    if (remaining() <= 0) return showNoChances();
    var cell = $app.querySelector(".cal-cell.today");
    doDraw({
      start: function () { if (cell) cell.classList.add("opening"); var b = document.getElementById("cal-go"); if (b) { b.disabled = true; b.textContent = t("opening"); } },
      abort: function () { renderHome(); },
      land: function (d) {
        if (S.act.preview) { S.previewHist = (S.previewHist || []).concat([{ day: siteDate(new Date()), prize_id: d.prize_id }]); }
        if (cell) { cell.classList.remove("opening"); cell.classList.add("flip"); }
        return wait(650);
      }
    });
  }

  // ---- 往期测试：日历下方的入口，列出所有测试导购活动和你测出的人格卡
  function openArchive() {
    $sheet.innerHTML = '<div class="sheet-body"><button class="close" style="position:sticky;float:right" data-act="closeSheet">✕</button><h3>' + esc(t("archiveTitle")) + '</h3><div class="spinner" style="margin:30px auto"></div></div>';
    $sheet.hidden = false; bind($sheet);
    var banks = {};
    api("/api/public/quizzes").then(function (r) {
      var list = (r.data && r.data.quizzes) || [];
      var need = {};
      list.forEach(function (q) { if (store("o4:" + q.activity_id + ":persona")) need[q.quiz_bank] = 1; });
      return Promise.all(Object.keys(need).map(function (b) { return api("/api/content/" + b).then(function (x) { if (x.status === 200) banks[b] = x.data; }, function () {}); })).then(function () { return list; });
    }).then(function (list) {
      var rows = list.map(function (q) {
        var c = q.copy[S.lang] || q.copy[q.default_locale] || {}, mine = store("o4:" + q.activity_id + ":persona"), bank = banks[q.quiz_bank];
        var p = mine && bank && bank.personas[mine.key];
        var when = q.time_window ? mmdd(siteDate(new Date(q.time_window.start))) + " – " + mmdd(siteDate(new Date(q.time_window.end))) : "";
        return '<a class="arc-row" href="/play?activity_id=' + encodeURIComponent(q.activity_id) + '"><span class="arc-e">' + (p ? iconFor(p.emoji) : icon("question")) + '</span><span class="arc-b"><b>' + esc(c.title || q.activity_id) +
          "</b><small>" + esc((q.event_en ? q.event_en + " · " : "") + when) + "</small><em>" + esc(p ? t("archiveYour", { name: p.name[S.lang] || p.name.en }) : t("archiveNone")) + "</em></span><i>" + esc(t("archiveGo")) + " →</i></a>";
      }).join("");
      $sheet.querySelector(".sheet-body").innerHTML = '<button class="close" style="position:sticky;float:right" data-act="closeSheet">✕</button><h3>' + esc(t("archiveTitle")) + "</h3>" +
        (rows || '<p class="muted">' + esc(t("archiveEmpty")) + "</p>");
      bind($sheet);
    }, function () { $sheet.hidden = true; showError(false); });
  }

  // ------------------------------------------------------------------ actions
  var actions = {
    lang: function () {
      S.lang = S.lang === "zh" ? "en" : "zh";
      store("o4:lang", S.lang);
      if ($app.querySelector(".qtext")) renderQuiz(Math.min(S.answers.length, questions().length - 1)); else renderAfter();
    },
    rules: openRules,
    home: function () { closeModal(); renderHome(); window.scrollTo(0, 0); },   // 点顶栏活动名回首页：只换页面，不清答案、次数和本地记录
    start: function () { if (S.act.status === "ended" || S.act.status === "not_started") return; S.answers = []; track("quiz_start"); renderQuiz(0); },
    card: renderCard,
    box: openBoxModal,
    again: function () { closeModal(); if (hasStage()) { renderAfter(); if (S.act.gameplay === "wheel") setTimeout(stageDraw, 60); } else openBoxModal(); },
    retry: function () { closeModal(); if (hasStage()) { renderAfter(); setTimeout(stageDraw, 50); } else { openBoxModal(); setTimeout(doDraw, 50); } },
    resume: function () { if (hasStage()) stageDraw(); else { openBoxModal(); setTimeout(doDraw, 50); } },
    archive: openArchive,
    closeModal: function () { closeModal(); renderAfter(); },
    // 集邮册点开一张卡：只读展示，不抽奖、不写任何记录
    viewPersona: function (b) {
      var k = b.getAttribute("data-k");
      showModal('<button class="close" data-act="closeModal" aria-label="close">✕</button>' + cardHTML(S.persona && S.persona.key === k ? S.persona : { key: k }));
    },
    viewDuo: function (b) {
      var r = S.bank.relations[b.getAttribute("data-k")], L = S.lang;
      showModal('<button class="close" data-act="closeModal" aria-label="close">✕</button><div class="duo"><div class="duo-emoji">' + iconFor(r.emoji) + '</div><div class="duo-body"><h3>' +
        esc(r.name[L] || r.name.en) + "</h3><p>" + esc(r.line[L] || r.line.en) + "</p></div></div>");
    },
    closeLater: function () { closeModal(); renderAfter(); },
    closeSheet: function () { $sheet.hidden = true; },
    poster: openPoster,
    share: function () { share(); },
    shareRel: function () {
      var r = S.relation && S.bank.relations[S.relation.key];
      share(r ? t("relShareText", { rel: r.name[S.lang] || r.name.en }) : null);
    },
    shareFromModal: function () { closeModal(); renderAfter(); if (S.persona) share(); },
    loginConfirm: loginConfirm
  };
  $sheet.addEventListener("click", function (e) { if (e.target === $sheet) $sheet.hidden = true; });

  // ------------------------------------------------------------------ demo panel (?demo=1)
  function renderDemo() {
    var d = document.getElementById("demo") || document.body.appendChild(el('<div id="demo" class="demo"></div>').firstChild);
    d.innerHTML = "<b>Demo panel</b>user: " + esc(S.uid) + '<br><button id="d-new">New user</button><button id="d-fail" class="' + (S.failNext ? "on" : "") +
      '">Fail next box: ' + (S.failNext ? "ON" : "off") + '</button><button id="d-forget">Forget my card</button><button id="d-logout">Log out</button>' +
      (S.bank && S.bank.relations ? '<button id="d-friend">Open a friend\'s link</button>' : "") +
      (S.act.gameplay === "checkin" ? '<button id="d-ck">Pretend I checked in the past ' + (ckState().required - 1) + " days</button>" : "");
    d.querySelector("#d-new").onclick = function () { store("o4:uid", null); store("o4:login", null); store(key("persona"), null); store(key("pending"), null); location.reload(); };
    d.querySelector("#d-logout").onclick = function () { store("o4:login", null); closeModal(); renderAfter(); toast("Logged out"); };
    d.querySelector("#d-fail").onclick = function () { S.failNext = !S.failNext; updateDemo(); };
    d.querySelector("#d-forget").onclick = function () { store(key("persona"), null); store("o4:collection", null); S.persona = null; renderHome(); };
    var ckb = d.querySelector("#d-ck");
    if (ckb) ckb.onclick = function () {   // 演示用：补上前 N-1 天的签到，录屏时不必真的等 7 天
      api("/api/checkin", { activity_id: S.act.activity_id, user_id: S.uid, demo_backfill: ckState().required - 1 }).then(function (r) { if (r.status === 200) { S.ck = r.data; renderHome(); } });
    };
    var fb = d.querySelector("#d-friend");
    if (fb) fb.onclick = function () {   // 演示用：模拟"朋友分享给我的链接"，随机一个朋友人格
      var ks = Object.keys(S.bank.personas), k = ks[Math.floor(Math.random() * ks.length)], u = new URL(location.href);
      u.searchParams.set("ref", k); u.searchParams.set("by", "demo" + Math.floor(Math.random() * 90 + 10)); location.href = u.toString();
    };
  }
  function updateDemo() { if (S.demo) renderDemo(); }

  // ------------------------------------------------------------------ palette switcher (?demo=1，对比配色用)
  // 名字要和 play.css 里的 [data-palette="..."] 一一对应；第一个是默认
  var PALETTES = [["lavender", "紫粉"], ["yellow", "黄色"], ["peach", "桃粉"], ["mint-sakura", "薄荷+樱花"], ["red-blue", "红蓝"]];
  function initPalette() {
    var root = document.documentElement, cur = store("o4:palette") || PALETTES[0][0];
    root.setAttribute("data-palette", cur);
    if (!S.demo) return;
    var bar = document.body.appendChild(el('<div class="palette"></div>').firstChild);
    bar.innerHTML = PALETTES.map(function (p) { return '<button data-palette="' + p[0] + '" title="' + p[1] + '" aria-label="' + p[1] + '"></button>'; }).join("");
    var mark = function () { [].forEach.call(bar.children, function (b) { b.classList.toggle("on", b.getAttribute("data-palette") === root.getAttribute("data-palette")); }); };
    bar.onclick = function (e) {
      var p = e.target.getAttribute("data-palette");
      if (!p) return;
      root.setAttribute("data-palette", p); store("o4:palette", p === PALETTES[0][0] ? null : p); mark();
    };
    mark();
  }

  initPalette();
  boot();
})();
