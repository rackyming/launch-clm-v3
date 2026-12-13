import Link from "next/link";
import { ApprovalPanel } from "@/components/approval-flow";
import { JsonForm, PostButton, ReadGate } from "@/components/client";
import { DrillHeader } from "@/components/drill-header";
import { ContractLedger } from "@/components/ledger";
import { AclMatrix } from "@/components/acl-matrix";
import { ModeToggle } from "@/components/mode-toggle";
import { OrgBoard } from "@/components/org-board";
import { Section, yuan } from "@/components/ui";
import { parseDeptModes, readAclMatrix } from "@/domain/acl-matrix";
import { accessLevel } from "@/domain/permissions";
import { formalityIndex } from "@/domain/formality";
import { ArchiveCaseForm, HandoverForm, ImportWorkbench, RollbackButton, SealActions, SignConfirm, WhitelistEditor } from "@/components/journey-client";
import { RuleEditor, RouteEditor } from "@/components/governance-editors";
import { moduleVerbs } from "@/server/access";
import { efficiencyBoard, listBorrow, opsHealth } from "@/server/journey";
import { dashboardBundle, contractDetail, ledger, listUsers } from "@/server/queries";
import { getUiMode } from "@/server/ui-mode";
import { prisma } from "@/server/db";
import { Denied } from "./initiate";
import { SIG_WEIGHTS } from "@/domain/catalog";

function money(actor: { id: string; roleCode: string; departmentId: string; legalEntityId: string; accountKind?: string | null }, contract: { id: string; ownerId: string; departmentId: string; legalEntityId: string; approvalAmount: number | null }, centerWide = false) {
  const access = accessLevel(actor, { ...contract, assigneeIds: [contract.ownerId] }, new Date(), null, centerWide);
  return access === "FULL" ? yuan(contract.approvalAmount) : "无金额权";
}

function Lock({ label }: { label: string }) {
  return <span className="text-xs text-muted">🔒 {label}</span>;
}

export async function Detail({ userId, id, back }: { userId: string; id: string; back?: string }) {
  const [detail, mode, people, verbs] = await Promise.all([contractDetail(userId, id), getUiMode(userId), listUsers(), moduleVerbs(userId, "M-03")]);
  const write = await moduleVerbs(userId, "M-02");
  const review = await moduleVerbs(userId, "M-04");
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const business = contract.instances.flatMap((instance) => instance.tasks).find((task) => task.assigneeId === userId && task.status === "PENDING" && task.kind === "BUSINESS");
  const chain = [
    ...contract.relationsIn.map((rel) => `${rel.type} ← ${rel.fromId}`),
    ...contract.relationsOut.map((rel) => `${rel.type} → ${rel.toId}`),
  ];
  return (
    <div className="space-y-3">
      <DrillHeader eyebrow="M-03 合同详情" title={contract.name} back={back} meta={`${contract.contractNo} · ${contract.statusLabel} · ${contract.currentNode} · ${contract.owner.name} · ${contract.department.name}`} />
      <div className="flex justify-end"><ModeToggle mode={mode} /></div>
      <ApprovalPanel
        mode={mode}
        currentNode={contract.currentNode}
        tasks={contract.instances.flatMap((instance) => instance.tasks).map((task) => ({
          nodeCode: task.nodeCode, nodeName: task.nodeName, status: task.status, assigneeId: task.assigneeId, roleCode: task.roleCode, kind: task.kind,
        }))}
        opinions={detail.opinions.map((opinion) => ({
          userId: opinion.userId, kind: opinion.kind, hidden: opinion.hidden, conclusion: opinion.hidden ? "" : opinion.conclusion, reason: opinion.hidden ? null : opinion.reason, userName: opinion.userName, userTitle: opinion.userTitle,
        }))}
        people={people.map((person) => ({ id: person.id, name: person.name, roleCode: person.roleCode, title: person.title }))}
      />
      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <section className="card p-3"><div className="text-xs text-muted">金额档</div><b>{contract.tierLabel}</b><div>{yuan(contract.approvalAmount)}</div></section>
        <section className="card p-3"><div className="text-xs text-muted">相对方</div><b>{contract.parties[0]?.counterparty.name}</b></section>
        <section className="card p-3"><div className="text-xs text-muted">定稿锁</div><b>{contract.finalCode || contract.locks[0]?.code || "未定稿"}</b></section>
        <section className="card p-3"><div className="text-xs text-muted">关系链</div><b>{chain.length ? chain.join("；") : contract.relationType}</b></section>
      </div>
      <Section title="正文"><pre className="whitespace-pre-wrap text-sm leading-6">{contract.bodyText}</pre></Section>
      <section className="card space-y-3 p-4 text-sm">
        <h2 className="font-semibold">主链路操作</h2>
        {contract.ownerId === userId && write.verbs.write ? (
          <JsonForm url={`/api/v3/contracts/${id}/withdraw`} submitLabel="撤回" fields={[{ name: "reason", label: "撤回原因", placeholder: "尚未产生审批动作时才可撤回" }]} />
        ) : <Lock label="撤回仅对经办人且具备发起写入权时显示" />}
        {business ? (
          <ReadGate contractId={id} taskId={business.id} initialMs={detail.session?.elapsedMs || 0} requiredMs={15000} expandedInitial={!!detail.session?.contextExpanded}>
            <JsonForm url={`/api/v3/approvals/${id}/business`} submitLabel="业务线审阅" fields={[
              { name: "taskId", label: "", type: "hidden", value: business.id },
              { name: "conclusion", label: "结论", options: [{ value: "AGREE", label: "同意" }, { value: "RETURN", label: "退回" }] },
              { name: "reason", label: "原因", placeholder: "退回时必填" },
            ]} />
          </ReadGate>
        ) : <p className="text-xs text-muted">当前账号没有这份合同的业务线审阅待办。</p>}
        {review.verbs.review ? <PostButton url={`/api/v3/contracts/${id}/final-lock`} label="定稿锁" /> : <Lock label="定稿锁需要审查权" />}
      </section>
      <div className="flex flex-wrap gap-2">
        <Link className="btn btn-ghost" href={`/m/04?id=${id}&back=${encodeURIComponent(back || "/m/03")}`}>审查</Link>
        <Link className="btn btn-ghost" href={`/m/05?id=${id}&back=${encodeURIComponent(back || "/m/03")}`}>决策</Link>
        <Link className="btn btn-ghost" href={`/m/07?id=${id}&back=${encodeURIComponent(back || "/m/03")}`}>比对</Link>
        <Link className="btn btn-ghost" href={`/m/11?id=${id}&back=${encodeURIComponent(back || "/m/03")}`}>履约</Link>
      </div>
      {verbs.verbs.read ? null : null}
    </div>
  );
}

