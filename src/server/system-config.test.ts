import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "./password";

const db = "/tmp/yz-system-config.db";
process.env.DATABASE_URL = `file:${db}`;
process.env.AUTH_MODE = "production";
delete process.env.MULTI_CENTER_ENABLED;
delete process.env.DEFAULT_CENTER_CODE;

type Api = typeof import("./router").handleApi;
type DB = typeof import("./db").prisma;

let handleApi: Api;
let prisma: DB;
let loginWithPassword: typeof import("./auth").loginWithPassword;
let resolveSession: typeof import("./auth").resolveSession;
let switchCenter: typeof import("./auth").switchCenter;
let listPublicCenters: typeof import("./auth").listPublicCenters;
let resolveCenterLogin: typeof import("./auth").resolveCenterLogin;
let isMultiCenterEnabled: typeof import("./system-config").isMultiCenterEnabled;
let ensureDefaultCenter: typeof import("./system-config").ensureDefaultCenter;

const password = "Center#Test1";

beforeAll(async () => {
  rmSync(db, { force: true });
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    env: { ...process.env, DATABASE_URL: `file:${db}` },
    stdio: "pipe",
  });
  prisma = (await import("./db")).prisma;
  handleApi = (await import("./router")).handleApi;
  ({ loginWithPassword, resolveSession, switchCenter, listPublicCenters, resolveCenterLogin } = await import("./auth"));
  ({ isMultiCenterEnabled, ensureDefaultCenter } = await import("./system-config"));

  await prisma.legalEntity.create({ data: { id: "le-yz", name: "深圳市元征科技股份有限公司", code: "YZ", uscc: "9144030071526726XG" } });
  await prisma.department.create({ data: { id: "d-sales", name: "销售市场部", legalEntityId: "le-yz" } });
  await prisma.center.create({ data: { id: "center-default", code: "default", name: "默认中心", brandTitle: "元征合同风控", brandSubtitle: "默认" } });
  await prisma.center.create({ data: { id: "center-beta", code: "beta", name: "贝塔中心", brandTitle: "贝塔", brandSubtitle: "贝塔副标题" } });
  await prisma.systemConfig.createMany({
    data: [
      { key: "multi_center_enabled", value: "false" },
      { key: "default_center_code", value: "default" },
    ],
  });
  const people = [
    ["user-wang", "王晓峰", "ROLE-01", "d-sales", "le-yz", "wang@launch.com", "center-default", "USER"],
    ["user-other", "其他经办", "ROLE-01", "d-sales", "le-yz", "other@launch.com", "center-default", "USER"],
    ["user-chen", "陈静", "ROLE-04", "d-sales", "le-yz", "chen@launch.com", "center-default", "USER"],
    ["user-it", "石彦琛", "ROLE-12", "d-sales", "le-yz", "it@launch.com", "center-default", "USER"],
    ["user-cfg", "林元稳", "ROLE-11", "d-sales", "le-yz", "cfg@launch.com", "center-default", "USER"],
    ["user-out", "外中心", "ROLE-01", "d-sales", "le-yz", "out@launch.com", "center-beta", "USER"],
    ["user-super", "赵衡", "ROLE-10", "d-sales", "le-yz", "super@launch.com", "center-default", "SUPER_ADMIN"],
    ["user-cadmin", "中心管理员", "ROLE-10", "d-sales", "le-yz", "cadmin@launch.com", "center-default", "CENTER_ADMIN"],
  ] as const;
  for (const [id, name, roleCode, departmentId, legalEntityId, email, homeCenterId, accountKind] of people) {
    const hashed = hashPassword(password);
    await prisma.user.create({
      data: { id, name, roleCode, title: name, departmentId, legalEntityId, email, homeCenterId, accountKind, passwordHash: hashed.hash, passwordSalt: hashed.salt },
    });
  }
  await prisma.counterparty.create({ data: { id: "cp-1", name: "比亚迪汽车工业有限公司", uscc: "91440300715200001A" } });
  await prisma.contract.createMany({
    data: [
      {
        id: "c-default",
        contractNo: "YZ-DEF-0001",
        name: "甲合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-other",
        centerId: "center-default",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        originalAmount: 120000,
        approvalAmount: 120000,
        status: "PERFORMING",
        businessLine: "SALES",
        background: "默认中心",
        bodyText: "甲合同机密正文",
      },
      {
        id: "c-beta",
        contractNo: "YZ-BETA-0001",
        name: "乙合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-other",
        centerId: "center-beta",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        originalAmount: 88000,
        approvalAmount: 88000,
        status: "PERFORMING",
        businessLine: "SALES",
        background: "另一中心",
        bodyText: "乙合同正文",
      },
    ],
  });
}, 60000);

