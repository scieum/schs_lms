"use client";
import Image from "next/image";
import { useEffect, useState, useTransition } from "react";
import { cx } from "@/components/ui";
import { AI_CHOICES, type AiChoice, type AiProvider } from "@/lib/domain/ai-quota";
import { getAiModelAction, setAiModelAction, type AiModelState } from "@/app/(app)/me/ai-actions";

// AI 모델 고르기 (Figma N97a·b·c·d): 학교 키 Claude Opus 5.5 · Sonnet 5.5 · ChatGPT Sol 6.2.
// 내 정보 카드(AiModelCard)와 글 짓기 도구 줄(ModelPick)이 같은 값을 저장한다 (계정마다).

const LOGO: Record<AiProvider, string> = { claude: "/brand/claude.png", openai: "/brand/chatgpt.png" };
const choiceOf = (id: AiChoice) => AI_CHOICES.find((c) => c.id === id)!;

function useAiModel(initial?: AiModelState) {
  const [state, setState] = useState<AiModelState | null>(initial ?? null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => {
    if (initial) return;
    let alive = true;
    getAiModelAction().then((s) => alive && setState(s)).catch(() => {});
    return () => { alive = false; };
  }, [initial]);
  const pick = (model: AiChoice) => {
    if (!state || model === state.model) return;
    const before = state.model;
    setState({ ...state, model });
    setError("");
    start(async () => {
      const r = await setAiModelAction(model);
      if (!r.ok) { setState((s) => (s ? { ...s, model: before } : s)); setError(r.error); }
    });
  };
  return { state, pick, pending, error };
}

/** 글 짓기 도구 줄: [로고 모델 이름 ▾] — 누르면 기기 기본 목록이 열린다 */
export function ModelPick() {
  const { state, pick, pending, error } = useAiModel();
  if (!state) return null;
  const c = choiceOf(state.model);
  return (
    <label className="relative flex shrink-0 items-center gap-2 self-start rounded-control border border-hair bg-bg py-1.5 pl-2.5 pr-8 text-[13px] font-bold" title={error || "AI 모델"}>
      <Image src={LOGO[c.provider]} alt="" width={18} height={18} className="rounded-[4px]" />
      <span className="whitespace-nowrap">{c.name}</span>
      <select aria-label="AI 모델" value={state.model} disabled={pending} onChange={(e) => pick(e.target.value as AiChoice)} className="absolute inset-0 cursor-pointer opacity-0">
        {AI_CHOICES.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.note}</option>)}
      </select>
      <svg aria-hidden viewBox="0 0 24 24" width={16} height={16} className="pointer-events-none absolute right-2 text-sub" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
    </label>
  );
}

/** 내 정보 › AI 모델 카드: 세 모델 고르기 + 오늘 n / 100회 */
export function AiModelCard({ initial }: { initial: AiModelState }) {
  const { state, pick, pending, error } = useAiModel(initial);
  const s = state ?? initial;
  const full = s.used >= s.limit;
  return (
    <section id="ai" className="surface scroll-mt-6 rounded-card p-5 md:p-6">
      <h2 className="mb-3 text-[17px] font-bold md:text-lg">AI 모델</h2>
      <div role="radiogroup" aria-label="AI 모델" className="flex flex-col gap-1.5">
        {AI_CHOICES.map((c) => {
          const on = c.id === s.model;
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} disabled={pending} onClick={() => pick(c.id)}
              className={cx("flex items-center gap-3 rounded-inner py-2.5 pl-3 pr-3.5 text-left", on ? "bg-key-soft" : "bg-bg hover:bg-soft")}>
              <Image src={LOGO[c.provider]} alt="" width={28} height={28} className="shrink-0 rounded-[6px]" />
              <span className="min-w-0 flex-1">
                <span className={cx("block text-[15px] font-bold", on ? "text-key-strong" : "text-ink")}>{c.name}</span>
                <span className="block text-[12px] text-mute">{c.note}</span>
              </span>
              <span aria-hidden className={cx("size-[18px] shrink-0 rounded-full bg-[#fff]", on ? "border-[5px] border-key" : "border-[1.5px] border-faint")} />
            </button>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-3 flex items-center gap-2 text-[13px]">
        <span className="font-medium text-sub">오늘 AI</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><span className={cx("block h-full rounded-full", full ? "bg-bad" : "bg-key")} style={{ width: `${Math.min(100, (s.used / s.limit) * 100)}%` }} /></span>
        <b className={full ? "text-bad" : ""}>{s.used} / {s.limit}회</b>
      </div>
      <p className="mt-2 text-[12px] text-mute">1인당 하루 {s.limit}회 · 자정에 다시 채워져요 · 학생 이름·학번은 가린 뒤 보내요</p>
    </section>
  );
}