export async function Seal({ userId, id }: { userId: string; id?: string }) {
  const [bundle, verbs, sign] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-09"), moduleVerbs(userId, "M-09")]);
  const ready = bundle.contracts.filter((contract) => ["FINAL_LOCKED", "SEALING", "ARCHIVING"].includes(contract.status) || contract.currentNode === "NODE-09");
  const mine = await prisma.approvalTask.findMany({ where: { assigneeId: userId, status: "PENDING", kind: "SIGN" }, include: { contract: true } });
  const ledgerRows = id
    ? await prisma.sealRecord.findMany({ where: { contractId: id }, orderBy: { createdAt: "desc" }, include: { contract: { select: { name: true, contractNo: true } } } })
    : await prisma.sealRecord.findMany({ where: { contractId: { in: ready.map((contract) => contract.id).concat(["__none__"]) } }, orderBy: { createdAt: "desc" }, take: 30, include: { contract: { select: { name: true, contractNo: true } } } });
  const focus = id ? ready.filter((contract) => contract.id === id) : ready;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-09 用印与签署</h1>
      <p className="text-sm text-muted">待用印、已用印和被阻断分开看。打印后在本页展示逐页码和页锁。</p>
      {sign.verbs.approve ? (
        <Section title="待我签署">
          {mine.map((task) => (
            <div key={task.id} className="border-t py-2 text-sm">
              <div className="font-semibold">{task.contract.name}</div>
              <div className="text-xs text-muted">{task.contract.contractNo}</div>
              <SignConfirm contractId={task.contractId} />
            </div>
          ))}
          {!mine.length ? <p className="text-sm text-muted">没有待签署的授权。</p> : null}
        </Section>
      ) : null}
      {focus.map((contract) => (
        <section key={contract.id} className="card p-4 text-sm">
          <div className="font-semibold">{contract.name}</div>
          <div className="text-xs text-muted">{contract.contractNo} · {contract.finalCode || "未定稿"} · {money(bundle.actor, contract, bundle.centerWide)}</div>
          <SealActions contractId={contract.id} canWrite={verbs.verbs.write && contract.ownerId !== userId} />
        </section>
      ))}
      {!focus.length ? <div className="card p-6 text-sm">没有待用印合同。</div> : null}
      <Section title="用印台账">
        {ledgerRows.map((row) => <div key={row.id} className="border-t py-1 text-sm">{row.createdAt.toISOString().slice(0, 10)} · {row.contract.contractNo} · {row.copies} 份 / {row.pages} 页 · {row.note || "无备注"}</div>)}
        {!ledgerRows.length ? <p className="text-sm text-muted">还没有用印记录。</p> : null}
      </Section>
    </div>
  );
}

export async function Archive({ userId, id, back }: { userId: string; id?: string; back?: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-10")]);
  const queue = bundle.contracts.filter((contract) => ["SEALING", "ARCHIVING"].includes(contract.status) || ["NODE-09", "NODE-10"].includes(contract.currentNode || ""));
  if (!id) {
    return (
      <div className="space-y-3">
        <h1 className="text-lg font-semibold">M-10 回传归档</h1>
        <p className="text-sm text-muted">签署中和归档中的可见合同。点进个案再做逐页比对和验收。</p>
        {queue.map((contract) => {
          const due = contract.plans[0]?.due;
          const late = due && due < new Date().toISOString().slice(0, 10);
          return (
            <Link key={contract.id} href={`/m/10?id=${contract.id}&back=${encodeURIComponent("/m/10")}`} className="card block p-4 text-sm">
              <div className="font-semibold">{contract.name}</div>
              <div className="text-xs text-muted">{contract.contractNo} · {contract.status} · {contract.currentNode}{late ? " · ! 计划已过期" : ""}</div>
            </Link>
          );
        })}
        {!queue.length ? <div className="card p-6 text-sm">没有待归档合同。</div> : null}
      </div>
    );
  }
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied) return <Denied access={detail?.scopeDenied ? "SCOPE" : "NONE"} />;
  const contract = detail.contract;
  const batch = contract.printBatches[0];
  const expected = batch ? JSON.parse(batch.pagesJson) as { page: number; qr: string }[] : [];
  const locations = [...new Set(contract.archives.map((archive) => archive.location).filter((item): item is string => !!item))];
  const configured = bundle.configs.find((item) => item.key === "archive.locations")?.value?.split(",").map((item) => item.trim()).filter(Boolean) || [];
  const gaps = await import("@/server/engine").then((mod) => mod.closeGaps(id));
  return (
    <div className="space-y-3">
      <DrillHeader eyebrow="M-10 回传归档" title={contract.name} back={back || "/m/10"} meta={`${contract.contractNo} · ${contract.currentNode}`} />
      {contract.scans.length ? (
        <section className="card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs text-muted"><tr><th className="px-3 py-2">页</th><th>结果</th><th>说明</th></tr></thead>
            <tbody>{contract.scans.map((scan) => <tr key={scan.id} className="border-t border-line"><td className="px-3 py-2">{scan.pageNo}</td><td>{scan.result === "DIFF" ? "! 差异" : scan.result}</td><td>{scan.note}</td></tr>)}</tbody>
          </table>
        </section>
      ) : null}
      {verbs.verbs.write ? <ArchiveCaseForm contractId={id} locations={[...configured, ...locations]} expected={expected} /> : <Lock label="归档写入需要 M-10 写权限" />}
      {verbs.verbs.write && contract.archives.some((archive) => archive.status === "ARCHIVED") ? (
        <section className="card p-4 text-sm">
          <h2 className="font-semibold">结清前置</h2>
          {gaps.length ? <ul>{gaps.map((gap) => <li key={gap}>! {gap}</li>)}</ul> : <p>前置条件已满足。</p>}
          {!gaps.length ? <PostButton url={`/api/v3/contracts/${id}/close`} label="结清" nextHref="/m/10" /> : null}
        </section>
      ) : null}
    </div>
  );
}

