import {
  acceptArchive,
  addTxn,
  backtest,
  businessDecision,
  castVote,
  cleanExport,
  closeContract,
  confirmBaseline,
  confirmFields,
  confirmPlan,
  createContract,
  createImport,
  decideDiff,
  dingtalkCallback,
  disposeAlert,
  disposeRisk,
  dueDiligence,
  extractFields,
  feedbackRisk,
  finalLock,
  handover,
  heartbeat,
  markRead,
  printSeal,
  publishRule,
  registerReturn,
  registerSeal,
  reportRisk,
  reviewRule,
  rollbackImport,
  routePreview,
  runHrSync,
  saveAclMatrix,
  saveConfig,
  saveDeptMode,
  saveUiMode,
  signedReturn,
  submitContract,
  submitPackage,
  urge,
  withdrawContract,
} from "./engine";
import { searchContracts } from "./queries";
import { apiFail } from "./http";
import { loadActor } from "./access";

export async function handleApi(input: { method: string; path: string; body?: Record<string, unknown>; query?: Record<string, string>; userId: string }) {
  try {
    const data = await dispatch(input);
    return { status: 200, body: { ok: true as const, data } };
  } catch (error) {
    return apiFail(error);
  }
}

async function dispatch(input: { method: string; path: string; body?: Record<string, unknown>; query?: Record<string, string>; userId: string }) {
  const path = input.path.replace(/^\/api\/v3/, "").replace(/^\//, "");
  const body = input.body || {};
  const { userId } = input;
  if (path === "health") return { service: "yuanzheng-contract-ai", version: "3.0.0" };
  if (path === "me") return loadActor(userId);
  if (path === "contracts/search") return searchContracts(userId, input.query?.q || String(body.q || ""));

  const parts = path.split("/");
  if (input.method === "POST" && path === "contracts") return createContract(userId, body as never);
  if (parts[0] === "contracts" && parts[2] === "extract") return extractFields(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "fields") return confirmFields(userId, parts[1], (body.fields as never) || []);
  if (parts[0] === "contracts" && parts[2] === "route-preview") return routePreview(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "submit") return submitContract(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "withdraw") return withdrawContract(userId, parts[1], String(body.reason || ""));
  if (parts[0] === "contracts" && parts[2] === "clean-export") return cleanExport(userId, parts[1], String(body.reviewerId || ""));
  if (parts[0] === "contracts" && parts[2] === "counterparty-returns" && parts[4] === "decide") return decideDiff(userId, String(body.diffId), body.decision as never, String(body.reason || ""));
  if (parts[0] === "contracts" && parts[2] === "counterparty-returns") return registerReturn(userId, parts[1], body as never);
  if (parts[0] === "contracts" && parts[2] === "final-lock") return finalLock(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "signed-returns") return signedReturn(userId, parts[1], (body.pages as never) || []);
  if (parts[0] === "contracts" && parts[2] === "performance-plan") return confirmPlan(userId, parts[1], (body.itemIds as string[]) || []);
  if (parts[0] === "contracts" && parts[2] === "close") return closeContract(userId, parts[1]);
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "dispose") return disposeRisk(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "feedback") return feedbackRisk(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "packages" && parts[3] === "read") return markRead(userId, parts[2], String(body.nonHitId));
  if (parts[0] === "risk" && parts[1] === "packages" && parts[3] === "submit") return submitPackage(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "reports") return reportRisk(userId, String(body.contractId), String(body.facts || ""));
  if (parts[0] === "approvals" && parts[2] === "votes") return castVote(userId, body as never);
  if (parts[0] === "approvals" && parts[2] === "business") return businessDecision(userId, String(body.taskId), body.conclusion as never, String(body.reason || ""));
  if (parts[0] === "approvals" && parts[2] === "urge") return urge(userId, String(body.taskId));
  if ((parts[0] === "approvals" || parts[0] === "contracts") && parts[2] === "read-session") {
    return heartbeat(userId, parts[1], {
      taskId: body.taskId as string,
      deltaMs: Number(body.deltaMs || 0),
      contextExpanded: !!body.contextExpanded,
      foreground: body.foreground !== false,
      viaH5: !!body.viaH5,
    });
  }
  if (path === "dingtalk/callback") return dingtalkCallback(body as never);
  if (parts[0] === "dingtalk" && parts[2] === "heartbeat") {
    const { prisma } = await import("./db");
    const card = await prisma.dingtalkCard.findUnique({ where: { id: parts[1] } });
    if (!card) throw new Error("决策卡不存在");
    return heartbeat(card.userId, card.contractId, {
      taskId: card.taskId,
      deltaMs: Number(body.deltaMs || 0),
      contextExpanded: !!body.contextExpanded,
      foreground: body.foreground !== false,
      viaH5: true,
    });
  }
  if (parts[0] === "seal" && parts[2] === "print") return printSeal(userId, parts[1], Number(body.copies || 2));
  if (parts[0] === "seal" && parts[2] === "register") return registerSeal(userId, parts[1], String(body.note || "核验通过"));
  if (parts[0] === "archives" && parts[2] === "accept") return acceptArchive(userId, parts[1], body as never);
  if (path === "finance/transactions") return addTxn(userId, body as never);
  if (path === "counterparty/due-diligence") return dueDiligence(userId, String(body.counterpartyId), body.contractId as string | undefined);
  if (parts[0] === "counterparty" && parts[2] === "dispose") return disposeAlert(userId, parts[1], body as never);
  if (parts[0] === "rules" && parts[2] === "review") return reviewRule(userId, parts[1], body.decision as never, String(body.comment || ""));
  if (parts[0] === "rules" && parts[2] === "publish") return publishRule(userId, parts[1]);
  if (parts[0] === "rules" && parts[2] === "backtest") return backtest(userId, parts[1]);
  if (path === "import/batches" && input.method === "POST") return createImport(userId, body as never);
  if (parts[0] === "import" && parts[1] === "batches" && parts[3] === "rollback") return rollbackImport(userId, parts[2], String(body.reason || ""));
  if (parts[0] === "import" && parts[1] === "items" && parts[3] === "baseline") return confirmBaseline(userId, parts[2]);
  if (path === "admin/handover") return handover(userId, body as never);
  if (path === "admin/config") return saveConfig(userId, String(body.key), String(body.value));
  if (path === "admin/hr-sync") return runHrSync(userId);
  if (path === "me/ui-mode") return saveUiMode(userId, String(body.mode || ""));
  if (path === "admin/acl-matrix") return saveAclMatrix(userId, body.matrix ?? body);
  if (path === "admin/dept-mode") return saveDeptMode(userId, String(body.departmentId || ""), String(body.mode || ""));
  throw new Error(`未知接口 ${path}`);
}
