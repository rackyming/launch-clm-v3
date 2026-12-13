import { NODES, roleName } from "@/domain/catalog";
import { FLOW_STATE_LABEL, flowHorizon, flowNodeState, opinionCaption, type FlowState } from "@/domain/flow-view";
import type { UiMode } from "@/domain/ui-mode";
import { Avatar } from "./avatar";

type FlowTask = {
  nodeCode: string;
  nodeName: string;
  status: string;
  assigneeId: string;
  roleCode: string;
  kind: string;
};

type FlowOpinion = {
  userId: string;
  kind: string;
  hidden: boolean;
  conclusion: string;
  reason: string | null;
  userName: string;
  userTitle: string;
};

type Person = { id: string; name: string; roleCode: string; title: string };

const STATE_CLASS: Record<FlowState, string> = {
  done: "border-emerald-200 bg-emerald-50/70",
  current: "border-progress bg-progress-tint ring-2 ring-progress-line",
  upcoming: "border-dashed border-slate-200 bg-slate-50",
};

function safeOpinions(opinions: FlowOpinion[]) {
  return opinions.map((opinion) => (opinion.hidden ? { ...opinion, conclusion: "", reason: null } : opinion));
}

function matchOpinion(task: FlowTask, opinions: FlowOpinion[]) {
  return opinions.find((item) => {
    if (item.userId !== task.assigneeId) return false;
    if (task.kind === "VOTE") return item.kind === "VOTE" || item.kind === "GROUP";
    if (task.kind === "COUNTERSIGN") return item.kind === "COUNTERSIGN";
    return item.kind === task.kind;
  });
}

function personNote(task: FlowTask, opinion: FlowOpinion | undefined) {
  if (task.kind === "COUNTERSIGN" || task.kind === "VOTE") return opinionCaption(opinion, task.status !== "DONE");
  if (task.status === "DONE") return "已完成";
  if (task.status === "PENDING") return "待处理";
  return task.status;
}

export function ApprovalPanel({
  mode,
  currentNode,
  tasks,
  opinions,
  people,
}: {
  mode: UiMode;
  currentNode: string | null;
  tasks: FlowTask[];
  opinions: FlowOpinion[];
  people: Person[];
}) {
  const hiddenSafe = safeOpinions(opinions);
  const byId = new Map(people.map((person) => [person.id, person]));
  const currentIndex = NODES.findIndex((node) => node.code === currentNode);
  const taskIndexes = tasks.map((task) => NODES.findIndex((node) => node.code === task.nodeCode)).filter((index) => index >= 0);
  const horizon = flowHorizon(currentIndex, taskIndexes, NODES.length);
  const steps = NODES.slice(0, horizon + 1).map((node, index) => {
    const nodeTasks = tasks.filter((task) => task.nodeCode === node.code);
    const pending = nodeTasks.some((task) => task.status !== "DONE");
    const allDone = nodeTasks.length > 0 && nodeTasks.every((task) => task.status === "DONE");
    const state = flowNodeState({ index, currentIndex, hasTasks: nodeTasks.length > 0, pending, allDone });
    return { node, index, nodeTasks, state };
  });

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-navy">审批流程</h2>
        <div className="flex flex-wrap gap-3 text-xs text-slate-500">
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />已审</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-progress" />当前待审</span>
          <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-300" />未到达</span>
        </div>
      </div>
      <p className="mb-3 text-xs leading-5 text-slate-500">
        窄屏改为上下排列。专业会签在全部提交前互相看不到意见。同意是否生效，仍由 K6 的 15 秒阅读门禁决定：背景没展开、或时长不够，都不会写入结论。
      </p>
      {mode === "visual" ? (
        <ol className="approval-flow">
          {steps.map((step) => (
            <li key={step.node.code}>
              <div className={`h-full rounded-xl border p-3 ${STATE_CLASS[step.state]}`}>
                <div className="text-[11px] font-semibold text-slate-500">{FLOW_STATE_LABEL[step.state]}</div>
                <div className="mt-1 text-sm font-semibold text-navy">{step.node.name}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{step.node.code}</div>
                <div className="mt-3 space-y-2">
                  {step.nodeTasks.length ? step.nodeTasks.map((task) => {
                    const person = byId.get(task.assigneeId);
                    const name = person?.name || "未命名";
                    const note = personNote(task, matchOpinion(task, hiddenSafe));
                    return (
                      <div key={`${task.nodeCode}-${task.assigneeId}-${task.kind}`} className="flex items-start gap-2">
                        <Avatar name={name} size={28} />
                        <div className="min-w-0 text-xs">
                          <div className="truncate font-semibold text-ink">{name}</div>
                          <div className="text-slate-500">{person?.title || roleName(task.roleCode)}</div>
                          <div className="text-slate-400">{note}</div>
                        </div>
                      </div>
                    );
                  }) : <div className="text-xs text-slate-400">尚未分派</div>}
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-2 py-1.5 font-medium">节点</th>
                <th className="px-2 py-1.5 font-medium">状态</th>
                <th className="px-2 py-1.5 font-medium">审批人</th>
                <th className="px-2 py-1.5 font-medium">角色</th>
                <th className="px-2 py-1.5 font-medium">说明</th>
              </tr>
            </thead>
            <tbody>
              {steps.flatMap((step) => {
                if (!step.nodeTasks.length) {
                  return [(
                    <tr key={step.node.code} className="border-t border-slate-100">
                      <td className="px-2 py-1.5">{step.node.code} {step.node.name}</td>
                      <td className="px-2 py-1.5">{FLOW_STATE_LABEL[step.state]}</td>
                      <td className="px-2 py-1.5 text-slate-400">—</td>
                      <td className="px-2 py-1.5 text-slate-400">—</td>
                      <td className="px-2 py-1.5 text-slate-400">尚未分派</td>
                    </tr>
                  )];
                }
                return step.nodeTasks.map((task) => {
                  const person = byId.get(task.assigneeId);
                  const matched = matchOpinion(task, hiddenSafe);
                  return (
                    <tr key={`${step.node.code}-${task.assigneeId}-${task.kind}`} className="border-t border-slate-100">
                      <td className="px-2 py-1.5">{step.node.code} {step.node.name}</td>
                      <td className="px-2 py-1.5">{FLOW_STATE_LABEL[step.state]}</td>
                      <td className="px-2 py-1.5">{person?.name || "未命名"}</td>
                      <td className="px-2 py-1.5">{person?.title || roleName(task.roleCode)}</td>
                      <td className="px-2 py-1.5 text-slate-500">{personNote(task, matched)}</td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
