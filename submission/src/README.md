# O4 一键小游戏 · 初始版本

大促互动玩法 × AI 一句话配置。运营用一句话描述活动，系统生成可运行的活动配置，并提供消费者端小游戏和统一的发奖服务。

- **用户端 `/play`**：黑五购物人格测试。6 道情景题 → 人格角色卡（夸 + 自嘲）→ 开盲盒抽奖 → 海报 / 分享（分享不送次数）。支持中英文切换，处理了未开始、已结束、发完、断网、重试等异常状态。
- **运营后台 `/console`**：一句话生成配置 → A/B/C 玩法方向 → 手机预览 → 系统补全项标黄 → 校验 / 成本估算 → 二次确认 → 模拟内部 IM 审批 → 发布。支持一句话修改（带 diff）、跨站点复用、版本回滚和数据看板。
- **发奖服务**：`POST /api/draw`、`GET /api/stats`、`POST /api/reset`，按官方协议实现，已用官方 `checker.py` 跑通。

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
tools/
  test_pipeline_offline.py  不调用 AI 的流程测试（含官方需求集的规则模式检查）
  run_eval.py               跑官方 14 条评测需求并输出到 submission/（需要可用的 AI key）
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
```

## 现状与待办

- [x] 发奖服务通过官方 checker（含 `--audit`）
- [x] 用户端人格测试 + 盲盒完整链路
- [x] 运营后台完整流程（无 AI key 也可用）
- [ ] 用真实 AI 跑 14 条评测需求，检查输出
- [ ] `--strict` 概率检验
- [ ] 提交材料：玩法设计卡、演示视频、截图与证据、AI 协作日志
- [ ] 非中英文文案目前用英文模板，上线前需要 AI 或母语同事处理

## 设计原则

- AI 只负责抽取需求里明说的信息、给玩法方向、写文案；默认值、校验、改动合并都由代码完成，所有补全都写进 `assumptions` 供运营核对。
- 中奖结果只由后端决定，文案不许诺奖品，金额必须与配置一致。
- 分享不绑定奖励，北极星指标是结果页分享率。
- 所有平台、站点、奖品和商品均为虚构。