export async function Performance({ userId, id, back }: { userId: string; id?: string; back?: string }) {
  const verbs = await moduleVerbs(userId, "M-11");
  if (!id) {
    const bundle = await dashboardBundle(userId);
    const rows = bundle.contracts.filter((contract) => contract.status === "PERFORMING" || contract.currentNode === "NODE-11" || contract.plans.length);
    return (
      <div className="space-y-3">
        <h1 className="text-lg font-semibold">M-11 履约清单</h1>
        {rows.map((contract) => {
          const overdue = contract.plans.filter((plan) => !plan.confirmed && plan.due < new Date().toISOString().slice(0, 10)).length;
          const received = 0;
          return (
            <Link key={contract.id} className="card block p-4 text-sm" href={`/m/11?id=${contract.id}&back=${encodeURIComponent("/m/11?drill=mine")}`}>
              <div className="font-semibold">{contract.name}</div>
              <div className="text-xs text-muted">{contract.contractNo} · 计划 {contract.plans.length} · {overdue ? `! 逾期 ${overdue}` : "计划未逾期"} · {money(bundle.actor, contract, bundle.centerWide)}</div>
              <span className="hidden">{received}</span>
            </Link>
          );
        })}
        {!rows.length ? <div className="card p-6 text-sm">没有履约中的合同。</div> : null}
      </div>
    );
  }
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const received = contract.finances.filter((txn) => txn.direction === "IN").reduce((sum, txn) => sum + txn.amount, 0);
  const paid = contract.finances.filter((txn) => txn.direction === "OUT").reduce((sum, txn) => sum + txn.amount, 0);
  const gaps = await import("@/server/engine").then((mod) => mod.closeGaps(id));
  return (
    <div className="space-y-3">
      <DrillHeader eyebrow="M-11 履约收付" title={contract.name} back={back || "/m/11"} />
      <div className="grid grid-cols-3 gap-3 text-sm">
        <section className="card p-3">计划 {contract.plans.length} 项</section>
        <section className="card p-3">已入账 {yuan(received)} / 已付出 {yuan(paid)}</section>
        <section className="card p-3">发票 {contract.invoices.length} 张 · 未开 {contract.invoices.filter((invoice) => invoice.status !== "ISSUED").length}</section>
      </div>
      <Section title="履约计划">
        {contract.plans.map((plan) => <div key={plan.id} className="flex justify-between border-t border-line py-1 text-sm"><span>{plan.title} · {plan.due}</span><span>{plan.confirmed ? "已确认" : plan.due < new Date().toISOString().slice(0, 10) ? "! 逾期" : "待确认"} {yuan(plan.amount)}</span></div>)}
        {verbs.verbs.write || verbs.verbs.review ? <div className="mt-2"><PostButton url={`/api/v3/contracts/${id}/performance-plan`} payload={{ itemIds: contract.plans.map((plan) => plan.id) }} label="确认全部计划项" /></div> : <Lock label="确认计划需要履约写入或审查权" />}
      </Section>
      <Section title="收付登记">
        {verbs.verbs.write || verbs.verbs.review ? (
          <JsonForm url="/api/v3/finance/transactions" submitLabel="登记收付" fields={[
            { name: "contractId", label: "合同", options: [{ value: id, label: contract.contractNo }] },
            { name: "direction", label: "方向", options: [{ value: "IN", label: "收款" }, { value: "OUT", label: "付款" }] },
            { name: "amount", label: "金额", placeholder: "10000" },
            { name: "voucherNo", label: "凭证号" },
            { name: "date", label: "日期", placeholder: new Date().toISOString().slice(0, 10) },
          ]} />
        ) : <Lock label="收付登记需要履约权" />}
      </Section>
      <Section title="结清前置">
        {gaps.length ? gaps.map((gap) => <div key={gap}>! {gap}</div>) : <div>可以结清。</div>}
        {!gaps.length && (verbs.verbs.write || verbs.verbs.review) ? <PostButton url={`/api/v3/contracts/${id}/close`} label="结清" /> : null}
      </Section>
    </div>
  );
}

