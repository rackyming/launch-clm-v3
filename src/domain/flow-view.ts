export type FlowState = "done" | "current" | "upcoming";

export const FLOW_STATE_LABEL: Record<FlowState, string> = {
  done: "已审",
  current: "当前待审",
  upcoming: "未到达",
};

export function flowNodeState(input: {
  index: number;
  currentIndex: number;
  hasTasks: boolean;
  pending: boolean;
  allDone: boolean;
}): FlowState {
  if (input.pending || (input.currentIndex >= 0 && input.index === input.currentIndex)) return "current";
  if ((input.currentIndex >= 0 && input.index < input.currentIndex) || (input.hasTasks && input.allDone)) return "done";
  return "upcoming";
}

/** Last node index to draw. Always includes the current node and one step ahead when they exist. */
export function flowHorizon(currentIndex: number, taskIndexes: number[], nodeCount: number) {
  if (nodeCount <= 0) return -1;
  const furthest = taskIndexes.reduce((max, index) => Math.max(max, index), -1);
  const desired = Math.max(currentIndex + 1, furthest, Math.min(5, nodeCount - 1));
  return Math.min(nodeCount - 1, Math.max(desired, 0));
}

/**
 * Countersign and group votes stay hidden until the viewer is allowed to see them.
 * A hidden opinion never contributes its conclusion or reason to the caption.
 */
export function opinionCaption(
  opinion: { hidden: boolean; conclusion: string; reason: string | null } | null | undefined,
  pending = false,
): string {
  if (!opinion) return pending ? "待审" : "未到达";
  if (opinion.hidden) return "意见不可见";
  const conclusion =
    opinion.conclusion === "AGREE" || opinion.conclusion === "APPROVE"
      ? "同意"
      : opinion.conclusion === "RETURN"
        ? "退回"
        : opinion.conclusion === "REJECT"
          ? "反对"
          : opinion.conclusion === "VETO"
            ? "否决"
            : opinion.conclusion;
  return opinion.reason ? `${conclusion} · ${opinion.reason}` : conclusion || "已提交";
}

export type Urgency = "overdue" | "urgent" | "soon" | "normal";

export const URGENCY_ORDER: { key: Urgency; label: string; hint: string }[] = [
  { key: "overdue", label: "已超时", hint: "超过节点时限，先处理这些" },
  { key: "urgent", label: "加急", hint: "发起时标记了加急" },
  { key: "soon", label: "24 小时内到期", hint: "时限临近" },
  { key: "normal", label: "常规", hint: "仍在时限内" },
];

export function urgencyOf(task: { dueAt: string | null; urgent: boolean }, now = Date.now()): Urgency {
  if (task.dueAt && new Date(task.dueAt).getTime() < now) return "overdue";
  if (task.urgent) return "urgent";
  if (task.dueAt && new Date(task.dueAt).getTime() - now <= 24 * 3600 * 1000) return "soon";
  return "normal";
}

export type BoardTask = {
  id: string;
  kind: string;
  nodeCode: string;
  nodeName: string;
  dueAt: string | null;
  contract: {
    id: string;
    name: string;
    counterparty: string;
    tierLabel: string;
    amountTier: string | null;
    approvalAmount: number | null;
    access: string;
    urgent: boolean;
    simpleChannel: boolean;
    aiIncomplete: boolean;
    categoryL1: string;
    high: number;
    mid: number;
    low: number;
    ownerName: string;
  };
};
