import Link from "next/link";
import { ApprovalPanel } from "@/components/approval-flow";
import { JsonForm, PostButton } from "@/components/client";
import { ContractLedger } from "@/components/ledger";
import { AclMatrix } from "@/components/acl-matrix";
import { ModeToggle } from "@/components/mode-toggle";
import { OrgBoard } from "@/components/org-board";
import { Section, yuan } from "@/components/ui";
import { parseDeptModes, readAclMatrix } from "@/domain/acl-matrix";
import { accessLevel } from "@/domain/permissions";
import { formalityIndex } from "@/domain/formality";
import { dashboardBundle, contractDetail, ledger, listUsers } from "@/server/queries";
import { getUiMode } from "@/server/ui-mode";
import { RuleEditor, RouteEditor } from "@/components/governance-editors";
import { Denied } from "./initiate";
import { SIG_WEIGHTS } from "@/domain/catalog";

function money(actor: { id: string; roleCode: string; departmentId: string; legalEntityId: string }, contract: { id: string; ownerId: string; departmentId: string; legalEntityId: string; approvalAmount: number | null }, centerWide = false) {
  const access = accessLevel(actor, { ...contract, assigneeIds: [contract.ownerId] }, new Date(), null, centerWide);
  return access === "FULL" ? yuan(contract.approvalAmount) : "无金额权";
}

export async function Detail({ userId, id = "c-byd" }: { userId: string; id?: string }) {
  const [detail, mode, people] = await Promise.all([contractDetail(userId, id), getUiMode(userId), listUsers()]);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const chain = [
    ...contract.relationsIn.map((rel) => `${rel.type} ← ${rel.fromId}`),
    ...contract.relationsOut.map((rel) => `${rel.type} → ${rel.toId}`),
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-03 合同详情</div>
          <h1 className="text-lg font-semibold">{contract.name}</h1>
          <p className="text-xs text-slate-500">{contract.contractNo} · {contract.statusLabel} · {contract.currentNode} · {contract.owner.name} · {contract.department.name}</p>
        </div>
        <ModeToggle mode={mode} />
      </div>
      <ApprovalPanel
        mode={mode}
        currentNode={contract.currentNode}
        tasks={contract.instances.flatMap((instance) => instance.tasks).map((task) => ({
          nodeCode: task.nodeCode,
          nodeName: task.nodeName,
          status: task.status,
          assigneeId: task.assigneeId,
          roleCode: task.roleCode,
          kind: task.kind,
        }))}
        opinions={detail.opinions.map((opinion) => ({
          userId: opinion.userId,
          kind: opinion.kind,
          hidden: opinion.hidden,
          conclusion: opinion.hidden ? "" : opinion.conclusion,
          reason: opinion.hidden ? null : opinion.reason,
          userName: opinion.userName,
          userTitle: opinion.userTitle,
        }))}
        people={people.map((person) => ({ id: person.id, name: person.name, roleCode: person.roleCode, title: person.title }))}
      />
      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <section className="card p-3"><div className="text-xs text-slate-400">金额档</div><b>{contract.tierLabel}</b><div>{yuan(contract.approvalAmount)}</div></section>
        <section className="card p-3"><div className="text-xs text-slate-400">相对方</div><b>{contract.parties[0]?.counterparty.name}</b></section>
        <section className="card p-3"><div className="text-xs text-slate-400">定稿锁</div><b>{contract.finalCode || contract.locks[0]?.code || "未定稿"}</b></section>
        <section className="card p-3"><div className="text-xs text-slate-400">关系链</div><b>{chain.length ? chain.join("；") : contract.relationType}</b></section>
      </div>
      <Section title="正文"><pre className="whitespace-pre-wrap text-sm leading-6">{contract.bodyText}</pre></Section>
      <section className="card space-y-3 p-4 text-sm">
        <h2 className="font-semibold">主链路操作</h2>
        <JsonForm url={`/api/v3/contracts/${id}/withdraw`} submitLabel="撤回" fields={[{ name: "reason", label: "撤回原因", placeholder: "尚未产生审批动作时才可撤回" }]} />
        <JsonForm url={`/api/v3/approvals/${id}/business`} submitLabel="业务线审阅" fields={[{ name: "taskId", label: "任务 ID", placeholder: "NODE-04 待办任务" }, { name: "conclusion", label: "结论", options: [{ value: "AGREE", label: "同意" }, { value: "RETURN", label: "退回" }] }, { name: "reason", label: "原因", placeholder: "退回时必填" }]} />
        <PostButton url={`/api/v3/contracts/${id}/final-lock`} label="定稿锁" />
      </section>
      <div className="flex gap-2">
        <Link className="btn btn-ghost" href={`/m/04?id=${id}`}>审查</Link>
        <Link className="btn btn-ghost" href={`/m/05?id=${id}`}>决策</Link>
        <Link className="btn btn-ghost" href={`/m/07?id=${id}`}>比对</Link>
        <Link className="btn btn-ghost" href={`/m/11?id=${id}`}>履约</Link>
      </div>
    </div>
  );
}