afterAll(async () => {
  delete process.env.MULTI_CENTER_ENABLED;
  delete process.env.DEFAULT_CENTER_CODE;
  await prisma?.$disconnect();
});

describe("single-center mode by default", () => {
  it("treats a missing flag as off and lets an environment variable override the stored value", async () => {
    await prisma.systemConfig.delete({ where: { key: "multi_center_enabled" } });
    expect(await isMultiCenterEnabled()).toBe(false);
    await prisma.systemConfig.create({ data: { key: "multi_center_enabled", value: "false" } });
    process.env.MULTI_CENTER_ENABLED = "true";
    expect(await isMultiCenterEnabled()).toBe(true);
    delete process.env.MULTI_CENTER_ENABLED;
    expect(await isMultiCenterEnabled()).toBe(false);
    process.env.DEFAULT_CENTER_CODE = "beta";
    expect((await ensureDefaultCenter()).code).toBe("beta");
    delete process.env.DEFAULT_CENTER_CODE;
    expect((await ensureDefaultCenter()).code).toBe("default");
  });

  it("logs any active user into the default center without a center code and does not deny cross-center login", async () => {
    const home = await loginWithPassword({ account: "chen@launch.com", password });
    expect(home.center.code).toBe("default");
    const session = await resolveSession(home.token);
    expect(session?.centerId).toBe("center-default");
    expect(session?.accessMode).toBe("MEMBER");
    const outsider = await loginWithPassword({ account: "out@launch.com", password, centerCode: "beta" });
    expect(outsider.center.code).toBe("default");
    expect(await prisma.auditEvent.findFirst({ where: { action: "LOGIN_DENIED_CENTER" } })).toBeNull();
    expect(await listPublicCenters()).toEqual([]);
    expect(await resolveCenterLogin("beta")).toEqual({ kind: "single" });
    expect(await resolveCenterLogin("hq")).toEqual({ kind: "single" });
    const stayed = await switchCenter(home.token, "beta");
    expect(stayed.center.code).toBe("default");
    expect(await prisma.auditEvent.findFirst({ where: { action: "CENTER_SWITCH_DENIED" } })).toBeNull();
  });

  it("keeps RBAC and ABAC while center isolation is off", async () => {
    const both = await handleApi({ method: "GET", path: "contracts/search", query: { q: "合同" }, userId: "user-chen" });
    expect(both.body.ok).toBe(true);
    if (both.body.ok) {
      const names = (both.body.data as { name: string }[]).map((row) => row.name);
      expect(names).toHaveLength(2);
      expect(new Set(names)).toEqual(new Set(["甲合同", "乙合同"]));
    }
    const beta = await handleApi({ method: "GET", path: "contracts/c-beta", userId: "user-chen", centerId: "center-default" });
    expect(beta.status).toBe(200);
    expect(await prisma.auditEvent.findFirst({ where: { action: "CENTER_SCOPE_DENIED", objectId: "c-beta" } })).toBeNull();

    const hidden = await handleApi({ method: "GET", path: "contracts/c-default", userId: "user-wang" });
    expect(hidden.status).toBe(403);
    if (!hidden.body.ok) expect(hidden.body.error.code).toBe("ERR-SCOPE-001");
    expect(await prisma.auditEvent.findFirst({ where: { action: "CENTER_SCOPE_DENIED", objectId: "c-default", actorId: "user-wang" } })).toBeNull();

    const redacted = await handleApi({ method: "GET", path: "contracts/c-default", userId: "user-it" });
    expect(redacted.status).toBe(200);
    if (redacted.body.ok) {
      const detail = redacted.body.data as { access: string; contract: { approvalAmount: number | null; bodyText: string } };
      expect(detail.access).toBe("REDACTED");
      expect(detail.contract.approvalAmount).toBeNull();
      expect(detail.contract.bodyText).not.toContain("甲合同机密正文");
    }
    const approval = await handleApi({
      method: "POST",
      path: "approvals/x/business",
      userId: "user-cfg",
      body: { taskId: "missing", conclusion: "AGREE", reason: "配置岗不能审批" },
    });
    expect(approval.status).toBe(403);
    if (!approval.body.ok) expect(approval.body.error.code).toBe("ERR-AUTH-004");

    const created = await handleApi({
      method: "POST",
      path: "contracts",
      userId: "user-wang",
      body: { name: "新签合同", categoryL1: "销售", categoryL2: "产品与服务销售合同", counterpartyId: "cp-1", pricingMode: "FIXED", originalAmount: 1000 },
    });
    expect(created.body.ok).toBe(true);
    if (created.body.ok) {
      const row = await prisma.contract.findUnique({ where: { id: String((created.body.data as { contractId: string }).contractId) } });
      expect(row?.centerId).toBe("center-default");
    }
  });
});

