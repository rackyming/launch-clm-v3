import { describe, expect, it } from "vitest";
import { ACL_SUBJECTS, defaultAclMatrix, visibleModuleCodes } from "./acl-matrix";
import { deskProfile, deskSubject, primaryModule, ROLE_PROFILES, subjectsCoverAcl } from "./role-desk";

describe("fourteen role desks", () => {
  it("covers every ACL subject exactly once", () => {
    expect(ROLE_PROFILES).toHaveLength(14);
    expect(subjectsCoverAcl()).toBe(true);
    expect(ROLE_PROFILES.map((item) => item.subject).sort()).toEqual([...ACL_SUBJECTS].sort());
  });

  it("keeps one primary action inside the role read set", () => {
    const matrix = defaultAclMatrix();
    for (const profile of ROLE_PROFILES) {
      expect(profile.primary.label.trim().length).toBeGreaterThan(0);
      const moduleCode = primaryModule(profile.primary.href);
      const kind = profile.subject === "SUPER_ADMIN" || profile.subject === "CENTER_ADMIN" ? profile.subject : "USER";
      const role = kind === "USER" ? profile.subject : "NONE";
      expect(profile.readModules).toEqual(visibleModuleCodes(matrix, role, kind));
      expect(profile.readModules).toContain(moduleCode);
    }
    expect(ROLE_PROFILES.filter((item) => item.family === "initiate").every((item) => item.primary.label === "+ 发起合同审查")).toBe(true);
  });

  it("groups duties the way each desk is staffed", () => {
    const family = (name: string) => ROLE_PROFILES.filter((item) => item.family === name).map((item) => item.subject);
    expect(family("initiate")).toEqual(["ROLE-01", "ROLE-02"]);
    expect(family("review")).toEqual(["ROLE-03", "ROLE-04"]);
    expect(family("decision")).toEqual(["ROLE-05", "ROLE-06", "ROLE-07", "ROLE-10"]);
    expect(family("seal")).toEqual(["ROLE-08", "ROLE-09"]);
    expect(family("govern")).toEqual(["ROLE-11", "ROLE-12", "SUPER_ADMIN", "CENTER_ADMIN"]);
    expect(deskSubject("ROLE-10", "SUPER_ADMIN")).toBe("SUPER_ADMIN");
    expect(deskSubject("ROLE-10", "CENTER_ADMIN")).toBe("CENTER_ADMIN");
    expect(deskSubject("ROLE-04", "USER")).toBe("ROLE-04");
    expect(deskProfile("ROLE-08").metrics.map((item) => item.key)).toEqual(["seal", "archive", "finance"]);
    expect(deskProfile("ROLE-11").metrics.map((item) => item.key)).toEqual(["dual", "perm", "denied", "audit"]);
    expect(deskProfile("ROLE-03").metrics.map((item) => item.key)).toEqual(["review", "high", "lowconf", "sla"]);
  });
});