export async function Seal({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const ready = bundle.contracts.filter((contract) => ["FINAL_LOCKED", "SEALING", "ARCHIVING"].includes(contract.status));
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-09 用印核验打印</h1>
      <p className="text-sm text-slate-500">逐页二维码与页锁码。高风险未闭环或定稿锁失效时禁用用印。经办人不能核验自己发起的合同。</p>
      {ready.map((contract) => (
        <section key={contract.id} className="card p-4 text-sm">
          <div className="font-semibold">{contract.name}</div>
          <div className="text-xs text-slate-500">{contract.contractNo} · {contract.finalCode} · {money(bundle.actor, contract, bundle.centerWide)}</div>
          <div className="mt-2 flex gap-2">
            <PostButton url={`/api/v3/seal/${contract.id}/print`} payload={{ copies: 2 }} label="打印逐页二维码" />
            <PostButton url={`/api/v3/seal/${contract.id}/register`} payload={{ note: "核验主体、授权、版本、页数后用印" }} label="登记用印" tone="ghost" />
          </div>
        </section>
      ))}
      {!ready.length ? <div className="card p-6 text-sm">没有待用印合同。</div> : null}
    </div>
  );
}

export async function Archive({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const target = bundle.contracts.find((contract) => contract.id === "c-df");
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-10 回传核验归档</h1>
      <p className="text-sm text-slate-500">逐页 OCR 与定稿比对。差异页阻断归档并生成 RULE-31 风险项。原件须两份加财务原件。</p>
      {target ? <div className="text-sm">{target.contractNo} {target.name}</div> : null}
      <section className="card p-4">
        <JsonForm
          url="/api/v3/contracts/c-df/signed-returns"
          submitLabel="提交签署回传 OCR"
          fields={[
            { name: "pages", label: "页文本 JSON", placeholder: '[{"pageNo":1,"actual":"YZ|YZ-XS-2026-0112|P1|dfhash00"}]' },
          ]}
        />
        <p className="mt-2 text-xs text-slate-400">接口接收 pages 数组。下面的按钮按定稿二维码提交四页一致结果。</p>
        <div className="mt-2"><PostButton url="/api/v3/contracts/c-df/signed-returns" payload={{ pages: [1, 2, 3, 4].map((pageNo) => ({ pageNo, actual: `YZ|YZ-XS-2026-0112|P${pageNo}|dfhash00` })) }} label="四页一致，允许归档" /></div>
      </section>
      <section className="card p-4">
        <JsonForm url="/api/v3/archives/c-df/accept" submitLabel="档案验收" fields={[{ name: "location", label: "库位", placeholder: "坂田档案库 B-02" }, { name: "originals", label: "原件份数", placeholder: "2" }, { name: "financeCopy", label: "财务原件 true/false", placeholder: "true" }]} />
      </section>
    </div>
  );
}

export async function Performance({ userId, id = "c-dealer" }: { userId: string; id?: string }) {
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const received = contract.finances.filter((txn) => txn.direction === "IN").reduce((sum, txn) => sum + txn.amount, 0);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-11 履约收付 · {contract.name}</h1>
      <div className="grid grid-cols-3 gap-3 text-sm">
        <section className="card p-3">计划 {contract.plans.length} 项</section>
        <section className="card p-3">已入账 {yuan(received)}</section>
        <section className="card p-3">发票 {contract.invoices.length} 张</section>
      </div>
      <Section title="履约计划">
        {contract.plans.map((plan) => <div key={plan.id} className="flex justify-between border-t py-1 text-sm"><span>{plan.title} · {plan.due}</span><span>{plan.confirmed ? "已确认" : "待确认"} {yuan(plan.amount)}</span></div>)}
        <div className="mt-2"><PostButton url={`/api/v3/contracts/${id}/performance-plan`} payload={{ itemIds: contract.plans.map((plan) => plan.id) }} label="确认全部计划项" /></div>
      </Section>
      <Section title="收付登记（凭证号幂等）">
        <JsonForm url="/api/v3/finance/transactions" submitLabel="登记收付" fields={[
          { name: "contractId", label: "合同", options: [{ value: id, label: contract.contractNo }] },
          { name: "direction", label: "方向", options: [{ value: "IN", label: "收款" }, { value: "OUT", label: "付款" }] },
          { name: "amount", label: "金额", placeholder: "10000" },
          { name: "voucherNo", label: "凭证号", placeholder: "AR-2026-1212" },
          { name: "date", label: "日期", placeholder: "2026-12-12" },
        ]} />
      </Section>
      <PostButton url={`/api/v3/contracts/${id}/close`} label="结清" />
    </div>
  );
}

