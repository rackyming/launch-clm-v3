import type { ContractStatus } from "./catalog";

export type ContractEvent =
  | "CONFIRM_FIELDS"
  | "SUBMIT"
  | "BLOCK"
  | "SCREEN_DONE"
  | "COUNTERSIGN_PASS"
  | "COUNTERSIGN_RETURN"
  | "BUSINESS_LOW"
  | "BUSINESS_UP"
  | "DECIDE_PASS"
  | "DECIDE_UP"
  | "DECIDE_VETO"
  | "DECIDE_FAIL"
  | "FINAL_LOCK"
  | "START_SEAL"
  | "SEAL_DONE"
  | "ARCHIVE_OK"
  | "START_PERFORM"
  | "CLOSE"
  | "WITHDRAW"
  | "VOID"
  | "RESUBMIT";

const EDGES: Record<string, Partial<Record<ContractEvent, ContractStatus>>> = {
  DRAFT: { CONFIRM_FIELDS: "FIELD_CONFIRMING", VOID: "VOIDED" },
  FIELD_CONFIRMING: { SUBMIT: "SCREENING", VOID: "VOIDED" },
  SCREENING: { BLOCK: "RETURNED", SCREEN_DONE: "COUNTERSIGNING" },
  COUNTERSIGNING: { COUNTERSIGN_PASS: "BUSINESS_REVIEW", COUNTERSIGN_RETURN: "RETURNED", WITHDRAW: "WITHDRAWN" },
  BUSINESS_REVIEW: { BUSINESS_LOW: "APPROVED", BUSINESS_UP: "DECIDING", COUNTERSIGN_RETURN: "RETURNED" },
  DECIDING: { DECIDE_PASS: "APPROVED", DECIDE_UP: "DECIDING", DECIDE_VETO: "REJECTED", DECIDE_FAIL: "RETURNED" },
  APPROVED: { FINAL_LOCK: "FINAL_LOCKED", RESUBMIT: "SCREENING" },
  FINAL_LOCKED: { START_SEAL: "SEALING", RESUBMIT: "SCREENING" },
  SEALING: { SEAL_DONE: "ARCHIVING" },
  ARCHIVING: { ARCHIVE_OK: "PERFORMING" },
  PERFORMING: { CLOSE: "CLOSED", RESUBMIT: "SCREENING" },
  RETURNED: { RESUBMIT: "SCREENING", VOID: "VOIDED" },
  REJECTED: { RESUBMIT: "SCREENING" },
};

export function transition(from: ContractStatus, event: ContractEvent): ContractStatus | null {
  return EDGES[from]?.[event] ?? null;
}

export function canWithdraw(status: ContractStatus, approvalActions: number) {
  return (status === "COUNTERSIGNING" || status === "SCREENING" || status === "FIELD_CONFIRMING") && approvalActions === 0;
}
