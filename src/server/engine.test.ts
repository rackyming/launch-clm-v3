import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = "/tmp/yz-contract-int.db";
process.env.DATABASE_URL = `file:${db}`;

type Api = typeof import("./router").handleApi;
type DB = typeof import("./db").prisma;

let handleApi: Api;
let prisma: DB;

beforeAll(async () => {
  rmSync(db, { force: true });
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    env: { ...process.env, DATABASE_URL: `file:${db}` },
    stdio: "pipe",
  });
  prisma = (await import("./db")).prisma;
  handleApi = (await import("./router")).handleApi;
  await prisma.legalEntity.create({ data: { id: "le-yz", name: "深圳市元征科技股份有限公司", code: "YZ", uscc: "9144030071526726XG" } });
  await prisma.department.create({ data: { id: "d-sales", name: "销售市场部", legalEntityId: "le-yz" } });
  await prisma.user.createMany({
    data: [
      { id: "user-wang", name: "王晓峰", roleCode: "ROLE-01", title: "经办人", departmentId: "d-sales", legalEntityId: "le-yz", email: "a@launch.com" },
      { id: "user-chen", name: "陈静", roleCode: "ROLE-04", title: "法务", departmentId: "d-sales", legalEntityId: "le-yz", email: "b@launch.com" },
      { id: "user-li", name: "李卫东", roleCode: "ROLE-02", title: "负责人", departmentId: "d-sales", legalEntityId: "le-yz", email: "c@launch.com" },
      { id: "user-huang", name: "黄兆欢", roleCode: "ROLE-06", title: "组长", departmentId: "d-sales", legalEntityId: "le-yz", email: "d@launch.com" },
      { id: "user-it", name: "石彦琛", roleCode: "ROLE-12", title: "运维", departmentId: "d-sales", legalEntityId: "le-yz", email: "e@launch.com" },
      { id: "user-cfg", name: "林元稳", roleCode: "ROLE-11", title: "配置", departmentId: "d-sales", legalEntityId: "le-yz", email: "f@launch.com" },
    ],
  });
  await prisma.counterparty.create({ data: { id: "cp-byd", name: "比亚迪汽车工业有限公司", uscc: "91440300715200001A", keyCustomer: true } });
  await prisma.integrationConfig.createMany({
    data: [
      { id: "c1", key: "k1.exemption", value: "false" },
      { id: "c2", key: "minReadSeconds", value: "15" },
      { id: "c3", key: "group.SALES", value: JSON.stringify([{ userId: "user-huang", chair: true }]) },
      { id: "c4", key: "group.CHAIR", value: JSON.stringify([{ userId: "user-huang", chair: true }]) },
      { id: "c5", key: "qcc.dailyQuota", value: "1" },
      { id: "c6", key: "qcc.usedDay", value: "0" },
      { id: "c7", key: "qcc.forceCosign", value: "true" },
    ],
  });
}, 60000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("approval engine integration", () => {
  it("blocks an unfixed contract without a cap, then submits a fixed contract into countersign", async () => {
    const missing = await handleApi({
      method: "POST",
      path: "contracts",
      userId: "user-wang",
      body: { name: "无上限框架", categoryL1: "销售", categoryL2: "产品与服务销售合同", counterpartyId: "cp-byd", pricingMode: "FRAMEWORK" },
    });
    expect(missing.body.ok).toBe(true);
    if (!missing.body.ok) return;
    const bareId = missing.body.data.contractId as string;
    await prisma.contractField.createMany({
      data: Array.from({ length: 18 }, (_, index) => ({
        id: `f-${index}`,
        contractId: bareId,
        seq: index + 1,
        key: `k${index}`,
        label: `字段${index}`,
        value: "x",
        confidence: 1,
        confirmed: true,
        source: "MANUAL",
      })),
    });
    const rejected = await handleApi({ method: "POST", path: `contracts/${bareId}/submit`, userId: "user-wang" });
    expect(rejected.body.ok).toBe(false);
    if (!rejected.body.ok) expect(rejected.body.error.code).toBe("ERR-ROUTE-002");

    const created = await handleApi({
      method: "POST",
      path: "contracts",
      userId: "user-wang",
      body: {
        name: "维保补充",
        categoryL1: "销售",
        categoryL2: "合同补充协议",
        counterpartyId: "cp-byd",
        pricingMode: "FIXED",
        originalAmount: 286000,
        bodyText: "甲方：比亚迪汽车工业有限公司\n乙方：深圳市元征科技股份有限公司\n乙方迟延交付的，每逾期一日支付违约金。甲方应于 30 日内付款。质保 6 个月。验收由甲方组织。发票按实开具。",
      },
    });
    expect(created.body.ok).toBe(true);
    if (!created.body.ok) return;
    const id = created.body.data.contractId as string;
    await prisma.contractField.createMany({
      data: Array.from({ length: 18 }, (_, index) => ({
        id: `g-${index}`,
        contractId: id,
        seq: index + 1,
        key: `k${index}`,
        label: `字段${index}`,
        value: "已确认",
        confidence: 0.9,
        confirmed: true,
        source: "MANUAL",
      })),
    });
    const submitted = await handleApi({ method: "POST", path: `contracts/${id}/submit`, userId: "user-wang" });
    expect(submitted.body.ok).toBe(true);
    if (!submitted.body.ok) return;
    expect(submitted.body.data.status).toBe("COUNTERSIGNING");
    const rule23 = await prisma.riskItem.findFirst({ where: { contractId: id, ruleCode: "RULE-23" } });
    expect(rule23?.level).toBe("HIGH");

    const pkg = await prisma.riskPackage.findFirst({ where: { contractId: id, assigneeId: "user-chen" } });
    expect(pkg).toBeTruthy();
    const tooSoon = await handleApi({
      method: "POST",
      path: `risk/packages/${pkg!.id}/submit`,
      userId: "user-chen",
      body: { conclusion: "AGREE", opinion: "同意" },
    });
    expect(tooSoon.body.ok).toBe(false);
    if (!tooSoon.body.ok) expect(tooSoon.body.error.code).toBe("ERR-GATE-001");
  });

  it("refuses IT body access and config approval, and degrades qcc over quota", async () => {
    const { contractDetail } = await import("./queries");
    const any = await prisma.contract.findFirst();
    const detail = await contractDetail("user-it", any!.id);
    expect(detail?.access).toBe("REDACTED");
    expect(detail && "contract" in detail && detail.contract ? detail.contract.approvalAmount : null).toBeNull();
    const vote = await handleApi({ method: "POST", path: "approvals/x/votes", userId: "user-cfg", body: { taskId: "missing", vote: "APPROVE" } });
    expect(vote.body.ok).toBe(false);
    if (!vote.body.ok) expect(["ERR-AUTH-004", "ERR-AUTH-001"]).toContain(vote.body.error.code);
    const first = await handleApi({ method: "POST", path: "counterparty/due-diligence", userId: "user-chen", body: { counterpartyId: "cp-byd" } });
    expect(first.body.ok).toBe(true);
    const second = await handleApi({ method: "POST", path: "counterparty/due-diligence", userId: "user-chen", body: { counterpartyId: "cp-byd" } });
    expect(second.body.ok).toBe(true);
    if (second.body.ok) expect(second.body.data.degraded).toBe(true);
  });

  it("lets the chair veto and closes the round without counting silence as approval", async () => {
    const contract = await prisma.contract.findFirst({ where: { status: "COUNTERSIGNING", name: "维保补充" } });
    const instance = await prisma.approvalInstance.findFirst({ where: { contractId: contract!.id } });
    await prisma.approvalTask.updateMany({ where: { contractId: contract!.id, kind: "COUNTERSIGN" }, data: { status: "DONE", completedAt: new Date() } });
    await prisma.contract.update({ where: { id: contract!.id }, data: { status: "DECIDING", currentNode: "NODE-05", amountTier: "MID_100K_500K" } });
    const task = await prisma.approvalTask.create({
      data: { id: "tsk-chair", instanceId: instance!.id, contractId: contract!.id, nodeCode: "NODE-05", nodeName: "小组", assigneeId: "user-huang", roleCode: "ROLE-06", status: "PENDING", kind: "VOTE", isChair: true },
    });
    await prisma.readSession.create({ data: { id: `read_${contract!.id}_user-huang`, contractId: contract!.id, userId: "user-huang", elapsedMs: 16000, contextExpanded: true } });
    const notChair = await prisma.approvalTask.create({
      data: { id: "tsk-not-chair", instanceId: instance!.id, contractId: contract!.id, nodeCode: "NODE-05", nodeName: "小组", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "VOTE", isChair: false },
    });
    const illegal = await handleApi({ method: "POST", path: "approvals/x/votes", userId: "user-li", body: { taskId: notChair.id, vote: "VETO", reason: "我想否决" } });
    expect(illegal.body.ok).toBe(false);
    if (!illegal.body.ok) expect(illegal.body.error.code).toBe("ERR-APPROVAL-004");
    const veto = await handleApi({ method: "POST", path: "approvals/x/votes", userId: "user-huang", body: { taskId: task.id, vote: "VETO", reason: "付款条款不可接受" } });
    expect(veto.body.ok).toBe(true);
    const fresh = await prisma.contract.findUnique({ where: { id: contract!.id } });
    expect(fresh?.status).toBe("REJECTED");
  });

  it("stores a personal ui mode and refuses to unlock review or approval for ROLE-11 and ROLE-12", async () => {
    const saved = await handleApi({ method: "POST", path: "me/ui-mode", userId: "user-li", body: { mode: "table" } });
    expect(saved.body.ok).toBe(true);
    expect((await prisma.user.findUnique({ where: { id: "user-li" } }))?.uiMode).toBe("table");
    const bad = await handleApi({ method: "POST", path: "me/ui-mode", userId: "user-li", body: { mode: "kanban" } });
    expect(bad.body.ok).toBe(false);
    expect((await prisma.user.findUnique({ where: { id: "user-li" } }))?.uiMode).toBe("table");

    const denied = await handleApi({ method: "POST", path: "admin/acl-matrix", userId: "user-it", body: { matrix: {} } });
    expect(denied.body.ok).toBe(false);
    if (!denied.body.ok) expect(denied.body.error.code).toBe("ERR-AUTH-004");

    const matrix = await handleApi({
      method: "POST",
      path: "admin/acl-matrix",
      userId: "user-cfg",
      body: {
        matrix: { "ROLE-12": { "M-05": { read: true, write: false, review: true, approve: true, config: false } } },
        reason: "回归校验审批列仍然锁定",
        baseVersion: 0,
      },
    });
    expect(matrix.body.ok).toBe(true);
    if (!matrix.body.ok) return;
    const cell = (matrix.body.data as { matrix: { "ROLE-12": { "M-05": { read: boolean; review: boolean; approve: boolean } } } }).matrix["ROLE-12"]["M-05"];
    expect(cell.review).toBe(false);
    expect(cell.approve).toBe(false);
    expect(cell.read).toBe(true);
  });
});
