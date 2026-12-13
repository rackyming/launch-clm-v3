export type DiffKind = "MODIFY" | "DELETE" | "ADD" | "SAME";

export interface ClausePair {
  no: string;
  ours: string;
  theirs: string;
}

export interface DiffRow {
  clauseNo: string;
  changeType: DiffKind;
  ourText: string;
  theirText: string;
  riskLevel: "HIGH" | "MID" | "LOW" | "NONE";
  aiComment: string;
}

export function diffClauses(pairs: ClausePair[]): DiffRow[] {
  return pairs
    .map((pair) => {
      const ours = pair.ours.trim();
      const theirs = pair.theirs.trim();
      let changeType: DiffKind = "SAME";
      if (ours && !theirs) changeType = "DELETE";
      else if (!ours && theirs) changeType = "ADD";
      else if (ours !== theirs) changeType = "MODIFY";
      const rated = rateDiff(changeType, ours, theirs);
      return {
        clauseNo: pair.no,
        changeType,
        ourText: ours,
        theirText: theirs,
        riskLevel: rated.level,
        aiComment: rated.comment,
      };
    })
    .filter((row) => row.changeType !== "SAME");
}

function rateDiff(kind: DiffKind, ours: string, theirs: string): { level: DiffRow["riskLevel"]; comment: string } {
  const blob = `${ours}\n${theirs}`;
  if (kind === "SAME") return { level: "NONE", comment: "无差异" };
  if (kind === "DELETE" && /违约金|赔偿/.test(ours)) {
    return { level: "HIGH", comment: "对方删除违约或赔偿条款，我方约束下降，回款或履约风险上升。" };
  }
  if (/60\s*日|六十日/.test(theirs) && /30\s*日|三十日/.test(ours)) {
    return { level: "HIGH", comment: "回款周期由 30 日延长至 60 日，且可能增加“收到合格发票”前置条件，触及 RULE-21，回款风险上升。" };
  }
  if (kind === "MODIFY" && /仲裁/.test(ours) && /人民法院|诉讼/.test(theirs)) {
    return { level: "MID", comment: "争议解决由约定仲裁改为对方所在地诉讼，管辖对我方不利。" };
  }
  if (kind === "MODIFY" && /响应|到场/.test(blob)) {
    return { level: "MID", comment: "响应与到场时限发生变化，需确认责任是否对等。" };
  }
  if (kind === "ADD" && /附件|清单/.test(theirs)) {
    return { level: "LOW", comment: "对方新增附件引用，需核对附件是否随附。" };
  }
  if (kind === "DELETE") return { level: "MID", comment: "对方删除条款，需确认是否改变权利义务。" };
  return { level: "MID", comment: "条款文字发生变化，建议法务逐句确认。" };
}

export function unresolvedExposure(rows: { status: string; riskLevel: string }[]) {
  return rows.filter((r) => r.status === "EXPOSURE" || (r.status === "PENDING" && (r.riskLevel === "HIGH" || r.riskLevel === "MID")));
}
