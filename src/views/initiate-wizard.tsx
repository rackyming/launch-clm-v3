"use client";

import { useMemo, useState } from "react";
import { INITIATE_FIELDS, TEMPLATES, confidenceTone, missingInitiateFields } from "@/domain/initiate-fields";

type Field = { key: string; label: string; value: string; confidence: number; seq: number };

export function InitiateWizard({ contractId, counterparties, initialFields }: { contractId?: string; counterparties: { id: string; name: string }[]; initialFields: Field[] }) {
  const [mode, setMode] = useState<"upload" | "template" | "oa">("upload");
  const [id, setId] = useState(contractId || "");
  const [fields, setFields] = useState<Field[]>(initialFields);
  const [msg, setMsg] = useState("");
  const [templateId, setTemplateId] = useState<string>(TEMPLATES[0].id);
  const [oaNo, setOaNo] = useState("");
  const [party, setParty] = useState(counterparties[0]?.id || "");
  const [name, setName] = useState("新合同");
  const missing = useMemo(() => missingInitiateFields(fields), [fields]);
  const counts = {
    high: fields.filter((field) => confidenceTone(field.confidence) === "high").length,
    mid: fields.filter((field) => confidenceTone(field.confidence) === "mid").length,
    low: fields.filter((field) => confidenceTone(field.confidence) === "low").length,
  };

  async function create(kind: "upload" | "template" | "oa") {
    setMsg("");
    if (kind === "oa") {
      const res = await fetch("/api/v3/contracts/import-oa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ oaNo }) });
      const json = await res.json();
      if (!json.ok) return setMsg(json.error?.message || "导入失败");
      if (json.data.requireCounterparty) {
        if (!party) return setMsg("降级后必须选择相对方，再重新抽取");
        const created = await fetch("/api/v3/contracts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: name || json.data.prefill?.name || `OA ${oaNo}`,
            categoryL1: "销售",
            categoryL2: "产品与服务销售合同",
            counterpartyId: party,
            pricingMode: "FIXED",
            mode: "oa",
            oaNo,
            bodyText: `商机号 ${oaNo}\n`,
          }),
        });
        const body = await created.json();
        if (!body.ok) return setMsg(body.error?.message || "创建失败");
        setId(body.data.contractId);
        setMsg(json.data.reason || "已按所选相对方建立草稿，请重新抽取");
        return;
      }
      setId(json.data.contractId);
      setMsg(json.data.reason || "已建立草稿");
      return;
    }
    const template = TEMPLATES.find((item) => item.id === templateId) || TEMPLATES[0];
    const res = await fetch("/api/v3/contracts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        categoryL1: kind === "template" ? template.categoryL1 : "销售",
        categoryL2: kind === "template" ? template.categoryL2 : "产品与服务销售合同",
        counterpartyId: party,
        pricingMode: "FIXED",
        mode: kind,
        templateId: kind === "template" ? template.id : undefined,
        bodyText: `${name}\n相对方待确认\n`,
      }),
    });
    const json = await res.json();
    if (!json.ok) return setMsg(json.error?.message || "创建失败");
    setId(json.data.contractId);
    setMsg(`草稿 ${json.data.contractNo}`);
  }

  async function extract() {
    if (!id) return setMsg("请先创建草稿");
    const res = await fetch(`/api/v3/contracts/${id}/extract`, { method: "POST" });
    const json = await res.json();
    if (!json.ok) return setMsg(json.error?.message || "抽取失败");
    setFields(json.data.fields);
    setMsg(json.data.degraded ? `降级：${json.data.reason}` : "已抽取 18 个字段");
  }

  async function save(submit: boolean) {
    if (!id) return setMsg("请先创建草稿");
    const res = await fetch(`/api/v3/contracts/${id}/fields`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fields: fields.map((field) => ({ key: field.key, value: field.value, confirmed: true })) }),
    });
    const json = await res.json();
    if (!json.ok) return setMsg(`${json.error?.code || ""} ${json.error?.message || "保存失败"}`);
    if (!submit) return setMsg("草稿已保存");
    if (missing.length) return setMsg(`ERR-FIELD-001 ${missing.join("、")}`);
    const sent = await fetch(`/api/v3/contracts/${id}/submit`, { method: "POST" });
    const body = await sent.json();
    if (!body.ok) return setMsg(`${body.error?.code || ""} ${body.error?.message || "提交失败"}`);
    location.href = `/m/03?id=${id}`;
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs font-semibold text-action">M-02 合同智能发起</div>
        <h1 className="text-xl font-semibold">三模式发起</h1>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {([["upload", "上传文本"], ["template", "模板发起"], ["oa", "OA / 商机导入"]] as const).map(([key, label]) => (
          <button key={key} className={`card border-l-[3px] p-4 text-left ${mode === key ? "border-brand" : "border-transparent"}`} onClick={() => setMode(key)} type="button">
            <div className="font-semibold">{label}</div>
            <div className="text-xs text-muted">{key === "oa" ? "适配器不可用时降级为手工" : "生成 18 个字段并标注置信度"}</div>
          </button>
        ))}
      </div>
      <div className="card grid gap-2 p-4 md:grid-cols-2">
        <input className="field" value={name} onChange={(event) => setName(event.target.value)} placeholder="合同名称" />
        <select className="field" value={party} onChange={(event) => setParty(event.target.value)}>{counterparties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        {mode === "template" ? <select className="field" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>{TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.name}{item.locked ? " · 锁字" : ""}</option>)}</select> : null}
        {mode === "oa" ? <input className="field" value={oaNo} onChange={(event) => setOaNo(event.target.value)} placeholder="商机号" /> : null}
        <div className="flex gap-2">
          <button className="btn btn-primary" type="button" onClick={() => create(mode)}>建立草稿</button>
          <button className="btn btn-ghost" type="button" onClick={extract}>AI 抽取</button>
        </div>
      </div>
      <p className="text-xs text-muted">高置信 {counts.high} · 待确认 {counts.mid} · 需补充 {counts.low}。缺项：{missing.length ? missing.join("、") : "无"}</p>
      <div className="grid gap-2 md:grid-cols-2">
        {(fields.length ? fields : INITIATE_FIELDS.map((field) => ({ ...field, value: "", confidence: 0 }))).map((field) => {
          const tone = confidenceTone(field.confidence || 0);
          return (
            <label key={field.key} className={`card p-3 ${tone === "low" ? "border border-[#FCA5A5] bg-[#FEF2F2]" : tone === "mid" ? "border border-[#FDE68A]" : ""}`}>
              <div className="flex justify-between text-xs text-muted"><span>{field.label}</span><span>{tone === "low" ? "! 未识别 · 请补充" : `置信 ${(field.confidence * 100).toFixed(0)}%`}</span></div>
              <input className="field mt-1" value={field.value} onChange={(event) => setFields((list) => {
                const next = list.length ? list : INITIATE_FIELDS.map((item) => ({ key: item.key, label: item.label, seq: item.seq, value: "", confidence: 0 }));
                return next.map((item) => item.key === field.key ? { ...item, value: event.target.value, confidence: 1 } : item);
              })} />
            </label>
          );
        })}
      </div>
      <div className="flex gap-2">
        <button className="btn btn-ghost" type="button" onClick={() => save(false)}>保存草稿</button>
        <button className="btn btn-primary" type="button" disabled={missing.length > 0} onClick={() => save(true)}>提交审查</button>
      </div>
      {missing.length ? <p className="text-sm text-[#B91C1C]">! {missing[0]}未填，提交前将拦截（ERR-FIELD-001）</p> : null}
      {msg ? <p className="text-sm text-muted">{msg}</p> : null}
    </div>
  );
}
