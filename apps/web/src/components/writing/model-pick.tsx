"use client";
import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { cx } from "@/components/ui";
import { AI_CHOICES, effectiveChoice, type AiChoice, type AiProvider } from "@/lib/domain/ai-quota";
import { getAiModelAction, setAiModelAction, type AiModelState } from "@/app/(app)/me/ai-actions";

// AI 모델 고르기 (Figma N97a·b·c·d): 학교 키 Claude Opus 5.5 · Sonnet 5.5 · ChatGPT Sol 6.2.
// 내 정보 카드(AiModelCard)와 글 짓기 도구 줄(ModelPick)이 같은 값을 저장한다 (계정마다).

const LOGO: Record<AiProvider, string> = { claude: "/brand/claude.png", openai: "/brand/chatgpt.png" };
const choiceOf = (id: AiChoice) => AI_CHOICES.find((c) => c.id === id)!;
const NAME: Record<AiProvider, string> = { claude: "Claude", openai: "ChatGPT" };
/** 이번 달 다 쓴 회사 안내 (Figma N97f): "Claude는 이번 달 사용량을 다 썼어요 · ChatGPT로 써요" */
const outLine = (out: AiProvider[]) => out.length === 1 ? `${NAME[out[0]]}는 이번 달 사용량을 다 썼어요 · ${NAME[out[0] === "claude" ? "openai" : "claude"]}로 써요` : "두 AI 모두 이번 달 사용량을 다 썼어요";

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

/** 글 짓기 도구 줄: [로고 모델 이름 ▾] → 회사별로 묶은 메뉴 (Figma N97b · c, 2026-12-31 기본 목록 대신) */
export function ModelPick() {
  const { state, pick, pending, error } = useAiModel();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // 밖을 누르거나 Esc 면 닫는다
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    box.current?.querySelector<HTMLButtonElement>("[aria-checked=true]")?.focus();
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  if (!state) return null;
  // 고른 회사가 이번 달 막혔으면 실제로 쓰는 다른 회사 모델을 보여 준다
  const cur = effectiveChoice(state.model, state.out);
  const c = choiceOf(cur);
  return (
    <div ref={box} className="relative shrink-0 self-start">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`AI 모델: ${c.name}`} title={error || "AI 모델"} disabled={pending} onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-control border border-hair bg-bg py-1.5 pl-2.5 pr-2 text-[13px] font-bold hover:bg-soft">
        <Image src={LOGO[c.provider]} alt="" width={18} height={18} className="rounded-[4px]" />
        <span className="whitespace-nowrap">{c.name}</span>
        <svg aria-hidden viewBox="0 0 24 24" width={16} height={16} className={cx("text-sub transition-transform", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div role="menu" aria-label="AI 모델" className="absolute left-0 top-full z-30 mt-1 w-[320px] max-w-[calc(100vw-32px)] rounded-card border border-line bg-[#fff] p-1.5 shadow-[0_8px_24px_rgba(28,32,51,0.10)]">
          {state.out.length > 0 && <p className="rounded-control bg-wait-soft px-2.5 py-2 text-[12px] font-medium text-[#9a6400]">{outLine(state.out)}</p>}
          {(["claude", "openai"] as const).map((prov, gi) => (
            <div key={prov} className={gi ? "mt-1 border-t border-soft pt-1" : ""}>
              <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-mute">{prov === "claude" ? "Claude" : "ChatGPT"}</div>
              {AI_CHOICES.filter((o) => o.provider === prov).map((o) => {
                const on = o.id === cur;
                const off = state.out.includes(o.provider);
                return (
                  <button key={o.id} type="button" role="menuitemradio" aria-checked={on} disabled={off} onClick={() => { pick(o.id); setOpen(false); }}
                    className={cx("flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-key disabled:cursor-not-allowed disabled:opacity-45", on ? "bg-key-soft" : "enabled:hover:bg-bg")}>
                    <Image src={LOGO[o.provider]} alt="" width={24} height={24} className="shrink-0 rounded-[6px]" />
                    <span className="min-w-0 flex-1">
                      <span className={cx("block text-[14px] font-bold", on ? "text-key-strong" : "text-ink")}>{o.short}</span>
                      <span className="block text-[12px] text-mute">{off ? `이번 달 사용 불가 · ${state.reopen}에 다시 열려요` : o.note}</span>
                    </span>
                    {on && <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} className="shrink-0 text-key" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                  </button>
                );
              })}
            </div>
          ))}
          <p className="mt-1 border-t border-soft px-2.5 pb-1 pt-2 text-[12px] text-mute">오늘 AI {state.used} / {state.limit}회 · 내 정보에서도 바꿀 수 있어요</p>
        </div>
      )}
    </div>
  );
}

/** 내 정보 › AI 모델 카드: 세 모델 고르기 + 오늘 n / 300회 */
export function AiModelCard({ initial }: { initial: AiModelState }) {
  const { state, pick, pending, error } = useAiModel(initial);
  const s = state ?? initial;
  const full = s.used >= s.limit;
  const cur = effectiveChoice(s.model, s.out);
  return (
    <section id="ai" className="surface scroll-mt-6 rounded-card p-5 md:p-6">
      <h2 className="mb-3 text-[17px] font-bold md:text-lg">AI 모델</h2>
      {s.out.length > 0 && <p className="mb-3 rounded-inner bg-wait-soft px-3 py-2.5 text-[13px] font-medium text-[#9a6400]">{s.out.length === 1 ? `${NAME[s.out[0]]} 학교 키가 이번 달 사용량을 다 썼어요. ${s.reopen}까지 ${choiceOf(cur).name}로 써요` : `두 AI 모두 이번 달 사용량을 다 썼어요. 관리자에게 알려 주세요`}</p>}
      <div role="radiogroup" aria-label="AI 모델" className="flex flex-col gap-1.5">
        {AI_CHOICES.map((c) => {
          const on = c.id === cur;
          const off = s.out.includes(c.provider);
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} disabled={pending || off} onClick={() => pick(c.id)}
              className={cx("flex items-center gap-3 rounded-inner py-2.5 pl-3 pr-3.5 text-left disabled:cursor-not-allowed", off && "opacity-45", on ? "bg-key-soft" : "bg-bg enabled:hover:bg-soft")}>
              <Image src={LOGO[c.provider]} alt="" width={28} height={28} className="shrink-0 rounded-[6px]" />
              <span className="min-w-0 flex-1">
                <span className={cx("block text-[15px] font-bold", on ? "text-key-strong" : "text-ink")}>{c.name}</span>
                <span className="block text-[12px] text-mute">{off ? `이번 달 사용 불가 · ${s.reopen}에 다시 열려요` : c.note}</span>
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
