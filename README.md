# O4 一键小游戏 · 初始版本

*[English version](README.en.md)*

大促互动玩法 × AI 一句话配置。运营用一句话描述活动，系统生成可运行的活动配置，并提供消费者端小游戏和统一的发奖服务。

- **用户端 `/play`**：黑五购物人格测试。6 道情景题 → 人格角色卡（夸 + 自嘲）→ 开盲盒抽奖 → 海报 / 分享（分享不送次数）。支持中英文切换，处理了未开始、已结束、发完、断网、重试等异常状态。
- **运营后台 `/console`**：一句话生成配置 → A/B/C 玩法方向 → 手机预览 → 系统补全项标黄 → 校验 / 成本估算 → 二次确认 → 模拟内部 IM 审批 → 发布。支持一句话修改（带 diff）、跨站点复用、版本回滚和数据看板。
- **发奖服务**：`POST /api/draw`、`GET /api/stats`、`POST /api/reset`，按官方协议实现，已用官方 `checker.py` 跑通。
- **静态体验版**：`docs/` 是同一套页面的纯前端版本，不用起后端就能点开玩，可部署到 GitHub Pages。见下面的「静态体验版」一节。

只用 Python 标准库，无需安装任何依赖。

## 快速开始

需要 Python 3.9 及以上版本。

```bash
python run.py
```

然后打开：

- 用户端：http://127.0.0.1:8000/play （加 `?demo=1` 显示演示面板：换新用户、模拟一次断网等）
- 运营后台：http://127.0.0.1:8000/console

常用参数：`python run.py --port 8000 --data data`。运行数据（抽奖记录、草稿、版本）保存在 `data/`，删掉这个文件夹即可从头开始。

## AI 配置（可选）

后台**不需要 AI key 也能用**：没有 key 时，一句话由内置规则解析，文案用模板生成，新建活动页副标题下面的第二条会显示“规则解析模式（无需 AI）”。有可用的 key 时会自动改用 AI，调用失败时自动退回规则模式。

复制 `.env.example` 为 `.env.local` 并填写：

```
OPENAI_API_KEY=你的 key
OPENAI_MODEL=gpt-5.4-mini
O4_RESET_TOKEN=          # 可选：设置后 /api/reset 需要 X-Reset-Token 头
O4_AI_MODE=auto          # 设为 rules 可强制使用规则模式
```

`.env.local` 已在 `.gitignore` 中，不要提交。

## 静态体验版（GitHub Pages · 自带 key）

`docs/` 是用 `tools/build_static.py` 从本仓库生成的纯前端版本：没有后端、没有数据库，把文件夹丢到任何静态托管上就能点开玩。给只想看看效果的人用。

- 在线地址：https://juwansa1.github.io/sheinai-o4-game-generation/
- 本地预览：

```bash
python3 tools/build_static.py
python3 -m http.server 8787 --directory docs
# 打开 http://127.0.0.1:8787/ ，也可以直接双击 docs/index.html 用 file:// 打开
```

### 静态版里能做什么

- **用户端 `play.html`**：示例活动（美国站黑五购物人格测试）完整可玩——6 道题 → 人格卡 → 开盲盒 → 海报 / 分享，中英文切换、未开始 / 已结束 / 发完 / 断网重试都在。
  `?state=not_started|ended|sold_out` 可以直接切到对应状态看效果，`?demo=1` 打开演示面板（换新用户、模拟一次断网）。
- **运营后台 `console.html`**：主链路完整——一句话 → A/B/C 玩法方向 → 生成草稿 → 手机预览 → 系统补全标注 → 校验 / 成本估算 → 二次确认 → 审批 → 发布，以及一句话修改（带 diff）、跨站点复用、版本回滚、活动列表和数据看板。
- **页面语言**：静态版的首页默认英文（右上角「中」可切回中文，选择会带进用户端），用户端中英文都有；**运营后台界面只有中文**，英文入口是首页和 [README.en.md](README.en.md)。
- **不填 key 也能用**：默认就是规则解析模式（副标题下面写着「规则解析模式（无需 AI）」），和 `python run.py` 不配 key 时是同一套规则。

