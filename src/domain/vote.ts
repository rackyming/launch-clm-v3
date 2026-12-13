export type VoteValue = "APPROVE" | "REJECT" | "VETO";

export interface Ballot {
  userId: string;
  vote: VoteValue | null;
  isChair: boolean;
  recused: boolean;
}

export type Judgement =
  | { status: "PENDING"; reason: string; approve: number; reject: number; eligible: number }
  | { status: "PASS"; reason: string; approve: number; reject: number; eligible: number }
  | { status: "REJECT"; reason: string; approve: number; reject: number; eligible: number }
  | { status: "ESCALATE"; reason: string; approve: number; reject: number; eligible: number }
  | { status: "VETO"; reason: string; approve: number; reject: number; eligible: number };

/**
 * K3 group judgement.
 * Timeout never counts as approval. Recused members leave the denominator.
 * Chair veto ends the round immediately. HIMT has no chair veto.
 */
export function judgeBallots(ballots: Ballot[], mode: "GROUP" | "HIMT"): Judgement {
  const active = ballots.filter((b) => !b.recused);
  const pending = active.filter((b) => b.vote == null);
  const approve = active.filter((b) => b.vote === "APPROVE").length;
  const reject = active.filter((b) => b.vote === "REJECT").length;
  const base = { approve, reject, eligible: active.length };

  if (mode === "GROUP") {
    const chairVeto = active.find((b) => b.isChair && b.vote === "VETO");
    if (chairVeto) {
      return { status: "VETO", reason: "组长一票否决，退回经办人，未投票任务关闭", ...base };
    }
  }

  if (pending.length) {
    return {
      status: "PENDING",
      reason: `仍有 ${pending.length} 人未投票。超时只催办，不视为同意或弃权`,
      ...base,
    };
  }

  if (active.length === 0) {
    return { status: "ESCALATE", reason: "出席成员均已回避，升级处理", ...base };
  }

  if (mode === "HIMT") {
    if (approve > active.length / 2) {
      return { status: "PASS", reason: "HIMT 同意票超过出席成员半数", ...base };
    }
    return { status: "ESCALATE", reason: "HIMT 平票或无多数，升级董事长", ...base };
  }

  const chair = active.find((b) => b.isChair);
  const chairVote = chair?.vote;
  const majorityApprove = approve > active.length / 2;
  const majorityReject = reject > active.length / 2;
  const tie = approve === reject;

  if (tie) return { status: "ESCALATE", reason: "平票，升级上一决策层（RT-07）", ...base };
  if (majorityApprove && chairVote === "APPROVE") {
    return { status: "PASS", reason: "多数同意且组长同意", ...base };
  }
  if (majorityApprove && chairVote === "REJECT") {
    return { status: "ESCALATE", reason: "多数同意但组长反对（未否决），升级上一决策层", ...base };
  }
  if (majorityReject && chairVote === "APPROVE") {
    return { status: "ESCALATE", reason: "多数反对且组长同意，升级上一决策层", ...base };
  }
  if (majorityReject && chairVote === "REJECT") {
    return { status: "REJECT", reason: "多数反对且组长反对，退回经办人补正", ...base };
  }
  return { status: "ESCALATE", reason: "未形成可执行多数，升级上一决策层", ...base };
}

/** Professional countersign: hidden until submission, pass only when every required opinion is AGREE. */
export function countersignGate(opinions: { userId: string; conclusion: "AGREE" | "RETURN" | "REJECT" | null }[]) {
  const pending = opinions.filter((o) => o.conclusion == null);
  if (pending.length) return { ok: false as const, code: "ERR-APPROVAL-001" as const, reason: "专业会签尚未全部独立提交" };
  const blocked = opinions.filter((o) => o.conclusion !== "AGREE");
  if (blocked.length) return { ok: false as const, code: "ERR-APPROVAL-001" as const, reason: "存在未同意的专业会签意见" };
  return { ok: true as const };
}

export function opinionVisible(input: {
  kind: "COUNTERSIGN" | "GROUP";
  viewerId: string;
  authorId: string;
  viewerSubmitted: boolean;
  allSubmitted: boolean;
}) {
  if (input.viewerId === input.authorId) return true;
  if (input.kind === "COUNTERSIGN") return input.allSubmitted;
  return input.viewerSubmitted;
}
