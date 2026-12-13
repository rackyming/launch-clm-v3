import { createHmac } from "crypto";
import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { visibleModuleCodes, defaultAclMatrix } from "@/domain/acl-matrix";
import { slaState } from "@/domain/flow-sla";
import { missingInitiateFields } from "@/domain/initiate-fields";

const db = "/tmp/yz-upgrade-e71b.db";
process.env.DATABASE_URL = `file:${db}`;
process.env.DINGTALK_APP_SECRET = "test-secret";
process.env.AUTH_MODE = "production";

type Api = typeof import("./router").handleApi;
type DB = typeof import("./db").prisma;
let handleApi: Api;
let prisma: DB;

beforeAll(async () => {
  rmSync(db, { force: true });
  execSync("npx prisma db push --skip-generate --accept-data-loss", { env: { ...process.env, DATABASE_URL: `file:${db}` }, stdio: "pipe" });
  prisma = (await import("./db")).prisma;
  handleApi = (await import("./router")).handleApi;
  await prisma.legalEntity.create({ data: { id: "le-yz", name: "深圳市元征科技股份有限公司", code: "YZ", uscc: "9144030071526726XG" } });
  await prisma.department.create({ data: { id: "d-sales", name: "销售市场部", legalEntityId: "le-yz" } });
  await prisma.center.create({ data: { id: "center-hq", code: "hq", name: "集团总部", brandTitle: "总部", brandSubtitle: "元征" } });
  const people = [
    ["user-wang", "王晓峰", "ROLE-01", "USER"],
    ["user-li", "李卫东", "ROLE-02", "USER"],
    ["user-chen", "陈静", "ROLE-04", "USER"],
    ["user-liu", "刘磊", "ROLE-05", "USER"],
    ["user-huang", "黄兆欢", "ROLE-06", "USER"],
    ["user-cfg", "林元稳", "ROLE-11", "USER"],
    ["user-it", "石彦琛", "ROLE-12", "USER"],
    ["user-audit", "程驰", "ROLE-10", "USER"],
    ["user-super", "赵衡", "ROLE-10", "SUPER_ADMIN"],
    ["user-ca", "周启明", "ROLE-10", "CENTER_ADMIN"],
  ] as const;
  for (const [id, name, roleCode, accountKind] of people) {
    await prisma.user.create({ data: { id, name, roleCode, title: name, departmentId: "d-sales", legalEntityId: "le-yz", email: `${id}@launch.com`, accountKind, homeCenterId: "center-hq" } });
  }
  await prisma.centerAdminScope.create({ data: { id: "adm", userId: "user-ca", centerId: "center-hq", roleWhitelist: "[]" } });
  await prisma.counterparty.create({ data: { id: "cp-byd", name: "比亚迪汽车工业有限公司", uscc: "91440300715200001A" } });
}, 60000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("menu, panorama, audit and guarded flows", () => {
  it("filters menus for twelve roles plus decoupled admins", async () => {
    const matrix = defaultAclMatrix();
    expect(visibleModuleCodes(matrix, "ROLE-01", "USER")).toHaveLength(9);
    const menu = await handleApi({ method: "GET", path: "me/menu", userId: "user-super" });
    expect(menu.body.ok).toBe(true);
    if (!menu.body.ok) return;
    expect((menu.body.data as { visibleCount: number; roleCode: string }).roleCode).toBe("NONE");
    expect((menu.body.data as { visibleCount: number }).visibleCount).toBe(25);
    const center = await handleApi({ method: "GET", path: "me/menu", userId: "user-ca" });
    if (!center.body.ok) throw new Error("center menu");
    expect((center.body.data as { visibleCount: number; modules: { code: string }[] }).modules.map((item) => item.code)).toEqual(["M-01", "M-16", "M-21", "M-25"]);
    const legal = await handleApi({ method: "GET", path: "me/menu", userId: "user-chen" });
    if (!legal.body.ok) throw new Error("legal menu");
    expect((legal.body.data as { visibleCount: number }).visibleCount).toBe(7);
  });

  it("rejects a stale matrix save and keeps approval cells locked", async () => {
    const saved = await handleApi({
      method: "POST",
      path: "admin/acl-matrix",
      userId: "user-super",
      body: { matrix: {}, reason: "超管首次保存默认矩阵", baseVersion: 0 },
    });
    expect(saved.body.ok).toBe(true);
    const conflict = await handleApi({
      method: "POST",
      path: "admin/acl-matrix",
      userId: "user-cfg",
      body: { matrix: { "ROLE-11": { "M-05": { review: true, approve: true } } }, reason: "试图打开审批列", baseVersion: 0 },
    });
    expect(conflict.status).toBe(409);
    const current = await handleApi({ method: "GET", path: "admin/acl-matrix", userId: "user-cfg" });
    if (!current.body.ok) throw new Error("read");
    const version = (current.body.data as { version: number }).version;
    const locked = await handleApi({
      method: "POST",
      path: "admin/acl-matrix",
      userId: "user-cfg",
      body: { matrix: { "ROLE-12": { "M-05": { read: true, review: true, approve: true } } }, reason: "锁定列应被纠正", baseVersion: version },
    });
    expect(locked.body.ok).toBe(true);
    if (!locked.body.ok) return;
    const cell = (locked.body.data as { matrix: { "ROLE-12": { "M-05": { review: boolean; approve: boolean; read: boolean } } } }).matrix["ROLE-12"]["M-05"];
    expect(cell.review).toBe(false);
    expect(cell.approve).toBe(false);
    expect(cell.read).toBe(true);
  });

  it("blocks missing penalty fields and stores confidence", async () => {
    expect(missingInitiateFields([{ key: "contractName", value: "合同" }, { key: "contractType", value: "销售" }, { key: "penaltyRatio", value: "" }])).toContain("违约金比例");
    const created = await handleApi({
      method: "POST",
      path: "contracts",
      userId: "user-wang",
      body: { name: "置信度合同", categoryL1: "销售", categoryL2: "产品与服务销售合同", counterpartyId: "cp-byd", pricingMode: "FIXED", originalAmount: 120000, bodyText: "置信度合同\n甲方（买方）：比亚迪汽车工业有限公司\n违约金 5%\n91310000MA1FL2XW3X" },
    });
    expect(created.body.ok).toBe(true);
    if (!created.body.ok) return;
    const id = (created.body.data as { contractId: string }).contractId;
    const extracted = await handleApi({ method: "POST", path: `contracts/${id}/extract`, userId: "user-wang" });
    expect(extracted.body.ok).toBe(true);
    const fields = await prisma.contractField.findMany({ where: { contractId: id } });
    expect(fields).toHaveLength(18);
    expect(fields.every((field) => typeof field.confidence === "number")).toBe(true);
    const blocked = await handleApi({ method: "POST", path: `contracts/${id}/submit`, userId: "user-wang" });
    expect(blocked.body.ok).toBe(false);
    if (!blocked.body.ok) expect(blocked.body.error.code).toBe("ERR-FIELD-001");
  });

  it("keeps workbench coarse and fine counts on the same snapshot", async () => {
    await prisma.contract.create({
      data: {
        id: "c-live",
        contractNo: "YZ-XS-UP-0001",
        name: "在途真实合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-wang",
        centerId: "center-hq",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        originalAmount: 200000,
        approvalAmount: 200000,
        amountTier: "MID_100K_500K",
        status: "COUNTERSIGNING",
        businessLine: "SALES",
        background: "测试",
        bodyText: "正文",
        currentNode: "NODE-03",
      },
    });
    await prisma.approvalInstance.create({ data: { id: "ins-live", contractId: "c-live", roundNo: 1, status: "OPEN", routeJson: "{}" } });
    await prisma.approvalTask.create({
      data: { id: "tsk-live", instanceId: "ins-live", contractId: "c-live", nodeCode: "NODE-03", nodeName: "专业会签", assigneeId: "user-chen", roleCode: "ROLE-04", status: "PENDING", kind: "COUNTERSIGN", createdAt: new Date(Date.now() - 8 * 86400000) },
    });
    await prisma.riskItem.create({ data: { id: "risk-live", contractId: "c-live", ruleCode: "RULE-23", title: "违约金不对等", level: "HIGH", status: "PENDING", dimension: "结算", detail: "对方违约金更高" } });
    const summary = await handleApi({ method: "GET", path: "workbench/summary", userId: "user-chen" });
    const tasks = await handleApi({ method: "GET", path: "workbench/tasks", userId: "user-chen", query: { tab: "todo" } });
    expect(summary.body.ok && tasks.body.ok).toBe(true);
    if (!summary.body.ok || !tasks.body.ok) return;
    const kpis = (summary.body.data as { kpis: { todayTodo: number }; dataVersion: string }).kpis;
    const list = tasks.body.data as { total: number; dataVersion: string };
    expect(list.total).toBe(kpis.todayTodo);
    expect(list.dataVersion).toBe((summary.body.data as { dataVersion: string }).dataVersion);
    expect(slaState(11, 5)).toBe("severe");
    expect(slaState(6, 5)).toBe("overdue");
    expect(slaState(4, 5)).toBe("warn");
    expect(slaState(1, 5)).toBe("normal");
  });

  it("aggregates the panorama from live rows and refuses a clerk", async () => {
    const denied = await handleApi({ method: "GET", path: "panorama/executive", userId: "user-wang" });
    expect(denied.status).toBe(403);
    const overview = await handleApi({ method: "GET", path: "panorama/executive", userId: "user-super" });
    expect(overview.body.ok).toBe(true);
    if (!overview.body.ok) return;
    const kpi = (overview.body.data as { kpi: { inFlight: number; overdue: number }; stages: { key: string; count: number; overdue: number }[] }).kpi;
    const stages = (overview.body.data as { stages: { key: string; count: number; overdue: number }[] }).stages;
    const inflightStages = stages.filter((stage) => stage.key !== "closed").reduce((sum, stage) => sum + stage.count, 0);
    expect(inflightStages).toBe(kpi.inFlight);
    const fine = await handleApi({ method: "GET", path: "panorama/contracts", userId: "user-super", query: { stage: "review", sla: "overdue", inflight: "1" } });
    expect(fine.body.ok).toBe(true);
    if (!fine.body.ok) return;
    expect((fine.body.data as { total: number }).total).toBe(stages.find((stage) => stage.key === "review")?.overdue);
  });

  it("requires a dingtalk signature and rejects replay", async () => {
    await prisma.approvalTask.create({
      data: { id: "tsk-vote", instanceId: "ins-live", contractId: "c-live", nodeCode: "NODE-05", nodeName: "决策", assigneeId: "user-huang", roleCode: "ROLE-06", status: "PENDING", kind: "VOTE", isChair: true },
    });
    await prisma.readSession.create({ data: { id: "read_c-live_user-huang", contractId: "c-live", userId: "user-huang", elapsedMs: 20000, contextExpanded: true } });
    await prisma.dingtalkCard.create({ data: { id: "card-live", contractId: "c-live", userId: "user-huang", taskId: "tsk-vote", status: "OPEN", payloadJson: "{}" } });
    const raw = JSON.stringify({ cardId: "card-live", action: "URGE" });
    const open = await handleApi({ method: "POST", path: "dingtalk/callback", userId: "", body: { cardId: "card-live", action: "URGE" }, rawBody: raw });
    expect(open.status).toBe(401);
    const timestamp = String(Date.now());
    const nonce = "nonce-once";
    const signature = createHmac("sha256", "test-secret").update(`${timestamp}.${nonce}.${raw}`).digest("hex");
    const headers = { "x-yz-timestamp": timestamp, "x-yz-nonce": nonce, "x-yz-signature": signature };
    const ok = await handleApi({ method: "POST", path: "dingtalk/callback", userId: "", body: JSON.parse(raw), rawBody: raw, headers });
    expect(ok.status).toBe(200);
    const replay = await handleApi({ method: "POST", path: "dingtalk/callback", userId: "", body: JSON.parse(raw), rawBody: raw, headers });
    expect(replay.status).toBe(409);
    const heartbeat = await handleApi({ method: "POST", path: "dingtalk/card-live/heartbeat", userId: "", body: { deltaMs: 1000, contextExpanded: true } });
    expect(heartbeat.status).toBe(401);
  });

  it("rejects a self review and queries append-only audit logs", async () => {
    const drafted = await handleApi({
      method: "POST",
      path: "rules",
      userId: "user-cfg",
      body: { code: "RULE-99", question: "自定义结算阈值", action: "WARN" },
    });
    expect(drafted.body.ok).toBe(true);
    await handleApi({ method: "POST", path: "rules/RULE-99/submit-review", userId: "user-cfg" });
    const rule = await prisma.ruleDef.findUnique({ where: { code: "RULE-99" } });
    const same = await handleApi({ method: "POST", path: `rules/${rule?.id}/review`, userId: "user-cfg", body: { decision: "APPROVE", comment: "自己复核" } });
    expect(same.body.ok).toBe(false);
    if (!same.body.ok) expect(same.body.error.code).toBe("ERR-RULE-001");
    const overlap = await handleApi({
      method: "PUT",
      path: "routes",
      userId: "user-cfg",
      body: { bands: [{ minAmount: 0, maxAmount: 100, label: "低", nodes: ["业务"], days: 3 }, { minAmount: 80, maxAmount: null, label: "高", nodes: ["决策"], days: 5 }] },
    });
    expect(overlap.status).toBe(422);
    const logs = await handleApi({ method: "GET", path: "audit-logs", userId: "user-audit" });
    expect(logs.body.ok).toBe(true);
    if (!logs.body.ok) return;
    const stats = (logs.body.data as { stats: { today: number; hourly: number[] }; total: number }).stats;
    expect(stats.hourly.reduce((sum, value) => sum + value, 0)).toBe(stats.today);
    const hidden = await handleApi({ method: "GET", path: "audit-logs", userId: "user-wang" });
    expect(hidden.status).toBe(403);
    await expect(prisma.auditEvent.deleteMany()).rejects.toThrow(/append-only/);
  });

  it("serves six live domains and fourteen role desks without demo numbers", async () => {
    const denied = await handleApi({ method: "GET", path: "panorama/domains", userId: "user-wang" });
    expect(denied.status).toBe(403);
    await prisma.formalitySignal.create({
      data: { id: "sig-live", userId: "user-chen", userName: "陈静", contractId: "c-live", sig01: 0.1, sig02: 0.9, sig03: 0, sig04: 0, sig05: 0, sig06: 0.8, indexScore: 0.2 },
    });
    await prisma.aiFeedback.create({
      data: { id: "fb-live", riskItemId: "risk-live", userId: "user-chen", type: "FALSE_POSITIVE", fpReason: "行业惯例且已有其他约束" },
    });
    await prisma.contract.create({
      data: {
        id: "c-seal",
        contractNo: "YZ-XS-UP-SEAL",
        name: "待用印合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-wang",
        centerId: "center-hq",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        approvalAmount: 800000,
        amountTier: "GE_500K",
        status: "SEALING",
        businessLine: "SALES",
        background: "用印",
        bodyText: "正文",
      },
    });
    const domains = await handleApi({ method: "GET", path: "panorama/domains", userId: "user-super" });
    const executive = await handleApi({ method: "GET", path: "panorama/executive", userId: "user-super" });
    expect(domains.body.ok && executive.body.ok).toBe(true);
    if (!domains.body.ok || !executive.body.ok) return;
    const payload = domains.body.data as {
      domains: {
        inflight: { count: number; overdueCount: number; spark7: unknown[]; spark30: unknown[]; tiers: { count: number }[] };
        pipeline: { stages: { key: string; count: number }[] };
        rules: { fastApprove: number; lowRead: number; falsePositives: number; falsePositiveRate: number | null };
        fields: { slots: number };
        closure: { pendingSeal: number; auditToday: number; deniedToday: number };
      };
    };
    const kpi = (executive.body.data as { kpi: { inFlight: number }; domains: { inflight: { count: number } } });
    expect(payload.domains.inflight.count).toBe(kpi.kpi.inFlight);
    expect(payload.domains.inflight.count).toBe(kpi.domains.inflight.count);
    expect(payload.domains.inflight.spark7).toHaveLength(7);
    expect(payload.domains.inflight.spark30).toHaveLength(30);
    expect(payload.domains.inflight.tiers.reduce((sum, tier) => sum + tier.count, 0)).toBe(payload.domains.inflight.count);
    expect(payload.domains.pipeline.stages).toHaveLength(5);
    expect(payload.domains.pipeline.stages.filter((stage) => stage.key !== "closed").reduce((sum, stage) => sum + stage.count, 0)).toBe(payload.domains.inflight.count);
    expect(payload.domains.fields.slots).toBe(18);
    expect(payload.domains.rules.fastApprove).toBeGreaterThan(0);
    expect(payload.domains.rules.lowRead).toBeGreaterThan(0);
    expect(payload.domains.rules.falsePositives).toBeGreaterThan(0);
    expect(payload.domains.rules.falsePositiveRate).not.toBeNull();
    expect(payload.domains.closure.pendingSeal).toBeGreaterThan(0);
    const overdue = await handleApi({ method: "GET", path: "panorama/contracts", userId: "user-super", query: { inflight: "1", sla: "overdue" } });
    if (!overdue.body.ok) throw new Error("overdue drill");
    expect((overdue.body.data as { total: number }).total).toBe(payload.domains.inflight.overdueCount);
    const seal = await handleApi({ method: "GET", path: "panorama/contracts", userId: "user-super", query: { inflight: "1", seal: "pending" } });
    if (!seal.body.ok) throw new Error("seal drill");
    expect((seal.body.data as { total: number }).total).toBe(payload.domains.closure.pendingSeal);
    const families: Record<string, string> = {
      "user-wang": "initiate",
      "user-li": "initiate",
      "user-chen": "review",
      "user-liu": "decision",
      "user-huang": "decision",
      "user-audit": "decision",
      "user-cfg": "govern",
      "user-it": "govern",
      "user-super": "govern",
      "user-ca": "govern",
    };
    for (const [userId, family] of Object.entries(families)) {
      const desk = await handleApi({ method: "GET", path: "workbench/role", userId });
      expect(desk.body.ok).toBe(true);
      if (!desk.body.ok) return;
      const body = desk.body.data as { family: string; primary: { label: string }; metrics: { key: string; value: number | string }[]; readModules: string[] };
      expect(body.family).toBe(family);
      expect(body.primary.label.length).toBeGreaterThan(0);
      expect(body.metrics.length).toBeGreaterThan(0);
      expect(body.readModules.length).toBeGreaterThan(0);
    }
    const clerk = await handleApi({ method: "GET", path: "workbench/role", userId: "user-wang" });
    if (!clerk.body.ok) throw new Error("clerk desk");
    const owned = (clerk.body.data as { primary: { label: string }; metrics: { key: string; value: number }[] });
    expect(owned.primary.label).toBe("+ 发起合同审查");
    expect(owned.metrics.find((item) => item.key === "owned")?.value).toBeGreaterThan(0);
  });
});
