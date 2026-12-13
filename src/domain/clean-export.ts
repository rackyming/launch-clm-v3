import { CLEAN_EXPORT_CHECKS } from "./catalog";
import { fail, type Result } from "./errors";

const RESIDUE = [
  { id: "strip_revisions", pattern: /\[REV\]|w:del|w:ins|修订痕迹/ },
  { id: "strip_comments", pattern: /\[COMMENT\]|批注：/ },
  { id: "strip_risk_notes", pattern: /\[RISK\]|内部风险意见|风险包批注/ },
  { id: "strip_hidden", pattern: /\[HIDDEN\]|隐藏文字/ },
  { id: "strip_metadata", pattern: /\[META\]|docProps\/creator|模板路径：/ },
];

export function externalFileName(contractNo: string, title: string) {
  const safe = title.replace(/[\\/:*?"<>|]/g, "").slice(0, 40);
  return `${contractNo}_${safe}.docx`;
}

export function scanCleanExport(input: {
  sourceText: string;
  initiatorId: string;
  reviewerId: string | null;
  versionCurrent: boolean;
  fileName: string;
  contractNo: string;
}): Result<{ checklist: { id: string; label: string; pass: boolean; note: string }[]; fileName: string }> {
  if (!input.versionCurrent) return fail("ERR-EXPORT-001", "不是当前有效版本");
  if (!input.reviewerId) return fail("ERR-EXPORT-002", "缺少复核人");
  if (input.reviewerId === input.initiatorId) return fail("ERR-EXPORT-002");

  const residues = RESIDUE.filter((r) => r.pattern.test(input.sourceText));
  const checklist = CLEAN_EXPORT_CHECKS.map((item) => {
    if (item.id === "accept_revisions") {
      return { ...item, pass: !/\[REV\]/.test(input.sourceText), note: "已采纳修订并移除修订标记" };
    }
    if (item.id === "rename") {
      const pass = input.fileName === externalFileName(input.contractNo, input.fileName.split("_").slice(1).join("_").replace(/\.docx$/, "")) || input.fileName.startsWith(input.contractNo);
      return { ...item, pass: input.fileName.startsWith(input.contractNo) && input.fileName.endsWith(".docx"), note: input.fileName };
    }
    const hit = residues.find((r) => r.id === item.id);
    return { ...item, pass: !hit, note: hit ? "残留扫描未通过" : "未发现残留" };
  });
  if (checklist.some((c) => !c.pass)) return fail("ERR-EXPORT-001", checklist.filter((c) => !c.pass).map((c) => c.label).join("、"));
  return { ok: true, data: { checklist, fileName: input.fileName } };
}

export function stripInternal(sourceText: string) {
  return sourceText
    .replace(/\[REV\][\s\S]*?\[\/REV\]/g, "")
    .replace(/\[COMMENT\][\s\S]*?\[\/COMMENT\]/g, "")
    .replace(/\[RISK\][\s\S]*?\[\/RISK\]/g, "")
    .replace(/\[HIDDEN\][\s\S]*?\[\/HIDDEN\]/g, "")
    .replace(/\[META\][\s\S]*?\[\/META\]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