### 填自己的 key

后台顶部有一条 key 栏，参数和 drill-buddy 的 `CONFIG` 一样：

```js
const CONFIG = {
  API_BASE: "https://api.openai.com/v1",
  API_KEY: "",            // 你自己的 key，只存在页面内存里
  MODEL: "gpt-5.4-mini",
};
```

填进去点「启用」，页面就改用 AI 抽取槽位、挑玩法方向、现写题库和文案；AI 调不通时自动退回规则模式，并在草稿里老实写明哪几步用的是模板。

- key **只存在这个标签页的内存里**：不写 localStorage、不进仓库、不出现在 URL 里，刷新就没了。唯一会带上它的请求，就是发往你自己填的 `API_BASE` 的那一个。
- 但是：**前端直连会把 key 暴露在浏览器里**（任何人打开 DevTools 都能看到自己填的那串，页面里的请求也带着它）。这只适合本地 / 个人 demo，**不要把带着 key 的构建公开部署**。线上发奖、团队使用请走 `python run.py`，key 放在服务端的 `.env.local`。

### 静态版和真服务的区别（这些是真的不一样，别当成一回事）

| | `python run.py` | `docs/` 静态版 |
| --- | --- | --- |
| 发奖引擎 | `app/core/engine.py`：加锁、SQLite 日志、重启恢复，所有人共用一份库存 | 同一套规则跑在**你的浏览器里**，计数存在 `localStorage`，**只属于这个浏览器**，换个浏览器 / 无痕窗口就是一份全新的库存 |
| 数据看板 | 真实参与数据 | 只统计你自己在这个浏览器里的点击 |
| 审批 | 模拟内部 IM 审批（本来就是演示用的） | 同样是模拟，而且只有你一个人点 |
| AI 调用 | 服务端用 `.env.local` 里的 key | 浏览器直连你填的 endpoint，没有中间层 |
| 官方 `checker.py` | 跑得通（含 `--audit`） | **跑不了**，它要的是一个真的 HTTP 服务 |
| 数据持久化 | `data/` 目录 | `localStorage`，页面左下角有「清空本地数据」 |

另外：示例活动的时间窗口会按打开当天重新算，所以这个 demo 不会过期；开盒结果页上那句 "decided by our server" 是活动文案本身的措辞，静态版里真正决定结果的是你浏览器里的那份引擎——页面左下角的角标一直写着这件事。所有品牌、商品、奖品依然全部虚构。

### 两套代码怎么保持一致

静态版不是把后端逻辑抄一遍：

- **数据不抄**。站点表、币种、语言、玩法词表、文案模板、AI 系统提示词、示例活动、题库，都是 `tools/build_static.py` 在构建时从 `app/` 里 dump 出来写进 `docs/data.js` 的。
- **页面不抄**。`play.js` / `console.js` / CSS / HTML 直接从 `app/web/` 复制，只改绝对路径（`/play` → `play.html` 这类），每条改写规则都会校验是否命中，没命中就构建失败。
- **只有算法是手写的 JS**（`static/o4/`：发奖引擎、配置校验、规则解析、pipeline、题库生成）。Python 跑不进浏览器，这部分没有别的办法，所以配了对拍测试：

```bash
python3 tools/build_static.py
python3 tools/test_static_parity.py   # 需要 node，只有这个测试需要
```

两边用同一批输入各跑一遍（8 条一句话需求的槽位抽取、8 条生成、6 条一句话修改、2 条跨站点复用，加 9 个发奖引擎场景：库存发完、中奖上限、次数用完、幂等重放、按活动时区的每日重置、活动未开始 / 已结束、额外次数），逐字段比对，33 个用例全部一致。唯一允许不一样的是题库 id 的哈希（Python 用 sha1，浏览器端用 FNV-1a，内容本身仍然逐字段比对）。改了任何一边之后跑一下它，就知道有没有跑偏。

