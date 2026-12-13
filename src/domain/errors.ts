export const ERRORS = {
  "ERR-AUTH-001": "非风险包被分配人或授权替代人",
  "ERR-AUTH-002": "无“接受风险”动作权限",
  "ERR-AUTH-003": "越权访问",
  "ERR-AUTH-004": "配置类权限不得产生业务审批动作",
  "ERR-AUTH-005": "转交、委托或交接目标不在有效授权范围",
  "ERR-AUTH-006": "账号已锁定，请稍后再试",
  "ERR-AUTH-007": "会话无效或已过期",
  "ERR-SCOPE-001": "数据范围越权",
  "ERR-FILE-001": "文件安全扫描未通过",
  "ERR-FIELD-001": "必填字段缺失",
  "ERR-DIFF-001": "表单与正文差异",
  "ERR-DIFF-002": "附件或交叉引用无法定位",
  "ERR-DIFF-003": "存在待处置差异条目",
  "ERR-ROUTE-001": "路由配置缺项或判定模式未配置",
  "ERR-ROUTE-002": "未定额合同缺少预估上限金额",
  "ERR-AMOUNT-001": "三方金额不一致或抽取失败未人工核对",
  "ERR-SIMPLE-001": "不满足 K1 简易通道条件",
  "ERR-SIMPLE-002": "改编来源非定稿或非基准版",
  "ERR-TEMPLATE-001": "重点客户模板锁定字段被修改",
  "ERR-SCREEN-001": "预筛失败或规则未完成",
  "ERR-RISK-001": "命中项未全处置、抽样已阅未完成或存在批量痕迹",
  "ERR-RISK-002": "高风险条款未表态，或接受风险未填理由",
  "ERR-GATE-001": "最短阅读时长未满足或背景卡未展开",
  "ERR-APPROVAL-001": "会签未全部同意，不得汇合",
  "ERR-APPROVAL-002": "决策权限无效或遗留项未逐项表态",
  "ERR-APPROVAL-003": "已有审批动作，不可撤回",
  "ERR-APPROVAL-004": "非组长不得否决",
  "ERR-EXPOSURE-001": "保留敞口或接受风险缺少例外批准链",
  "ERR-EXPORT-001": "清洁版残留扫描未通过",
  "ERR-EXPORT-002": "导出复核人与发起人相同",
  "ERR-EXPORT-003": "回传未关联导出记录",
  "ERR-FINAL-001": "定稿唯一码失效",
  "ERR-SEAL-001": "高风险未闭环或 AI 未完成规则未处理",
  "ERR-SEAL-002": "定稿锁、授权或页数核验失败",
  "ERR-OCR-001": "盖章版与定稿版逐页比对存在差异",
  "ERR-ARCHIVE-001": "原件份数不完整",
  "ERR-ARCHIVE-002": "争议保全期间禁止销毁",
  "ERR-PLAN-001": "履约计划抽取项未确认",
  "ERR-PERF-001": "履约问题缺责任人、证据或处理结论",
  "ERR-MONITOR-001": "告警接收名单缺失或推送失败",
  "ERR-MONITOR-002": "标记误报缺少依据",
  "ERR-RULE-001": "规则表达式校验失败",
  "ERR-RULE-002": "大模型输出不符合 risk_finding.v1",
  "ERR-RULE-003": "双人复核、有效期或冲突校验失败",
  "ERR-RULE-004": "法规依据版本失效",
  "ERR-MATRIX-001": "矩阵空洞（必经主体零绑定）",
  "ERR-MATRIX-002": "矩阵绑定有效期冲突",
  "ERR-LEARN-001": "反馈信号不足或一致性不足",
  "ERR-LEARN-002": "回测样本不足或标注缺失",
  "ERR-IMPORT-001": "导入字段未确认或重复未处理",
  "ERR-IMPORT-002": "批次回滚会影响上线后新增业务",
  "ERR-NOTIFY-001": "通知送达失败",
  "ERR-NOTIFY-002": "催办频率超限",
  "ERR-CLOSE-001": "结清条件不满足",
  "ERR-VERSION-001": "乐观锁版本冲突",
} as const;

export type ErrorCode = keyof typeof ERRORS;

export function explainError(code?: string, message?: string) {
  if (code && code in ERRORS) {
    const base = ERRORS[code as ErrorCode];
    if (message && message !== base) return `${base}：${message}`;
    return base;
  }
  return message || "操作没有完成，请稍后重试";
}

export function fail(code: ErrorCode, extra?: string) {
  return {
    ok: false as const,
    error: { code, message: extra ? `${ERRORS[code]}：${extra}` : ERRORS[code] },
  };
}

export type Ok<T> = { ok: true; data: T };
export type Err = ReturnType<typeof fail>;
export type Result<T> = Ok<T> | Err;
