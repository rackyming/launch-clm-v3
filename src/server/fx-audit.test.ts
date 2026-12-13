import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACL_SUBJECTS, defaultAclMatrix, effectiveCell, type Verb } from "@/domain/acl-matrix";
import { assertSafeAuthMode } from "./auth-guard";

const db = "/tmp/yz-fx-audit.db";
process.env.DATABASE_URL = `file:${db}`;

type Api = typeof import("./router").handleApi;
type DB = typeof import("./db").prisma;
let handleApi: Api;
let prisma: DB;

const people = [
  ["r01", "ROLE-01", "USER"],
  ["r02", "ROLE-02", "USER"],
  ["r03", "ROLE-03", "USER"],
  ["r04", "ROLE-04", "USER"],
  ["r05", "ROLE-05", "USER"],
  ["r06", "ROLE-06", "USER"],
  ["r07", "ROLE-07", "USER"],
  ["r08", "ROLE-08", "USER"],
  ["r09", "ROLE-09", "USER"],
  ["r10", "ROLE-10", "USER"],
  ["r11", "ROLE-11", "USER"],
  ["r12", "ROLE-12", "USER"],
  ["sa", "NONE", "SUPER_ADMIN"],
  ["ca", "NONE", "CENTER_ADMIN"],
] as const;

beforeAll(async () => {
  rmSync(db, { force: true });
  execSync("npx prisma db push --skip-generate --accept-data-loss", { env: { ...process.env, DATABASE_URL: `file:${db}` }, stdio: "pipe" });
  prisma = (await import("./db")).prisma;
  handleApi = (await import("./router")).handleApi;
  await prisma.legalEntity.create({ data: { id: "le", name: "元征", code: "YZ", uscc: "9144030071526726XG" } });
  await prisma.department.create({ data: { id: "d-sales", name: "销售", legalEntityId: "le" } });
  await prisma.user.createMany({
    data: people.map(([id, roleCode, accountKind]) => ({
      id, name: id, roleCode, accountKind, title: id, departmentId: "d-sales", legalEntityId: "le", email: `${id}@launch.com`,
    })),
  });
  await prisma.user.create({ data: { id: "owner", name: "交出人", roleCode: "ROLE-01", title: "经办", departmentId: "d-sales", legalEntityId: "le", email: "owner@launch.com" } });
  await prisma.counterparty.create({ data: { id: "cp", name: "相对方甲", uscc: "914403000000000001" } });
}, 60000);

afterAll(async () => {
  await prisma?.$disconnect();
});

function granted(role: string, kind: string, moduleCode: string, verb: Verb) {
  return effectiveCell(defaultAclMatrix(), role === "NONE" ? "NONE" : role, kind, moduleCode)[verb];
}

describe("FX-01 acl verbs", () => {
  it("covers 14 subjects and does not hard-code the old role exceptions", async () => {
    expect(ACL_SUBJECTS).toHaveLength(14);
    for (const [id, role, kind] of people) {
      const config = await handleApi({ method: "POST", path: "admin/config", userId: id, body: { key: "minReadSeconds", value: "15" } });
      expect(config.body.ok).toBe(granted(role, kind, "M-20", "config"));
      const quota = await handleApi({ method: "POST", path: "admin/config", userId: id, body: { key: "qcc.dailyQuota", value: "20" } });
      expect(quota.body.ok).toBe(granted(role, kind, "M-25", "config"));
      const dept = await handleApi({ method: "POST", path: "admin/dept-mode", userId: id, body: { departmentId: "d-sales", mode: "manual" } });
      expect(dept.body.ok).toBe(granted(role, kind, "M-21", "config"));
      const sync = await handleApi({ method: "POST", path: "admin/hr-sync", userId: id });
      expect(sync.body.ok).toBe(granted(role, kind, "M-25", "config") || granted(role, kind, "M-21", "config"));
      if (granted(role, kind, "M-24", "write")) {
        const contractId = `c-${id}`;
        await prisma.contract.create({
          data: {
            id: contractId, contractNo: `NO-${id}`, name: "交接样本", legalEntityId: "le", departmentId: "d-sales", ownerId: "owner",
            categoryL1: "销售", categoryL2: "产品与服务销售合同", relationType: "MASTER", pricingMode: "FIXED", businessLine: "SALES", background: "交接", bodyText: "正文",
          },
        });
        const moved = await handleApi({ method: "POST", path: "admin/handover", userId: id, body: { fromId: "owner", toId: id, contractIds: [contractId], reason: "休假交接" } });
        expect(moved.body.ok).toBe(true);
      } else {
        const denied = await handleApi({ method: "POST", path: "admin/handover", userId: id, body: { fromId: "owner", toId: id, contractIds: ["missing"], reason: "不应放行" } });
        expect(denied.body.ok).toBe(false);
        if (!denied.body.ok) expect(denied.body.error.code).toBe("ERR-AUTH-005");
      }
    }
  });
});

