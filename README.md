# 元征合同全流程 AI 风险管控系统 V3.0

本系统按《元征合同全流程 AI 风险管控系统 · 完整 PRD V3.0》实现合同发起、31 条规则预审、专业会签、管理小组决策、钉钉 30 秒决策卡与内嵌 H5、清洁版导出、回传比对、用印归档、履约台账和形式化监控。演示数据使用深圳市元征科技股份有限公司及比亚迪、潍柴、宁德时代等相对方，不需要外部密钥。

## 运行

```bash
npm install
npm run setup
npm run dev
```

浏览器打开 [http://localhost:3000](http://localhost:3000)。默认进入李卫东（ROLE-02）的工作台。右上角可以切换 ROLE-01 至 ROLE-12。

常用入口：

| 页面 | 地址 |
| --- | --- |
| 工作台 M-01 | `/m/01` |
| 发起向导 M-02（潍柴续签） | `/m/02` |
| 审查工作台 M-04 | `/m/04?id=c-byd` |
| 审批决策 M-05 | `/m/05?id=c-byd` |
| 钉钉卡片与 H5 M-06 | `/m/06` |
| 手机决策卡 | `/mobile/dingtalk/card-huang` |
| 内嵌 H5 | `/mobile/dingtalk/card-huang/h5` |
| 回传比对 M-07 | `/m/07?id=c-byd` |
| 形式化看板 M-17 | `/m/17` |

用黄兆欢（ROLE-06 组长）打开决策页或钉钉卡片。阅读未满 15 秒时，卡片上的「同意」不会写结论，而是进入 H5。切到其他浏览器标签，计时暂停。

## 检查

```bash
npm test
npm run build
```

## 外部系统

`.env` 中留空即使用本地适配器。填入地址后走真实 HTTP，超时或失败会降级，不阻断起草：

- `LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` / `LLM_TIMEOUT_MS`（默认 30000）字段抽取与审查。
  - `deepseek`、`openai`、`openai-compatible`（或 `LLM_BASE_URL` 含 `deepseek.com` / 以 `/v1` 结尾）走 OpenAI 兼容的 `{BASE_URL}/chat/completions`（JSON 模式）。DeepSeek 官方：`LLM_BASE_URL=https://api.deepseek.com`、`LLM_MODEL=deepseek-chat`。
  - `custom` 保留原 `{BASE_URL}/extract` 与 `{BASE_URL}/review` 协议。
  - 大模型给出的 `BLOCK` 级风险会被降为 `HIGH`，硬阻断只来自确定性规则。API Key 只写入服务器 `.env`，不要提交到 Git。
- `QICHACHA_BASE_URL` 企查查，配额在 M-25 配置
- `DINGTALK_WEBHOOK_URL` 决策卡推送
- `HR_SYNC_URL` 组织同步
- `OCR_BASE_URL` 逐页比对

## 已锁定的业务规则

- K1：重点客户、只改白名单字段、金额不跨档、无高风险，且豁免开关开启时，缩短会签、保留决策层。
- K2：`<10万` / `10–50万` / `≥50万`。框架、分成、无金额按预估上限路由，缺少上限不能提交。
- K3：专业会签独立意见、提交前互不可见、全部同意才通过。管理小组多数决，组长可以一票否决。超时只催办。
- K4：本系统是唯一主审批引擎。钉钉卡片回调写入同一套任务。
- K5：清洁版 7 项残留扫描。复核人不能是导出人。回传差异可标记保留敞口并进入终审。
- K6：最短阅读 15 秒，背景未展开不计时，页面隐藏即暂停。禁止批量处置。理由不能为空，也不能与本包其他项完全相同。
- K7：签约前查询和每日监控，配额用尽时进入补查队列。
- K8：历史批次可确认改编基准版；已衍生新业务的批次不能整批回滚。

ROLE-12 默认看不到正文和金额。ROLE-11 / ROLE-12 不能产生业务审批结论。