describe("multi-center mode", () => {
  it("restores center login, isolation, independent entry, and switch authorization", async () => {
    await prisma.systemConfig.update({ where: { key: "multi_center_enabled" }, data: { value: "true" } });
    expect(await isMultiCenterEnabled()).toBe(true);
    const listed = await listPublicCenters();
    expect(listed.map((center) => center.code).sort()).toEqual(["beta", "default"]);
    expect(listed.map((center) => center.code)).not.toEqual(["hq", "south", "overseas"]);
    const entry = await resolveCenterLogin("beta");
    expect(entry.kind).toBe("ready");
    if (entry.kind === "ready") expect(entry.center.brandTitle).toBe("贝塔");
    expect((await resolveCenterLogin("missing-center")).kind).toBe("missing");

    await expect(loginWithPassword({ account: "out@launch.com", password, centerCode: "default" })).rejects.toMatchObject({ code: "ERR-SCOPE-001" });
    const denied = await prisma.auditEvent.findFirst({ where: { action: "LOGIN_DENIED_CENTER", actorId: "user-out" } });
    expect(denied).toBeTruthy();
    const outsider = await loginWithPassword({ account: "out@launch.com", password, centerCode: "beta" });
    expect(outsider.center.code).toBe("beta");
    await expect(loginWithPassword({ account: "chen@launch.com", password })).rejects.toMatchObject({ code: "ERR-SCOPE-001" });

    const legal = await handleApi({ method: "GET", path: "contracts/c-beta", userId: "user-chen", centerId: "center-default", accessMode: "MEMBER" });
    expect(legal.status).toBe(403);
    if (!legal.body.ok) expect(legal.body.error.code).toBe("ERR-SCOPE-001");
    const audit = await prisma.auditEvent.findFirst({ where: { action: "CENTER_SCOPE_DENIED", objectId: "c-beta", actorId: "user-chen" } });
    expect(audit?.detail).toContain("ERR-SCOPE-001");
    const own = await handleApi({ method: "GET", path: "contracts/c-default", userId: "user-chen", centerId: "center-default", accessMode: "MEMBER" });
    expect(own.status).toBe(200);

    const session = await loginWithPassword({ account: "chen@launch.com", password, centerCode: "default" });
    await expect(switchCenter(session.token, "beta")).rejects.toMatchObject({ code: "ERR-SCOPE-001" });
    expect(await prisma.auditEvent.findFirst({ where: { action: "CENTER_SWITCH_DENIED", actorId: "user-chen" } })).toBeTruthy();
    await prisma.centerUserAccess.create({
      data: { id: "grant-chen-beta", userId: "user-chen", centerId: "center-beta", scope: "SWITCH", grantedBy: "user-super", active: true },
    });
    const switched = await switchCenter(session.token, "beta");
    expect(switched.center.code).toBe("beta");
    expect(switched.accessMode).toBe("SWITCH");
    expect(await prisma.auditEvent.findFirst({ where: { action: "CENTER_SWITCH", actorId: "user-chen" } })).toBeTruthy();
    const superLogin = await loginWithPassword({ account: "super@launch.com", password, centerCode: "default" });
    const superSwitch = await switchCenter(superLogin.token, "beta");
    expect(superSwitch.center.code).toBe("beta");
  });
});