describe("FX-09 and FX-02", () => {
  it("does not guess a counterparty when OA import degrades", async () => {
    const before = await prisma.contract.count();
    const result = await handleApi({ method: "POST", path: "contracts/import-oa", userId: "r01", body: { oaNo: "OA-100" } });
    expect(result.body.ok).toBe(true);
    if (result.body.ok) {
      const data = result.body.data as { requireCounterparty: boolean; degraded: boolean };
      expect(data.requireCounterparty).toBe(true);
      expect(data.degraded).toBe(true);
    }
    expect(await prisma.contract.count()).toBe(before);
  });

  it("lets the authorized signer confirm only after seal and lock", async () => {
    await prisma.contract.create({
      data: {
        id: "c-sign", contractNo: "NO-SIGN", name: "待签署", legalEntityId: "le", departmentId: "d-sales", ownerId: "owner",
        categoryL1: "销售", categoryL2: "产品与服务销售合同", relationType: "MASTER", pricingMode: "FIXED", businessLine: "SALES", background: "签署", bodyText: "正文", status: "SEALING", currentNode: "NODE-09",
      },
    });
    await prisma.approvalInstance.create({ data: { id: "ins-sign", contractId: "c-sign", roundNo: 1, status: "OPEN", routeJson: "{}" } });
    await prisma.finalLock.create({ data: { id: "lock-sign", contractId: "c-sign", code: "LOCK", hash: "h", versionNo: 1, lockedBy: "r04" } });
    const early = await handleApi({ method: "POST", path: "contracts/c-sign/sign-confirm", userId: "r07", body: { note: "尚未用印" } });
    expect(early.body.ok).toBe(false);
    await prisma.sealRecord.create({ data: { id: "seal-sign", contractId: "c-sign", sealedBy: "r08", copies: 2, pages: 2, note: "已核验" } });
    const unassigned = await handleApi({ method: "POST", path: "contracts/c-sign/sign-confirm", userId: "r07", body: { note: "没有待办" } });
    expect(unassigned.body.ok).toBe(false);
    await prisma.approvalTask.create({
      data: { id: "tsk-sign", instanceId: "ins-sign", contractId: "c-sign", nodeCode: "NODE-09", nodeName: "授权签署", assigneeId: "r07", roleCode: "ROLE-07", status: "PENDING", kind: "SIGN" },
    });
    const self = await handleApi({ method: "POST", path: "contracts/c-sign/sign-confirm", userId: "owner", body: { note: "本人不能签" } });
    expect(self.body.ok).toBe(false);
    const signed = await handleApi({ method: "POST", path: "contracts/c-sign/sign-confirm", userId: "r07", body: { note: "确认签署回执" } });
    expect(signed.body.ok).toBe(true);
    expect(await prisma.signRecord.count({ where: { contractId: "c-sign" } })).toBe(1);
  });
});

describe("FX-10", () => {
  it("refuses to boot demo mode in production", () => {
    expect(() => assertSafeAuthMode({ NODE_ENV: "production", AUTH_MODE: "demo" } as NodeJS.ProcessEnv)).toThrow(/拒绝启动/);
    expect(() => assertSafeAuthMode({ NODE_ENV: "production", AUTH_MODE: "demo", NEXT_PHASE: "phase-production-build" } as NodeJS.ProcessEnv)).not.toThrow();
    expect(() => assertSafeAuthMode({ NODE_ENV: "test", AUTH_MODE: "demo" } as NodeJS.ProcessEnv)).not.toThrow();
  });
});