export async function Reports({ userId }: { userId: string }) {
  const [bundle, listed, verbs] = await Promise.all([dashboardBundle(userId), import("@/server/journey").then((mod) => mod.listReports(userId)), moduleVerbs(userId, "M-12")]);
  const contracts = bundle.contracts.map((contract) => ({ id: contract.id, name: contract.name, contractNo: contract.contractNo }));
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-12 风险报告</h1>
      <section className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-xs text-muted"><tr><th className="px-3 py-2">合同</th><th>状态</th><th>送达</th></tr></thead>
          <tbody>
            {listed.reports.map((report) => (
              <tr key={report.id} className="border-t border-line">
                <td className="px-3 py-2"><Link href={`/m/12?id=${report.contractId}`}>{report.contract.contractNo}</Link><div className="text-xs text-muted">{report.facts}</div></td>
                <td>{report.status}{report.overdue ? " · ! 超过 24 小时未送达" : ""}</td>
                <td className="space-x-2 text-xs">
                  {verbs.verbs.write && report.status === "OPEN" ? <PostButton url={`/api/v3/risk/reports/${report.id}/status`} payload={{ status: "TRACKING" }} label="标记送达" tone="ghost" /> : null}
                  {verbs.verbs.write && report.status !== "CLOSED" ? <PostButton url={`/api/v3/risk/reports/${report.id}/status`} payload={{ status: "CLOSED" }} label="关闭" tone="ghost" /> : null}
                </td>
              </tr>
            ))}
            {!listed.reports.length ? <tr><td className="px-3 py-4 text-muted" colSpan={3}>还没有风险报告。</td></tr> : null}
          </tbody>
        </table>
      </section>
      {verbs.verbs.write ? (
        <Section title="提交报告">
          <JsonForm url="/api/v3/risk/reports" submitLabel="提交风险报告" fields={[
            { name: "contractId", label: "可见合同", options: contracts.map((contract) => ({ value: contract.id, label: `${contract.contractNo} ${contract.name}` })) },
            { name: "facts", label: "事实", placeholder: "发生了什么、影响哪一笔收付" },
          ]} />
        </Section>
      ) : <Lock label="提交报告需要 M-12 写入权" />}
    </div>
  );
}

export async function Counterparties({ userId, focus }: { userId: string; focus?: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-13")]);
  const quotaDay = bundle.configs.find((item) => item.key === "qcc.dailyQuota")?.value;
  const used = bundle.configs.find((item) => item.key === "qcc.usedDay")?.value;
  const parties = await prisma.counterparty.findMany({
    where: { parties: { some: { contractId: { in: bundle.contracts.map((contract) => contract.id).concat(["__none__"]) } } } },
    include: { parties: { include: { contract: { select: { id: true, name: true, contractNo: true } } } }, snapshots: { orderBy: { createdAt: "desc" }, take: 3 } },
  });
  const selected = focus ? parties.find((party) => party.id === focus) : null;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-13 相对方档案与资信监控</h1>
      <p className="text-sm text-muted">日配额 {used || 0}/{quotaDay || "—"}。刷新和签收都写在各自的卡片上。</p>
      {selected ? (
        <Section title={selected.name}>
          <div className="text-sm">{selected.uscc} · {selected.status}</div>
          {selected.parties.map((link) => <div key={link.id} className="text-sm"><Link href={`/m/03?id=${link.contract.id}`}>{link.contract.contractNo} {link.contract.name}</Link></div>)}
          {selected.snapshots.map((snap) => <div key={snap.id} className="text-xs text-muted">{snap.createdAt.toISOString().slice(0, 10)} · {snap.summary}</div>)}
        </Section>
      ) : null}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {parties.map((party) => {
          const contract = party.parties[0]?.contract;
          return (
            <section key={party.id} className="card p-4 text-sm">
              <Link className="font-semibold" href={`/m/13?focus=${party.id}`}>{party.name}</Link>
              <div>{party.status}</div>
              {verbs.verbs.write && contract ? <div className="mt-2"><PostButton url="/api/v3/counterparty/due-diligence" payload={{ counterpartyId: party.id, contractId: contract.id }} label="刷新资信" tone="ghost" /></div> : null}
            </section>
          );
        })}
      </div>
      <Section title="告警">
        {bundle.alerts.map((alert) => (
          <AlertRow key={alert.id} id={alert.id} title={`${alert.counterparty.name} ${alert.title}`} status={alert.status} canDispose={verbs.verbs.review || verbs.verbs.write} />
        ))}
        {!bundle.alerts.length ? <p className="text-sm text-muted">没有可见告警。</p> : null}
      </Section>
    </div>
  );
}

function AlertRow({ id, title, status, canDispose }: { id: string; title: string; status: string; canDispose: boolean }) {
  return (
    <div className="mb-2 text-sm">
      <b>{title}</b> · {status}
      {canDispose ? <DisposeAlert id={id} /> : <div className="text-xs text-muted">🔒 签收需要资信审查或写入权</div>}
    </div>
  );
}

function DisposeAlert({ id }: { id: string }) {
  return <JsonForm url={`/api/v3/counterparty/${id}/dispose`} submitLabel="签收" fields={[{ name: "status", label: "处置", options: [{ value: "ACKED", label: "签收" }, { value: "FALSE_POSITIVE", label: "误报" }, { value: "CLOSED", label: "关闭" }] }, { name: "reason", label: "理由", placeholder: "必填" }]} />;
}

