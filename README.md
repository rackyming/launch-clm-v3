# 元征合同全流程 AI 风险管控系统 V3.0

本系统按《元征合同全流程 AI 风险管控系统 · 完整 PRD V3.0》实现合同发起、31 条规则预审、专业会签、管理小组决策、钉钉 30 秒决策卡与内嵌 H5、清洁版导出、回传比对、用印归档、履约台账和形式化监控。演示数据使用深圳市元征科技股份有限公司及比亚迪、潍柴、宁德时代等相对方，不需要外部密钥。

## 运行

```bash
npm install
npm run setup
npm run dev
```

浏览器打开 [http://localhost:3000](http://localhost:3000)。

默认 `AUTH_MODE=production`（或留空）走密码登录。`multi_center_enabled` 未配置时为 `false`：`/login` 只有邮箱、密码和登录按钮，`/c/{code}/login` 会回到 `/login`，不显示中心下拉或独立入口。在 M-21 由超级管理员或 ROLE-11 打开开关后，登录页改为列出数据库里已启用的中心，并恢复 `/c/{code}/login` 与跨中心隔离。环境变量 `MULTI_CENTER_ENABLED`、`DEFAULT_CENTER_CODE` 可以覆盖库中的值。

种子账号密码是 `Demo#Center2026`，例如李卫东 `liwd@launch.com`。默认种子只建一个 `default` 中心。需要演示多中心夹具时：

```bash
SEED_MULTI_CENTER=1 npm run db:seed
```

本地沿用原来的免密切换时：

```bash
AUTH_MODE=demo npm run dev
```

演示模式仍默认进入李卫东（ROLE-02），右上角可以切换 ROLE-01 至 ROLE-12。架构、接口和 `115.190.228.16` 部署步骤见 [docs/multi-center-auth-design.md](docs/multi-center-auth-design.md)。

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

- `LLM_BASE_URL` 字段抽取与审查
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