describe("center catalog", () => {
  it("lets only a super admin or config admin create, update, deactivate, and delete centers", async () => {
    const denied = await handleApi({
      method: "POST",
      path: "admin/centers",
      userId: "user-wang",
      body: { code: "nope", name: "不行" },
    });
    expect(denied.status).toBe(403);
    if (!denied.body.ok) expect(denied.body.error.code).toBe("ERR-AUTH-003");
    const centerAdmin = await handleApi({
      method: "POST",
      path: "admin/system-config",
      userId: "user-cadmin",
      body: { multiCenterEnabled: false },
    });
    expect(centerAdmin.status).toBe(403);
    const unreadable = await handleApi({ method: "GET", path: "admin/centers", userId: "user-wang" });
    expect(unreadable.status).toBe(403);

    const created = await handleApi({
      method: "POST",
      path: "admin/centers",
      userId: "user-cfg",
      body: { code: "Harbor", name: "港区", brandTitle: "港区标题", brandSubtitle: "港区副标题" },
    });
    expect(created.body.ok).toBe(true);
    if (!created.body.ok) return;
    const harbor = created.body.data as { id: string; code: string; name: string; brandTitle: string };
    expect(harbor.code).toBe("harbor");
    expect((await listPublicCenters()).map((center) => center.code)).toContain("harbor");

    const updated = await handleApi({
      method: "POST",
      path: "admin/centers/update",
      userId: "user-super",
      body: { centerId: harbor.id, code: "harbor-2", name: "港区更新", brandTitle: "新标题", brandSubtitle: "新副标题", active: "true" },
    });
    expect(updated.body.ok).toBe(true);
    if (updated.body.ok) {
      const row = updated.body.data as { code: string; name: string; brandTitle: string; brandSubtitle: string };
      expect(row.code).toBe("harbor-2");
      expect(row.name).toBe("港区更新");
      expect(row.brandTitle).toBe("新标题");
      expect(row.brandSubtitle).toBe("新副标题");
    }
    const removed = await handleApi({ method: "POST", path: "admin/centers/delete", userId: "user-super", body: { centerId: harbor.id } });
    expect(removed.body.ok).toBe(true);
    if (removed.body.ok) expect(removed.body.data).toMatchObject({ deleted: true, deactivated: false });
    expect(await prisma.center.findUnique({ where: { id: harbor.id } })).toBeNull();

    const busy = await handleApi({
      method: "POST",
      path: "admin/centers",
      userId: "user-super",
      body: { code: "busy", name: "有数据的中心", brandTitle: "有数据" },
    });
    expect(busy.body.ok).toBe(true);
    if (!busy.body.ok) return;
    const busyId = (busy.body.data as { id: string }).id;
    await prisma.contract.create({
      data: {
        id: "c-busy",
        contractNo: "YZ-BUSY-0001",
        name: "占用中心的合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-wang",
        centerId: busyId,
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        businessLine: "SALES",
        background: "关联",
        bodyText: "正文",
      },
    });
    const deactivated = await handleApi({ method: "POST", path: "admin/centers/delete", userId: "user-cfg", body: { centerId: busyId } });
    expect(deactivated.body.ok).toBe(true);
    if (deactivated.body.ok) expect(deactivated.body.data).toMatchObject({ deleted: false, deactivated: true });
    expect((await prisma.center.findUnique({ where: { id: busyId } }))?.active).toBe(false);

    const protect = await handleApi({ method: "POST", path: "admin/centers/delete", userId: "user-super", body: { centerId: "center-default" } });
    expect(protect.status).toBe(403);
    if (!protect.body.ok) expect(protect.body.error.message).toContain("默认中心");
    const disableDefault = await handleApi({
      method: "POST",
      path: "admin/centers/update",
      userId: "user-super",
      body: { centerId: "center-default", active: false },
    });
    expect(disableDefault.status).toBe(403);
    expect((await prisma.center.findUnique({ where: { id: "center-default" } }))?.active).toBe(true);
  });
});