export async function Reports({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-12 风险报告与履约问题</h1>
      <Section title="在办问题">
        <div className="mb-2 text-sm text-slate-500">华南经销商协议有一条未关闭的延迟验收问题。新报告会通知法务并开始 24 小时送达跟踪。</div>
        <JsonForm url="/api/v3/risk/reports" submitLabel="提交风险报告" fields={[{ name: "contractId", label: "合同", options: bundle.contracts.slice(0, 8).map((contract) => ({ value: contract.id, label: contract.name })) }, { name: "facts", label: "事实", placeholder: "发现对方拒付进度款" }]} />
      </Section>
      <ul className="text-sm">{bundle.contracts.filter((c) => c.id === "c-dealer").map((c) => <li key={c.id}>{c.name} 履约中，存在资信告警。</li>)}</ul>
    </div>
  );
}

export async function Counterparties({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const quotaDay = bundle.configs.find((item) => item.key === "qcc.dailyQuota")?.value;
  const used = bundle.configs.find((item) => item.key === "qcc.usedDay")?.value;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-13 相对方档案与资信监控</h1>
      <p className="text-sm text-slate-500">签约前查询 + 重点主体每日监控。日配额 {used}/{quotaDay}。高风险可强制加签法务。失败不阻断提交。</p>
      <div className="grid grid-cols-2 gap-3">
        {bundle.snapshots.map((snap) => (
          <section key={snap.id} className="card p-4 text-sm">
            <div className="font-semibold">{snap.counterparty.name}</div>
            <div>{snap.status} · 失信 {snap.dishonest} · 经营异常 {snap.abnormal} · {snap.highRisk ? "高风险" : "无高风险"}</div>
            <p className="text-xs text-slate-500">{snap.summary}</p>
          </section>
        ))}
      </div>
      <Section title="告警">
        {bundle.alerts.map((alert) => (
          <div key={alert.id} className="mb-2 text-sm">
            <b>{alert.counterparty.name}</b> {alert.title} · {alert.status}
            <div className="mt-1"><PostButton url={`/api/v3/counterparty/${alert.id}/dispose`} payload={{ status: "ACKED", reason: "已通知经办人限制发货" }} label="签收告警" tone="ghost" /></div>
          </div>
        ))}
      </Section>
      <PostButton url="/api/v3/counterparty/due-diligence" payload={{ counterpartyId: "cp-weichai", contractId: "c-weichai" }} label="刷新潍柴资信（计入配额）" />
    </div>
  );
}

export async function Search({ userId, q = "" }: { userId: string; q?: string }) {
  const [rows, mode] = await Promise.all([ledger(userId), getUiMode(userId)]);
  const visible = rows.filter((contract) => contract.access !== "NONE" && contract.name);
  const matched = visible.filter((contract) => !q || contract.name.includes(q) || contract.contractNo.includes(q) || contract.counterparty.includes(q));
  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-14 台账检索借阅</div>
          <h1 className="text-lg font-semibold">合同台账</h1>
          <p className="text-sm text-slate-500">可见 {matched.length} 份。无权合同在查询时滤除，两种视图都不会画出它们。</p>
        </div>
        <ModeToggle mode={mode} />
      </div>
      <form className="mb-3"><input name="q" defaultValue={q} className="field max-w-md" placeholder="名称 / 编号 / 相对方" /></form>
      <ContractLedger mode={mode} rows={matched} />
    </div>
  );
}

