"use client";
import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { cx } from "@/components/ui";
import type { PieceSentence } from "@/lib/domain/piece-sentence";

// 조각마다 생기부 문장 (Figma N91a 2064:405 · b 2064:497): 조각 행 아래 칸.
// 없음 → [✦ 이 조각 문장 쓰기] · 있음 → 문장 + [고치기] [다시 쓰기] · 고치는 중 → 글 칸 + [저장] [취소]. 문장은 조각마다 남는다(저장 버튼과 상관없이).

export function SentenceBox({ sentence, writing, aiOn, onWrite, onSave }: {
  sentence?: PieceSentence;
  writing: boolean;
  aiOn: boolean;
  onWrite: () => void;
  /** 오류 문구 또는 null */
  onSave: (content: string) => Promise<string | null>;
}) {
  const [edit, setEdit] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const has = !!sentence?.content.trim();
  const save = async () => {
    if (edit === null) return;
    setSaving(true); setErr("");
    const e = await onSave(edit);
    setSaving(false);
    if (e) setErr(e); else setEdit(null);
  };
  return (
    <div className={cx("ml-[30px] flex flex-col gap-1.5 rounded-inner px-3 py-2.5", has ? "bg-key-soft" : "bg-bg")}>
      <span className="flex items-center gap-1.5">
        <span className={cx("text-[11px] font-bold", has ? "text-key-strong" : "text-mute")}>생기부 문장</span>
        {has && edit === null && <span className="inline-flex items-center gap-0.5 rounded-chip bg-ok-soft px-1.5 text-[11px] font-bold text-ok"><Check size={11} aria-hidden /> 씀</span>}
      </span>
      {edit !== null ? (
        <>
          <textarea value={edit} onChange={(e) => setEdit(e.target.value)} autoFocus maxLength={1500} aria-label="생기부 문장 고치기" disabled={saving}
            className="min-h-20 w-full resize-y rounded-control border border-key bg-[#fff] px-2.5 py-2 text-[14px] leading-6 [field-sizing:content] focus:outline-none md:text-[13px]" />
          <span className="flex justify-end gap-1.5">
            <button type="button" onClick={() => { setEdit(null); setErr(""); }} disabled={saving} className="h-9 whitespace-nowrap rounded-control border border-hair bg-[#fff] px-3 text-[14px] font-bold md:h-7 md:text-[12px]">취소</button>
            <button type="button" onClick={save} disabled={saving} className="h-9 whitespace-nowrap rounded-control bg-key px-3 text-[14px] font-bold text-[#fff] disabled:opacity-50 md:h-7 md:text-[12px]">{saving ? "저장 중…" : "저장"}</button>
          </span>
        </>
      ) : has ? (
        <>
          <p className="text-[14px] leading-6 break-keep md:text-[13px] md:leading-5">{sentence!.content}</p>
          <span className="flex gap-3">
            <button type="button" onClick={() => setEdit(sentence!.content)} disabled={writing} className="text-[13px] font-bold text-key-strong md:text-[12px]">고치기</button>
            {aiOn && <button type="button" onClick={onWrite} disabled={writing} className="text-[13px] font-bold text-sub disabled:opacity-50 md:text-[12px]">{writing ? "쓰는 중…" : "다시 쓰기"}</button>}
          </span>
        </>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-mute md:text-[12px]">아직 문장이 없어요</span>
          {aiOn && (
            <button type="button" onClick={onWrite} disabled={writing}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-control border border-hair bg-[#fff] px-2.5 text-[14px] font-bold disabled:opacity-50 md:h-7 md:text-[12px]">
              <Sparkles size={12} aria-hidden /> {writing ? "쓰는 중…" : "이 조각 문장 쓰기"}
            </button>
          )}
          <button type="button" onClick={() => setEdit("")} className="text-[13px] font-bold text-sub md:text-[12px]">직접 쓰기</button>
        </span>
      )}
      {err && <p role="alert" className="text-[12px] font-bold text-bad">{err}</p>}
    </div>
  );
}