export async function Search({ userId, q = "", status = "", tier = "", dept = "" }: { userId: string; q?: string; status?: string; tier?: string; dept?: string }) {
  const [rows, mode, verbs, borrows] = await Promise.all([ledger(userId), getUiMode(userId), moduleVerbs(userId, "M-14"), listBorrow(userId)]);
  const visible = rows.filter((contract) => contract.access !== "NONE" && contract.name);
  const departments = [...new Set(visible.map((contract) => contract.departmentName).filter(Boolean))];
  const matched = visible.filter((contract) => (!q || contract.name.includes(q) || contract.contractNo.includes(q) || contract.counterparty.includes(q)) && (!status || contract.statusLabel === status || contract.amountTier === status) && (!tier || contract.amountTier === tier) && (!dept || contract.departmentName === dept));
  const statuses = [...new Set(visible.map((contract) => contract.statusLabel))];
  const tiers = [...new Set(visible.map((contract) => contract.amountTier).filter(Boolean))] as string[];
  return (
    <div className="space-y-3">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-14 台账检索借阅</div>
          <h1 className="text-lg font-semibold">合同台账</h1>
          <p className="text-sm text-muted">可见 {matched.length} 份。</p>
        </div>
        <ModeToggle mode={mode} />
      </div>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} className="field max-w-md" placeholder="名称 / 编号 / 相对方" />
        <select name="status" defaultValue={status} className="field !w-auto"><option value="">状态</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select>
        <select name="tier" defaultValue={tier} className="field !w-auto"><option value="">金额档</option>{tiers.map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <select name="dept" defaultValue={dept} className="field !w-auto"><option value="">部门</option>{departments.map((item) => <option key={item}>{item}</option>)}</select>
        <button className="btn btn-ghost" type="submit">筛选</button>
      </form>
      <ContractLedger mode={mode} rows={matched} />
      <Section title="借阅与核销">
        {borrows.rows.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
            <span>{row.contractNo} {row.contractName} · {row.userName} · {row.status} · 至 {row.until}</span>
            <span className="flex gap-2">
              {verbs.verbs.write && row.status === "PENDING" ? <PostButton url={`/api/v3/borrow/${row.id}/decide`} payload={{ decision: "APPROVE" }} label="批准" tone="ghost" /> : null}
              {row.status === "APPROVED" ? <PostButton url={`/api/v3/borrow/${row.id}/return`} label="归还" tone="ghost" /> : null}
              {verbs.verbs.write && row.status === "RETURNED" ? <JsonForm url={`/api/v3/borrow/${row.id}/writeoff`} submitLabel="核销" fields={[{ name: "note", label: "核销说明" }]} /> : null}
            </span>
          </div>
        ))}
        <JsonForm url="/api/v3/borrow" submitLabel="申请借阅" fields={[
          { name: "contractId", label: "合同", options: visible.slice(0, 40).map((contract) => ({ value: contract.id, label: `${contract.contractNo} ${contract.name}` })) },
          { name: "purpose", label: "用途" },
          { name: "until", label: "归还日期", placeholder: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) },
        ]} />
      </Section>
    </div>
  );
}