export async function RiskLedger({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  if (bundle.actor.roleCode === "ROLE-12") return <Denied access="REDACTED" />;
  return (
    <div>
      <h1 className="mb-3 text-lg font-semibold">M-15 风险台账治理</h1>
      <section className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs"><tr><th className="px-3 py-2">规则</th><th>等级</th><th>状态</th><th>标题</th></tr></thead>
          <tbody>
            {bundle.risks.map((risk) => (
              <tr key={risk.id} className="border-t"><td className="px-3 py-2">{risk.ruleCode}</td><td>{risk.level}</td><td>{risk.status}</td><td>{risk.title}{risk.aiIncomplete ? " · AI 未完成" : ""}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export async function Efficiency({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const byStatus = bundle.contracts.reduce<Record<string, number>>((acc, contract) => ({ ...acc, [contract.status]: (acc[contract.status] || 0) + 1 }), {});
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-16 经营效率看板</h1>
      <div className="grid grid-cols-4 gap-3">
        {Object.entries(byStatus).map(([status, count]) => <section key={status} className="card p-3 text-sm"><div className="text-xs text-slate-400">{status}</div><b className="text-2xl">{count}</b></section>)}
      </div>
      <p className="text-sm text-slate-500">在途合同 {bundle.contracts.filter((c) => !["CLOSED", "VOIDED", "REJECTED"].includes(c.status)).length} 份。平均审批周期见工作台，口径为已完成任务的工作日跨度。</p>
    </div>
  );
}

export async function Formality({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const personal = bundle.actor.roleCode === "ROLE-10" || bundle.actor.roleCode === "ROLE-11";
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-17 审批质量与形式化监控</h1>
      <p className="text-sm text-slate-500">SIG-01 意见雷同 0.30 · SIG-02 时长异常 0.20 · SIG-03 处置同质化 0.20 · SIG-04 结论跟随 0.15 · SIG-05 零动作 0.15 · SIG-06 阅读信号权重 {SIG_WEIGHTS["SIG-06"]}（只告警）。个人明细仅审计与被核查人可见。</p>
      <div className="grid grid-cols-2 gap-3">
        {bundle.signals.map((signal) => {
          const visible = personal || signal.userId === userId;
          const score = formalityIndex(signal).score;
          return (
            <section key={signal.id} className="card p-4 text-sm">
              <div className="flex justify-between"><b>{visible ? signal.userName : "汇总对象"}</b><span className={score > 0.45 ? "text-red-600" : "text-emerald-700"}>{visible ? score : "—"}</span></div>
              {visible ? <div className="mt-2 text-xs text-slate-500">01 {signal.sig01} · 02 {signal.sig02} · 03 {signal.sig03} · 04 {signal.sig04} · 05 {signal.sig05} · 06 {signal.sig06} {signal.note}</div> : <div className="text-xs">无个人明细权限</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export async function Rules({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-18 规则库 · RULE-01 至 RULE-31</h1>
      <p className="text-sm text-slate-500">发布必须双人复核，提交人不能复核自己。已发布版本才进入审查筛查，在途合同保留原快照。</p>
      <RuleEditor />
      <section className="card max-h-[640px] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50"><tr><th className="px-2 py-2">编号</th><th>问题</th><th>动作</th><th>执行</th><th>状态</th></tr></thead>
          <tbody>
            {bundle.rules.map((rule) => <tr key={rule.id} className="border-t"><td className="px-2 py-1 font-semibold">{rule.code}</td><td>{rule.question}</td><td>{rule.action}</td><td>{rule.execType}</td><td>v{rule.version} {rule.status}</td></tr>)}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export async function Learning({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-19 规则学习中心</h1>
      <Section title="候选池 / 聚类">
        {bundle.candidates.map((item) => <div key={item.id} className="text-sm">{item.cluster} · {item.title} · 支持 {item.support} · {item.status}</div>)}
      </Section>
      <Section title="回测">
        {bundle.backtests.map((item) => <div key={item.id} className="text-sm">{item.ruleCode} 样本 {item.sampleSize} 精确 {item.precision} 召回 {item.recall} · {item.conclusion}</div>)}
        <div className="mt-2"><PostButton url="/api/v3/rules/RULE-23/backtest" label="对 RULE-23 再跑回测" tone="ghost" /></div>
      </Section>
    </div>
  );
}

export async function Routes({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const k1 = bundle.configs.find((item) => item.key === "k1.exemption")?.value;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-20 路由审批配置</h1>
      <p className="text-sm">K2 金额档 &lt;10 万 / 10–50 万 / ≥50 万。未定额按预估上限。K1 豁免开关当前 <b>{k1 === "true" ? "开启" : "关闭"}</b>（{bundle.configs.find((item) => item.key === "k1.exemptionDoc")?.value}）。关闭后即使四条件满足也走完整会签。</p>
      <RouteEditor />
      {bundle.actor.roleCode === "ROLE-11" || bundle.actor.accountKind === "SUPER_ADMIN" ? (
        <div className="flex gap-2">
          <PostButton url="/api/v3/admin/config" payload={{ key: "k1.exemption", value: k1 === "true" ? "false" : "true" }} label={k1 === "true" ? "关闭简易通道豁免" : "开启简易通道豁免"} />
          <PostButton url="/api/v3/admin/config" payload={{ key: "minReadSeconds", value: "15" }} label="阅读门槛恢复 15 秒" tone="ghost" />
        </div>
      ) : <p className="text-xs text-slate-500">配置写入仅 ROLE-11。ROLE-12 不能借配置权审批。</p>}
    </div>
  );
}

export async function Org({ userId }: { userId: string }) {
  const [bundle, users, mode] = await Promise.all([dashboardBundle(userId), listUsers(), getUiMode(userId)]);
  const { CenterAdminSection } = await import("./center-admin");
  const deptModes = parseDeptModes(bundle.configs.find((item) => item.key === "org.deptMode")?.value);
  const matrix = readAclMatrix(bundle.configs.find((item) => item.key === "acl.matrix")?.value);
  const members = users.map((user) => ({ id: user.id, name: user.name, title: user.title, roleCode: user.roleCode, departmentId: user.departmentId, departmentName: user.department.name }));
  const departments = [...new Map(members.map((user) => [user.departmentId, user.departmentName])).entries()]
    .map(([id, name]) => ({
      id,
      name,
      mode: deptModes[id] || "oa" as const,
      members: members.filter((user) => user.departmentId === id && ["ROLE-01", "ROLE-02", "ROLE-03"].includes(user.roleCode)),
    }))
    .filter((dept) => dept.members.length);
  const canEditMatrix = bundle.actor.roleCode === "ROLE-11" || bundle.actor.accountKind === "SUPER_ADMIN";
  const matrixVersion = Number(bundle.configs.find((item) => item.key === "acl.matrix.version")?.value || 0);
  const canEditDept = bundle.actor.roleCode === "ROLE-11" || bundle.actor.roleCode === "ROLE-12";
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-21 组织权限</div>
          <h1 className="text-lg font-semibold">角色与权限配置</h1>
          <p className="text-sm text-slate-500">法人 × 角色 × 参与关系。多中心登录默认关闭；开启后按登录中心隔离。ROLE-12 默认无正文、附件、金额。中心管理员只能管理本中心用户、角色白名单和进入本中心的授权。ROLE-11 / ROLE-12 不能产生业务审批结论。</p>
        </div>
        <ModeToggle mode={mode} />
      </div>
      <CenterAdminSection userId={userId} />
      {mode === "visual" ? (
        <OrgBoard
          departments={departments}
          users={members}
          matrix={matrix}
          actorRole={bundle.actor.roleCode}
          canEditMatrix={canEditMatrix}
          matrixVersion={matrixVersion}
          canEditDept={canEditDept}
          syncSummary={bundle.syncs[0]?.summary || ""}
        />
      ) : (
        <div className="space-y-3">
          <section className="card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-1.5 font-medium">角色</th>
                  <th className="px-2 py-1.5 font-medium">姓名</th>
                  <th className="px-2 py-1.5 font-medium">职务</th>
                  <th className="px-2 py-1.5 font-medium">部门</th>
                </tr>
              </thead>
              <tbody>
                {members.map((user) => (
                  <tr key={user.id} className="border-t border-slate-100">
                    <td className="px-2 py-1">{user.roleCode}</td>
                    <td className="px-2 py-1">{user.name}</td>
                    <td className="px-2 py-1">{user.title}</td>
                    <td className="px-2 py-1">{user.departmentName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <AclMatrix initial={matrix} initialRole={bundle.actor.roleCode === "NONE" ? "ROLE-01" : bundle.actor.roleCode} canEdit={canEditMatrix} variant="table" version={matrixVersion} />
        </div>
      )}
      <PostButton url="/api/v3/admin/hr-sync" label="执行 HR 组织同步" tone="ghost" />
      <div className="text-xs text-slate-400">{bundle.syncs[0]?.summary}</div>
    </div>
  );
}

export async function Whitelist({ userId }: { userId: string }) {
  const { prisma } = await import("@/server/db");
  const fields = await prisma.whitelistField.findMany();
  return (
    <div>
      <h1 className="mb-2 text-lg font-semibold">M-22 模板、字典与重点客户白名单</h1>
      <p className="mb-3 text-sm text-slate-500">K1 默认可改字段。重点客户：比亚迪、潍柴、宁德时代、上汽通用五菱、长城、吉利。</p>
      <div className="flex flex-wrap gap-2">{fields.map((field) => <span key={field.id} className="tag bg-blue-50 text-action">{field.label}</span>)}</div>
      <p className="mt-3 text-xs text-slate-400">当前操作人 {userId}</p>
    </div>
  );
}

export async function Imports({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-23 历史导入（K8）</h1>
      <p className="text-sm text-slate-500">批量抽取、人工确认后标记改编基准版。校验阶段单条失败不影响其余条目；正式入库后整批可回滚，但不得误删上线后衍生业务。</p>
      {bundle.imports.map((batch) => (
        <section key={batch.id} className="card p-4 text-sm">
          <div className="font-semibold">{batch.name} · {batch.status}</div>
          {batch.items.map((item) => (
            <div key={item.id} className="mt-2 flex items-center justify-between border-t py-1">
              <span>{item.fileName} · {item.name} · {item.status}{item.baseline ? " · 基准版" : ""}</span>
              {item.status === "PENDING" ? <PostButton url={`/api/v3/import/items/${item.id}/baseline`} label="确认为基准版" /> : null}
            </div>
          ))}
          {bundle.actor.roleCode === "ROLE-11" ? <div className="mt-2"><PostButton url={`/api/v3/import/batches/${batch.id}/rollback`} payload={{ reason: "演示回滚" }} label="整批回滚" tone="danger" /></div> : null}
        </section>
      ))}
      {bundle.actor.roleCode === "ROLE-11" ? (
        <PostButton url="/api/v3/import/batches" payload={{ name: "新批次", items: [{ fileName: "新合同.pdf", name: "示例历史合同", counterparty: "比亚迪汽车工业有限公司", amount: 120000 }] }} label="再导入一个批次" tone="ghost" />
      ) : null}
    </div>
  );
}

export async function Handover({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-24 人员交接与委托</h1>
      <p className="text-sm text-slate-500">一键把经办人在途合同和未完成任务交给接任者。委托目标必须在有效授权内。</p>
      <Section title="交接记录">{bundle.handovers.map((item) => <div key={item.id} className="text-sm">{item.fromId} → {item.toId} · {item.reason}</div>)}{!bundle.handovers.length ? <div className="text-sm text-slate-400">还没有交接。</div> : null}</Section>
      {bundle.actor.roleCode === "ROLE-11" ? <PostButton url="/api/v3/admin/handover" payload={{ fromId: "user-wang", toId: "user-li", contractIds: ["c-geely"], reason: "经办人休假，业务负责人暂代" }} label="把吉利培训协议交接给李卫东" /> : <p className="text-xs">切换到林元稳（ROLE-11）执行交接。</p>}
    </div>
  );
}

export async function Ops({ userId }: { userId: string }) {
  const bundle = await dashboardBundle(userId);
  const quota = bundle.configs.filter((item) => item.key.startsWith("qcc."));
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-25 运维集成监控</h1>
      <p className="text-sm text-slate-500">LLM、企查查、钉钉、HR、OCR 都有本地适配器。外部地址留空时走本地实现；超时或失败降级且不阻断起草。ROLE-12 无正文权。</p>
      <div className="grid grid-cols-2 gap-3 text-sm">
        {quota.map((item) => <section key={item.key} className="card p-3"><div className="text-xs text-slate-400">{item.key}</div><b>{item.value}</b></section>)}
      </div>
      <Section title="审计">
        {bundle.audits.slice(0, 8).map((event) => <div key={event.id} className="border-t py-1 text-xs">{event.action} · {event.detail}</div>)}
      </Section>
      <PostButton url="/api/v3/admin/hr-sync" label="HR 同步" tone="ghost" />
      <PostButton url="/api/v3/admin/config" payload={{ key: "qcc.dailyQuota", value: "200" }} label="重置日配额 200" tone="ghost" />
    </div>
  );
}
