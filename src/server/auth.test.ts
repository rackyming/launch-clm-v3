import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "./password";

const db = "/tmp/yz-center-auth.db";
process.env.DATABASE_URL = `file:${db}`;
process.env.AUTH_MODE = "production";

type Api = typeof import("./router").handleApi;
type DB = typeof import("./db").prisma;

let handleApi: Api;
let prisma: DB;
let loginWithPassword: typeof import("./auth").loginWithPassword;
let resolveSession: typeof import("./auth").resolveSession;
let changePassword: typeof import("./auth").changePassword;
let authMode: typeof import("./auth").authMode;
let runWithCenter: typeof import("./request-context").runWithCenter;
let searchContracts: typeof import("./queries").searchContracts;
let contractDetail: typeof import("./queries").contractDetail;
let workbench: typeof import("./queries").workbench;
let dashboardBundle: typeof import("./queries").dashboardBundle;

const password = "Center#Test1";

beforeAll(async () => {
  rmSync(db, { force: true });
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    env: { ...process.env, DATABASE_URL: `file:${db}` },
    stdio: "pipe",
  });
  prisma = (await import("./db")).prisma;
  handleApi = (await import("./router")).handleApi;
  ({ loginWithPassword, resolveSession, changePassword, authMode } = await import("./auth"));
  ({ runWithCenter } = await import("./request-context"));
  ({ searchContracts, contractDetail, workbench, dashboardBundle } = await import("./queries"));

  await prisma.legalEntity.createMany({
    data: [
      { id: "le-yz", name: "深圳市元征科技股份有限公司", code: "YZ", uscc: "9144030071526726XG" },
      { id: "le-south", name: "元征科技（华南）有限公司", code: "YZ-S", uscc: "91440101MA5C0S0UTH" },
    ],
  });
  await prisma.department.createMany({
    data: [
      { id: "d-sales", name: "销售市场部", legalEntityId: "le-yz" },
      { id: "d-south", name: "华南销售部", legalEntityId: "le-south" },
    ],
  });
  await prisma.center.createMany({
    data: [
      { id: "center-hq", code: "hq", name: "集团总部", brandTitle: "总部", brandSubtitle: "元征" },
      { id: "center-south", code: "south", name: "华南分子公司", brandTitle: "华南", brandSubtitle: "华南" },
    ],
  });
  await prisma.centerOrgScope.createMany({
    data: [
      { id: "scope-hq", centerId: "center-hq", legalEntityId: "le-yz" },
      { id: "scope-south", centerId: "center-south", legalEntityId: "le-south" },
    ],
  });
  const whitelist = JSON.stringify(["ROLE-01", "ROLE-02", "ROLE-03", "ROLE-04", "ROLE-05", "ROLE-06", "ROLE-07", "ROLE-08", "ROLE-09", "ROLE-10"]);
  const people = [
    ["user-li", "李卫东", "ROLE-02", "d-sales", "le-yz", "liwd@launch.com", "center-hq", "USER"],
    ["user-south", "王华南", "ROLE-01", "d-south", "le-south", "south.wang@launch.com", "center-south", "USER"],
    ["user-chen", "陈静", "ROLE-04", "d-sales", "le-yz", "chenj@launch.com", "center-hq", "USER"],
    ["user-lock", "锁定", "ROLE-01", "d-sales", "le-yz", "lock@launch.com", "center-hq", "USER"],
    ["user-pw", "改密", "ROLE-01", "d-sales", "le-yz", "pw@launch.com", "center-hq", "USER"],
    ["user-admin-south", "陈启南", "ROLE-10", "d-south", "le-south", "admin.south@launch.com", "center-south", "CENTER_ADMIN"],
    ["user-super", "赵衡", "ROLE-10", "d-sales", "le-yz", "super@launch.com", "center-hq", "SUPER_ADMIN"],
  ] as const;
  for (const [id, name, roleCode, departmentId, legalEntityId, email, homeCenterId, accountKind] of people) {
    const hashed = hashPassword(password);
    await prisma.user.create({
      data: { id, name, roleCode, title: name, departmentId, legalEntityId, email, homeCenterId, accountKind, passwordHash: hashed.hash, passwordSalt: hashed.salt },
    });
  }
  await prisma.centerAdminScope.create({ data: { id: "adm-south", userId: "user-admin-south", centerId: "center-south", roleWhitelist: whitelist } });
  await prisma.centerUserAccess.create({
    data: { id: "acc-chen", userId: "user-chen", centerId: "center-south", scope: "READ", grantedBy: "user-super", active: true },
  });
  delete process.env.MULTI_CENTER_ENABLED;
  delete process.env.DEFAULT_CENTER_CODE;
  await prisma.systemConfig.createMany({
    data: [
      { key: "multi_center_enabled", value: "true" },
      { key: "default_center_code", value: "hq" },
    ],
  });
  await prisma.contract.createMany({
    data: [
      {
        id: "c-hq",
        contractNo: "YZ-HQ-0001",
        name: "总部机密合同",
        legalEntityId: "le-yz",
        departmentId: "d-sales",
        ownerId: "user-li",
        centerId: "center-hq",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        originalAmount: 100000,
        approvalAmount: 100000,
        status: "PERFORMING",
        businessLine: "SALES",
        background: "总部",
        bodyText: "总部机密正文",
      },
      {
        id: "c-south",
        contractNo: "YZ-HN-0001",
        name: "华南服务合同",
        legalEntityId: "le-south",
        departmentId: "d-south",
        ownerId: "user-south",
        centerId: "center-south",
        categoryL1: "销售",
        categoryL2: "产品与服务销售合同",
        relationType: "NEW",
        pricingMode: "FIXED",
        originalAmount: 80000,
        approvalAmount: 80000,
        status: "PERFORMING",
        businessLine: "SALES",
        background: "华南",
        bodyText: "华南正文",
      },
    ],
  });
}, 60000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("multi-center login and isolation", () => {
  it("defaults to production authentication", () => {
    expect(authMode()).toBe("production");
  });

  it("logs a member into their center and refuses another center", async () => {
    const ok = await loginWithPassword({ account: "liwd@launch.com", password, centerCode: "hq" });
    expect(ok.center.code).toBe("hq");
    const session = await resolveSession(ok.token);
    expect(session?.userId).toBe("user-li");
    expect(session?.centerId).toBe("center-hq");
    await expect(loginWithPassword({ account: "south.wang@launch.com", password, centerCode: "hq" })).rejects.toMatchObject({ code: "ERR-SCOPE-001" });
    const denied = await prisma.auditEvent.findFirst({ where: { action: "LOGIN_DENIED_CENTER", actorId: "user-south" } });
    expect(denied).toBeTruthy();
  });

  it("locks the account for 15 minutes after five failures", async () => {
    for (let i = 0; i < 5; i += 1) {
      await expect(loginWithPassword({ account: "lock@launch.com", password: "bad-password", centerCode: "hq" })).rejects.toMatchObject({ code: "ERR-AUTH-003" });
    }
    await expect(loginWithPassword({ account: "lock@launch.com", password, centerCode: "hq" })).rejects.toMatchObject({ code: "ERR-AUTH-006" });
    const user = await prisma.user.findUnique({ where: { id: "user-lock" } });
    expect(user?.lockedUntil && user.lockedUntil.getTime()).toBeGreaterThan(Date.now() + 10 * 60 * 1000);
  }, 30000);

  it("hides the other center from lists and rejects a direct link", async () => {
    await runWithCenter({ centerId: "center-south", enforce: true, accessMode: "MEMBER", userId: "user-south" }, async () => {
      const rows = await searchContracts("user-south", "合同");
      expect(rows.map((row) => row.id)).toEqual(["c-south"]);
      expect(JSON.stringify(rows)).not.toContain("总部机密");
      const bench = await workbench("user-south");
      expect(bench.metrics.owned).toBe(1);
      const bundle = await dashboardBundle("user-south");
      expect(bundle.contracts.map((contract) => contract.id)).toEqual(["c-south"]);
      const detail = await contractDetail("user-south", "c-hq");
      expect(detail).toEqual({ access: "NONE", scopeDenied: true });
    });
    const leaked = await handleApi({ method: "GET", path: "contracts/c-hq", userId: "user-south", centerId: "center-south", accessMode: "MEMBER" });
    expect(leaked.status).toBe(403);
    if (!leaked.body.ok) expect(leaked.body.error.code).toBe("ERR-SCOPE-001");
    const audit = await prisma.auditEvent.findFirst({ where: { action: "CENTER_SCOPE_DENIED", objectId: "c-hq", actorId: "user-south" } });
    expect(audit?.detail).toContain("ERR-SCOPE-001");
    const open = await contractDetail("user-chen", "c-hq");
    expect(open && "contract" in open ? open.contract?.name : undefined).toBe("总部机密合同");
  });

  it("lets a read grant view the other center but not mutate it", async () => {
    const login = await loginWithPassword({ account: "chenj@launch.com", password, centerCode: "south" });
    expect(login.accessMode).toBe("READ");
    await prisma.centerRoleMap.create({
      data: { id: "crm-south-04", centerId: "center-south", roleCode: "ROLE-04", displayName: "法务", dataBoundary: "DEPARTMENT" },
    });
    const seen = await handleApi({ method: "GET", path: "contracts/c-south", userId: "user-chen", centerId: "center-south", accessMode: "READ" });
    expect(seen.body.ok).toBe(true);
    const write = await handleApi({
      method: "POST",
      path: "contracts/c-south/withdraw",
      userId: "user-chen",
      centerId: "center-south",
      accessMode: "READ",
      body: { reason: "不应写入" },
    });
    expect(write.status).toBe(403);
    if (!write.body.ok) expect(write.body.error.code).toBe("ERR-SCOPE-001");
  });

  it("stops a center admin from touching another center, a super admin, or a role outside the whitelist", async () => {
    const superHit = await handleApi({
      method: "POST",
      path: "admin/center/users/status",
      userId: "user-admin-south",
      centerId: "center-south",
      body: { userId: "user-super", active: false },
    });
    expect(superHit.status).toBe(403);
    const otherCenter = await handleApi({
      method: "POST",
      path: "admin/center/users/status",
      userId: "user-admin-south",
      centerId: "center-south",
      body: { userId: "user-li", active: false },
    });
    expect(otherCenter.status).toBe(403);
    const role = await handleApi({
      method: "POST",
      path: "admin/center/users/role",
      userId: "user-admin-south",
      centerId: "center-south",
      body: { userId: "user-south", roleCode: "ROLE-12" },
    });
    expect(role.status).toBe(403);
    const created = await handleApi({
      method: "POST",
      path: "admin/center/users",
      userId: "user-admin-south",
      centerId: "center-south",
      body: { name: "新同事", email: "new.south@launch.com", roleCode: "ROLE-01", title: "经办", departmentId: "d-south", password: "Center#Test1" },
    });
    expect(created.body.ok).toBe(true);
    const newbie = await loginWithPassword({ account: "new.south@launch.com", password: "Center#Test1", centerCode: "south" });
    expect(newbie.center.code).toBe("south");
    await expect(loginWithPassword({ account: "new.south@launch.com", password: "Center#Test1", centerCode: "hq" })).rejects.toMatchObject({ code: "ERR-SCOPE-001" });
    const still = await prisma.user.findUnique({ where: { id: "user-super" } });
    expect(still?.active).toBe(true);
  });

  it("revokes every session when the password changes", async () => {
    const first = await loginWithPassword({ account: "pw@launch.com", password, centerCode: "hq" });
    await changePassword("user-pw", password, "Center#Next9");
    expect(await resolveSession(first.token)).toBeNull();
    const again = await loginWithPassword({ account: "pw@launch.com", password: "Center#Next9", centerCode: "hq" });
    expect(again.token).not.toBe(first.token);
    const issued = await handleApi({ method: "POST", path: "auth/login", userId: "", body: { account: "pw@launch.com", password: "Center#Next9", centerCode: "hq" } });
    expect(issued.body.ok).toBe(true);
    if (issued.body.ok) expect(issued.body.data).not.toHaveProperty("token");
    expect(issued.cookie?.op).toBe("set");
  });
});