export async function RiskLedger({ userId, focus }: { userId: string; focus?: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-15")]);
  if (bundle.actor.roleCode === "ROLE-12" && bundle.actor.accountKind !== "SUPER_ADMIN") return <Denied access="REDACTED" />;
  const levels = ["HIGH", "MID", "LOW", "BLOCK"];
  const selected = bundle.risks.find((risk) => risk.id === focus);
  const logs = selected ? await prisma.dispositionLog.findMany({ where: { riskItemId: selected.id }, orderBy: { createdAt: "desc" } }) : [];
  const clause = selected?.clauseRef ? await prisma.clause.findFirst({ where: { contractId: selected.contractId, no: selected.clauseRef } }) : null;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-15 风险台账</h1>
      <div className="flex flex-wrap gap-2 text-xs">
        {levels.map((level) => <Link key={level} className="rounded-full border border-line px-2 py-1" href={`/m/15?drill=${level}`}>{level}</Link>)}
        <Link className="rounded-full border border-line px-2 py-1" href="/m/15?drill=PENDING">待处置</Link>
        <Link className="rounded-full border border-line px-2 py-1" href="/m/15?drill=ESCALATED">已升级</Link>
        <Link className="rounded-full border border-line px-2 py-1" href="/m/15?drill=RESOLVED">已关闭</Link>
      </div>
      <section className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-xs text-muted"><tr><th className="px-3 py-2">规则</th><th>等级</th><th>状态</th><th>标题</th></tr></thead>
          <tbody>
            {bundle.risks.map((risk) => (
              <tr key={risk.id} className="border-t border-line">
                <td className="px-3 py-2"><Link href={`/m/15?case=${risk.id}`}>{risk.ruleCode}</Link></td>
                <td>{risk.level}</td><td>{risk.status}</td>
                <td>{risk.title}{risk.aiIncomplete ? " · AI 未完成" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {selected ? (
        <section className="card space-y-2 p-4 text-sm">
          <h2 className="font-semibold">{selected.ruleCode} {selected.title}</h2>
          <p>{selected.detail}</p>
          {clause ? <p className="text-xs text-muted">条款原文：{clause.text}</p> : null}
          <Link href={`/m/03?id=${selected.contractId}&back=${encodeURIComponent(`/m/15?case=${selected.id}`)}`}>打开合同</Link>
          {logs.map((log) => <div key={log.id} className="text-xs text-muted">{log.createdAt.toISOString().slice(0, 16)} · {log.action} · {log.reason}</div>)}
          {verbs.verbs.write ? (
            <div className="space-y-2">
              <JsonForm url={`/api/v3/risk/items/${selected.id}/escalate`} submitLabel="升级" fields={[{ name: "reason", label: "升级理由" }]} />
              <JsonForm url={`/api/v3/risk/items/${selected.id}/close`} submitLabel="关闭" fields={[{ name: "reason", label: "关闭理由" }]} />
            </div>
          ) : <Lock label="登记、升级和关闭需要 M-15 写入权" />}
        </section>
      ) : null}
      {verbs.verbs.write ? (
        <Section title="登记风险">
          <JsonForm url="/api/v3/risk/ledger" submitLabel="登记" fields={[
            { name: "contractId", label: "合同", options: bundle.contracts.slice(0, 40).map((contract) => ({ value: contract.id, label: contract.name })) },
            { name: "ruleCode", label: "规则编号" },
            { name: "title", label: "标题" },
            { name: "level", label: "等级", options: levels.map((level) => ({ value: level, label: level })) },
            { name: "detail", label: "依据" },
          ]} />
        </Section>
      ) : null}
    </div>
  );
}

export async function Efficiency({ userId }: { userId: string }) {
  const board = await efficiencyBoard(userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-16 经营效率</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link className="card p-3 text-sm" href="/m/16?drill=all"><div className="text-xs text-muted">审批周期 P50</div><b className="text-2xl">{board.p50 ?? "暂无"}</b><div className="text-xs text-muted">天</div></Link>
        <Link className="card p-3 text-sm" href="/m/16?drill=all"><div className="text-xs text-muted">审批周期 P90</div><b className="text-2xl">{board.p90 ?? "暂无"}</b></Link>
        <Link className="card p-3 text-sm" href="/m/16?drill=high"><div className="text-xs text-muted">待办超期率</div><b className="text-2xl">{board.overdueRate}%</b><div className="text-xs text-muted">{board.late}/{board.pending}</div></Link>
        <section className="card p-3 text-sm"><div className="text-xs text-muted">已完成样本</div><b className="text-2xl">{board.sample}</b></section>
      </div>
      <Section title="阶段分布">
        {board.stages.map((stage) => <Link key={stage.key} className="mr-3 text-sm" href={`/m/16?drill=${stage.key}`}>{stage.key} {stage.count}</Link>)}
      </Section>
      <Section title="部门负载">
        {board.depts.map((dept) => <Link key={dept.name} className="block text-sm" href={`/m/16?drill=${encodeURIComponent(dept.name)}`}>{dept.name} · 在途 {dept.count} · 超期 {dept.late}</Link>)}
      </Section>
    </div>
  );
}

export async function Formality({ userId, user, contractId }: { userId: string; user?: string; contractId?: string }) {
  const bundle = await dashboardBundle(userId);
  const personal = bundle.actor.roleCode === "ROLE-10" || bundle.actor.roleCode === "ROLE-11" || bundle.actor.accountKind === "SUPER_ADMIN";
  const rows = bundle.signals.filter((signal) => !user || signal.userId === user);
  const detail = user ? await prisma.approvalTask.findMany({ where: { assigneeId: user }, include: { contract: { select: { id: true, name: true, contractNo: true } } }, take: 20, orderBy: { createdAt: "desc" } }) : [];
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-17 审批质量与形式化监控</h1>
      <p className="text-sm text-muted">SIG-01 0.30 · SIG-02 0.20 · SIG-03 0.20 · SIG-04 0.15 · SIG-05 0.15 · SIG-06 {SIG_WEIGHTS["SIG-06"]}。异常用实心角标，不靠大面积红色。</p>
      {user ? <Link className="btn btn-ghost" href="/m/17">← 返回信号</Link> : null}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {rows.map((signal) => {
          const visible = personal || signal.userId === userId;
          const score = formalityIndex(signal).score;
          const hot = score > 0.45;
          return (
            <Link key={signal.id} href={`/m/17?user=${signal.userId}`} className="card p-4 text-sm">
              <div className="flex justify-between"><b>{visible ? signal.userName : "汇总对象"}</b>{hot ? <span className="tag bg-warn-tint text-warn">! {visible ? score.toFixed(2) : ""}</span> : <span className="text-ok">{visible ? score.toFixed(2) : "—"}</span>}</div>
              {visible ? <div className="mt-2 text-xs text-muted">01 {signal.sig01} · 02 {signal.sig02} · 03 {signal.sig03} · 04 {signal.sig04} · 05 {signal.sig05} · 06 {signal.sig06} {signal.note}</div> : <div className="text-xs">无个人明细权限</div>}
            </Link>
          );
        })}
      </div>
      {user ? (
        <Section title="审批行为">
          {detail.map((task) => <Link key={task.id} className="block text-sm" href={`/m/03?id=${task.contract.id}&back=${encodeURIComponent(`/m/17?user=${user}`)}`}>{task.contract.contractNo} {task.contract.name} · {task.nodeName} · {task.status}</Link>)}
          {contractId ? null : null}
        </Section>
      ) : null}
    </div>
  );
}

export async function Rules({ userId, status, caseId }: { userId: string; status?: string; caseId?: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-18")]);
  const rows = bundle.rules.filter((rule) => !status || status === "review" ? rule.status === "PENDING_REVIEW" || rule.status === "REVIEWED" || rule.status === "DRAFT" : rule.status === status);
  const shown = status === "review" ? bundle.rules.filter((rule) => rule.status === "PENDING_REVIEW" || rule.status === "REVIEWED") : status ? bundle.rules.filter((rule) => rule.status === status) : rows;
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-18 规则库</h1>
      <div className="flex gap-2 text-xs">
        <Link className="rounded-full border border-line px-2 py-1" href="/m/18">全部</Link>
        <Link className="rounded-full border border-line px-2 py-1" href="/m/18?status=review">待复核</Link>
        <Link className="rounded-full border border-line px-2 py-1" href="/m/18?status=PUBLISHED">已发布</Link>
      </div>
      {verbs.verbs.config ? <RuleEditor /> : <Lock label="起草规则需要配置权" />}
      {bundle.rules.filter((rule) => rule.id === caseId).map((rule) => (
        <section key={rule.id} className="card space-y-2 p-4 text-sm">
          <h2 className="font-semibold">{rule.code} · 当前 v{rule.version} · {rule.status}</h2>
          <p>{rule.question}</p>
          <pre className="whitespace-pre-wrap text-xs text-muted">{rule.dsl}</pre>
          <p className="text-xs text-muted">动作 {rule.action} · 执行 {rule.execType} · 依据 {rule.basis || "未填写"}</p>
        </section>
      ))}
      <section className="card max-h-[640px] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-surface"><tr><th className="px-2 py-2">编号</th><th>问题</th><th>动作</th><th>状态</th><th></th></tr></thead>
          <tbody>
            {shown.map((rule) => {
              const self = rule.submittedBy === userId || rule.draftedBy === userId;
              return (
                <tr key={rule.id} className="border-t border-line">
                  <td className="px-2 py-1 font-semibold"><Link href={`/m/18?case=${rule.id}${status ? `&status=${status}` : ""}`}>{rule.code}</Link></td>
                  <td>{rule.question}</td>
                  <td>{rule.action}</td>
                  <td>v{rule.version} {rule.status}</td>
                  <td className="space-x-1 py-1">
                    {(verbs.verbs.review || verbs.verbs.config) && !self && rule.status === "PENDING_REVIEW" ? <PostButton url={`/api/v3/rules/${rule.id}/review`} payload={{ decision: "APPROVE", comment: "复核通过" }} label="复核通过" tone="ghost" /> : null}
                    {(verbs.verbs.review || verbs.verbs.config) && !self && rule.status === "PENDING_REVIEW" ? <PostButton url={`/api/v3/rules/${rule.id}/review`} payload={{ decision: "REJECT", comment: "驳回" }} label="驳回" tone="ghost" /> : null}
                    {verbs.verbs.config && rule.status === "REVIEWED" && rule.reviewedBy !== userId ? <PostButton url={`/api/v3/rules/${rule.id}/publish`} label="发布" /> : null}
                    {self ? <span className="text-muted">本人提交，不能复核</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export async function Learning({ userId }: { userId: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-19")]);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-19 规则学习中心</h1>
      <Section title="候选池">
        {bundle.candidates.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
            <span>{item.cluster} · {item.title} · 支持 {item.support} · {item.status}</span>
            <span className="flex gap-2">
              {verbs.verbs.config ? <PostButton url={`/api/v3/rules/${item.cluster || item.id}/backtest`} label="回测" tone="ghost" /> : null}
              {verbs.verbs.config && item.status !== "PROMOTED" ? <PostButton url={`/api/v3/rules/candidates/${item.id}/promote`} label="转规则草案" /> : null}
            </span>
          </div>
        ))}
      </Section>
      <Section title="规则回测">
        {bundle.rules.map((rule) => (
          <div key={rule.id} className="flex items-center justify-between border-t border-line py-1 text-sm">
            <span>{rule.code}</span>
            {verbs.verbs.config || verbs.verbs.review ? <PostButton url={`/api/v3/rules/${rule.code}/backtest`} label="回测" tone="ghost" /> : <Lock label="回测需要规则配置或审查权" />}
          </div>
        ))}
        {bundle.backtests.map((item) => <div key={item.id} className="text-sm">{item.ruleCode} 样本 {item.sampleSize} 精确 {item.precision} 召回 {item.recall} · {item.conclusion}</div>)}
      </Section>
      <span className="hidden">{userId}</span>
    </div>
  );
}

export async function Routes({ userId }: { userId: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-20")]);
  const routes = await prisma.routeConfig.findMany({ where: { line: "AMOUNT" }, orderBy: { minAmount: "asc" } });
  const k1 = bundle.configs.find((item) => item.key === "k1.exemption")?.value;
  const live = routes.filter((row) => row.status === "PUBLISHED");
  const summary = live.length ? live.map((row) => row.label || `${row.minAmount}–${row.maxAmount ?? "不封顶"}`).join(" / ") : "尚未发布金额档";
  const pending = routes.some((row) => row.status === "PENDING_REVIEW" && row.submittedBy !== userId);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-20 路由审批配置</h1>
      <p className="text-sm">已发布档位：{summary}。K1 豁免开关当前 <b>{k1 === "true" ? "开启" : "关闭"}</b>。</p>
      <RouteEditor initial={routes.map((row) => ({ minAmount: row.minAmount ?? 0, maxAmount: row.maxAmount, label: row.label || row.tier, days: row.days ?? 2, nodes: safeNodes(row.nodesJson), status: row.status }))} canWrite={verbs.verbs.config || verbs.verbs.write} canReview={verbs.verbs.config && pending} />
      {verbs.verbs.config ? (
        <div className="flex flex-wrap gap-2">
          <PostButton url="/api/v3/admin/config" payload={{ key: "k1.exemption", value: k1 === "true" ? "false" : "true" }} label={k1 === "true" ? "关闭简易通道豁免" : "开启简易通道豁免"} />
          <PostButton url="/api/v3/admin/config" payload={{ key: "minReadSeconds", value: String(bundle.configs.find((item) => item.key === "minReadSeconds")?.value || "15") }} label="保存当前阅读门槛" tone="ghost" />
        </div>
      ) : <Lock label="配置写入按矩阵的配置权显示" />}
    </div>
  );
}

function safeNodes(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function Org({ userId }: { userId: string }) {
  const [bundle, users, mode, verbs, ops] = await Promise.all([dashboardBundle(userId), listUsers(), getUiMode(userId), moduleVerbs(userId, "M-21"), moduleVerbs(userId, "M-25")]);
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
  const canEditMatrix = verbs.verbs.config;
  const matrixVersion = Number(bundle.configs.find((item) => item.key === "acl.matrix.version")?.value || 0);
  const canEditDept = verbs.verbs.config;
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-21 组织权限</div>
          <h1 className="text-lg font-semibold">角色与权限配置</h1>
          <p className="text-sm text-muted">部门维护和矩阵写入都看配置权。ROLE-12 只有阅读时，按钮不会出现。</p>
        </div>
        <ModeToggle mode={mode} />
      </div>
      <CenterAdminSection userId={userId} />
      {mode === "visual" ? (
        <OrgBoard departments={departments} users={members} matrix={matrix} actorRole={bundle.actor.roleCode} canEditMatrix={canEditMatrix} matrixVersion={matrixVersion} canEditDept={canEditDept} syncSummary={bundle.syncs[0]?.summary || ""} />
      ) : (
        <div className="space-y-3">
          <section className="card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface text-muted"><tr><th className="px-2 py-1.5">角色</th><th className="px-2 py-1.5">姓名</th><th className="px-2 py-1.5">职务</th><th className="px-2 py-1.5">部门</th></tr></thead>
              <tbody>{members.map((user) => <tr key={user.id} className="border-t border-line"><td className="px-2 py-1">{user.roleCode}</td><td className="px-2 py-1">{user.name}</td><td className="px-2 py-1">{user.title}</td><td className="px-2 py-1">{user.departmentName}</td></tr>)}</tbody>
            </table>
          </section>
          <AclMatrix initial={matrix} initialRole={bundle.actor.roleCode === "NONE" ? "ROLE-01" : bundle.actor.roleCode} canEdit={canEditMatrix} variant="table" version={matrixVersion} />
        </div>
      )}
      {verbs.verbs.config || ops.verbs.config ? <PostButton url="/api/v3/admin/hr-sync" label="执行 HR 组织同步" tone="ghost" /> : <Lock label="组织同步需要 M-21 或 M-25 配置权" />}
      <div className="text-xs text-muted">{bundle.syncs[0]?.summary}</div>
    </div>
  );
}

export async function Whitelist({ userId }: { userId: string }) {
  const [data, write, config] = await Promise.all([
    prisma.whitelistTerm.findMany({ orderBy: { category: "asc" } }),
    moduleVerbs(userId, "M-22"),
    moduleVerbs(userId, "M-22"),
  ]);
  const fields = await prisma.whitelistField.findMany();
  const customers = await prisma.counterparty.findMany({ where: { keyCustomer: true }, select: { id: true, name: true } });
  const cited = await prisma.contractParty.findMany({ where: { counterparty: { keyCustomer: true } }, include: { contract: { select: { id: true, name: true, contractNo: true } }, counterparty: { select: { name: true } } }, take: 20 });
  const groups = new Map<string, typeof data>();
  for (const term of data) {
    const list = groups.get(term.category) || [];
    list.push(term);
    groups.set(term.category, list);
  }
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-22 白名单字典</h1>
      <p className="text-sm text-muted">重点客户来自相对方档案：{customers.map((item) => item.name).join("、") || "暂无"}。</p>
      <div className="flex flex-wrap gap-2">{fields.map((field) => <span key={field.id} className="tag bg-canvas text-ink">{field.label}</span>)}</div>
      {[...groups.entries()].map(([category, terms]) => (
        <Section key={category} title={category}>
          {terms.map((term) => (
            <div key={term.id} className="flex items-center justify-between border-t border-line py-1 text-sm">
              <span>{term.term} · {term.status}</span>
              {config.verbs.config && term.status === "PENDING_REVIEW" && term.submittedBy !== userId ? <PostButton url={`/api/v3/whitelist/${term.id}/review`} payload={{ decision: "APPROVE" }} label="复核" tone="ghost" /> : null}
            </div>
          ))}
        </Section>
      ))}
      <Section title="被引合同">{cited.map((row) => <div key={row.id} className="text-sm"><Link href={`/m/03?id=${row.contract.id}`}>{row.counterparty.name} · {row.contract.contractNo}</Link></div>)}</Section>
      <WhitelistEditor canWrite={write.verbs.write} canReview={config.verbs.config} />
    </div>
  );
}

export async function Imports({ userId }: { userId: string }) {
  const [bundle, verbs] = await Promise.all([dashboardBundle(userId), moduleVerbs(userId, "M-23")]);
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-23 历史导入</h1>
      {bundle.imports.map((batch) => (
        <section key={batch.id} className="card p-4 text-sm">
          <div className="font-semibold">{batch.name} · {batch.status}</div>
          {batch.items.map((item) => (
            <div key={item.id} className="mt-2 flex items-center justify-between border-t border-line py-1">
              <span>{item.fileName} · {item.name || "缺名称"} · {item.status}{item.baseline ? " · 基准版" : ""}</span>
              {item.status === "PENDING" ? <PostButton url={`/api/v3/import/items/${item.id}/baseline`} label="确认为基准版" /> : null}
              {item.status === "FAILED" ? <span className="text-xs text-warn">! 字段不完整</span> : null}
            </div>
          ))}
          {verbs.verbs.write ? <div className="mt-2"><RollbackButton batchId={batch.id} /></div> : null}
        </section>
      ))}
      {verbs.verbs.write ? <ImportWorkbench /> : <Lock label="导入和回滚需要 M-23 写入权" />}
      <span className="hidden">{userId}</span>
    </div>
  );
}

export async function Handover({ userId }: { userId: string }) {
  const [bundle, users, verbs] = await Promise.all([dashboardBundle(userId), listUsers(), moduleVerbs(userId, "M-24")]);
  const names = new Map(users.map((user) => [user.id, user.name]));
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-24 人员交接</h1>
      <Section title="交接记录">
        {bundle.handovers.map((item) => <div key={item.id} className="text-sm">{names.get(item.fromId) || item.fromId} → {names.get(item.toId) || item.toId} · {item.reason}</div>)}
        {!bundle.handovers.length ? <div className="text-sm text-muted">还没有交接。</div> : null}
      </Section>
      {verbs.verbs.write ? <HandoverForm users={users.map((user) => ({ id: user.id, name: user.name, title: user.title }))} /> : <Lock label="交接需要 M-24 写入权" />}
      <span className="hidden">{userId}</span>
    </div>
  );
}

export async function Ops({ userId }: { userId: string }) {
  const [bundle, health, verbs] = await Promise.all([dashboardBundle(userId), opsHealth(userId).catch(() => null), moduleVerbs(userId, "M-25")]);
  const calls = await prisma.integrationCall.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-semibold">M-25 运维集成监控</h1>
      <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        {(health?.providers || []).map((row) => (
          <section key={row.provider} className="card p-3">
            <div className="text-xs text-muted">{row.provider}</div>
            <b>成功率 {row.successRate}%</b>
            <div className="text-xs text-muted">P95 {row.p95} ms · 24h 降级 {row.degraded}</div>
          </section>
        ))}
        {!health?.providers.length ? <section className="card p-3 text-sm">近 24 小时还没有集成调用。</section> : null}
      </div>
      <Section title="同步与调用">
        {bundle.syncs.map((row) => <div key={row.id} className="border-t border-line py-1 text-xs">{row.summary}</div>)}
        {calls.map((call) => <div key={call.id} className="border-t border-line py-1 text-xs">{call.createdAt.toISOString().slice(0, 16)} · {call.provider} · {call.operation} · {call.degraded ? "! 降级" : call.ok ? "成功" : "失败"} · {call.latencyMs} ms</div>)}
      </Section>
      {verbs.verbs.config || verbs.verbs.write ? <PostButton url="/api/v3/admin/hr-sync" label="HR 同步" tone="ghost" /> : <Lock label="同步需要运维配置权" />}
    </div>
  );
}