### 部署

GitHub Pages 的 Source 选 `docs/` 目录即可（Settings → Pages → Build and deployment → Deploy from a branch → `/docs`）。产物只有 HTML/CSS/JS 和题库缩略图，约 2.4 MB，没有任何构建步骤，也不需要 Node。

## 目录结构

```
app/
  server.py        HTTP 服务：发奖 API、用户端 API、后台 API、静态页面
  core/engine.py   发奖引擎：线程安全的扣次数 / 扣库存、幂等 request_id、SQLite 日志与重启恢复
  core/configkit.py 配置校验、规则摘要、成本估算、diff、改动清单
  core/sites.py    站点表（币种、时区、语言）与时间工具
  ai/pipeline.py   一句话流程：抽取槽位 → 拦截 / 追问 → 代码补全默认值（写入 assumptions）→ 文案 → 校验
  ai/offline.py    无 AI 时的规则解析与文案模板
  ai/llm.py        OpenAI 客户端（标准库实现）
  store.py         草稿、审批、版本存储
  seed.py          首次启动时的示例活动（美国站黑五人格测试）
  content/         人格测试题库
  web/             play.* 用户端，console.* 运营后台
static/           静态版独有的部分：首页和移植到浏览器的算法（o4/*.js）
docs/             tools/build_static.py 生成的静态产物（GitHub Pages 从这里发布）
tools/
  test_pipeline_offline.py  不调用 AI 的流程测试（含官方需求集的规则模式检查）
  run_eval.py               跑官方 14 条评测需求并输出到 submission/（需要可用的 AI key）
  build_static.py           从 app/ 生成 docs/：复制页面、dump 数据表与提示词、嵌入示例活动和题库
  test_static_parity.py     Python 与浏览器版的对拍测试（需要 node）
  parity_runner.mjs         对拍测试用：在 node 里加载 docs/o4/*.js
run.py
```

## 测试与评测

官方资料包没有放进仓库，请把它放在项目根目录：`./O4_一键小游戏_资料包/`（已在 `.gitignore` 中）。

```bash
# 流程测试（不调用 AI）
python tools/test_pipeline_offline.py

# 官方 checker：先启动服务，再在另一个终端运行
python run.py --port 8000
python O4_一键小游戏_资料包/04_本地工具/checker.py --base-url http://127.0.0.1:8000 --config <活动配置.json>
#   可加 --audit / --strict；设置了 O4_RESET_TOKEN 时加 --reset-token

# 官方评测需求集（需要可用的 AI key）
python tools/run_eval.py

# 静态版对拍：两边同一批输入跑一遍逐字段比对（需要 node）
python3 tools/build_static.py
python3 tools/test_static_parity.py
```

## 现状与待办

- [x] 发奖服务通过官方 checker（含 `--audit`）
- [x] 用户端人格测试 + 盲盒完整链路
- [x] 运营后台完整流程（无 AI key 也可用）
- [x] 静态体验版（纯前端、自带 key、可部署 GitHub Pages）+ 与 Python 的对拍测试
- [ ] 用真实 AI 跑 14 条评测需求，检查输出
- [ ] `--strict` 概率检验
- [ ] 提交材料：玩法设计卡、演示视频、截图与证据、AI 协作日志
- [ ] 非中英文文案目前用英文模板，上线前需要 AI 或母语同事处理

## 设计原则

- AI 只负责抽取需求里明说的信息、给玩法方向、写文案；默认值、校验、改动合并都由代码完成，所有补全都写进 `assumptions` 供运营核对。
- 中奖结果只由后端决定，文案不许诺奖品，金额必须与配置一致。
- 分享不绑定奖励，北极星指标是结果页分享率。
- 所有平台、站点、奖品和商品均为虚构。
