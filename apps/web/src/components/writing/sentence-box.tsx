"use client";
import { useState, type ReactNode } from "react";
import { Check, Sparkles } from "lucide-react";
import { cx } from "@/components/ui";
import { activityTag, stripActivity } from "@/lib/domain/activity-name";
import type { MergePiece } from "@/lib/domain/merge";
import { SENTENCE_MAX } from "@/lib/domain/piece-sentence";
import { PieceChip } from "./piece-chip";

// 조각별 글 (Figma N91d PC 2076:2226 · 모바일 2076:2280): 오른쪽 칸에 조각마다 큰 글 칸 — 따로 쓰고 저장한 뒤 나중에 합친다.
// 머리(출처 · 날짜 · 활동명 · ✓씀) → 조각 글 한 줄(펼치기) → 글 칸 → 분량 · [✦ AI로 쓰기 / 다시 쓰기] [저장].

const md = (d: string | null) => (d ? `${+d.slice(5, 7)}.${+d.slice(8, 10)}` : "지금");

export function PieceSentenceCard({ piece, value, saved, writing, aiOn, count, onChange, onWrite, onSave, big = false, prev, onRestore, tools, saveError }: {
  /** 저절로 저장이 안 된 까닭 — 글은 이 기기에 남아 있다 */
  saveError?: string;
  /** 조각별 쓰기: 글 칸 위 도구 줄 (다른 버전 · 성취수준 · 기재요령) */
  tools?: ReactNode;
  /** AI로 다시 쓰기 전 글 — 있으면 [이전 글로] */
  prev?: string;
  onRestore?: () => void;
  piece: MergePiece;
  /** 조각별 쓰기(N91e): 조각 하나만 크게 — 조각 글을 다 보이고 글 칸을 키운다 */
  big?: boolean;
  /** 글 칸에 보이는 글 (고치는 중이면 저장 전 글) */
  value: string;
  /** 저장된 문장 */
  saved: string;
  writing: boolean;
  aiOn: boolean;
  /** "412B" 처럼 */
  count: string;
  onChange: (v: string) => void;
  onWrite: () => void;
  /** 오류 문구 또는 null */
  onSave: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const act = activityTag(piece.text);
  const body = act ? stripActivity(piece.text) : piece.text.trim();
  const dirty = value !== saved;
  const has = !!saved.trim();
  const save = async () => {
    setSaving(true); setErr("");
    const e = await onSave();
    setSaving(false);
    if (e) setErr(e);
  };
  return (
    <li className="flex flex-col gap-2.5 rounded-inner border border-line bg-[#fff] px-4 py-3.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <PieceChip source={piece.source} />
        <span className="shrink-0 text-[12px] tabular-nums text-mute">{md(piece.date)}</span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{act}</span>
        {has && !dirty && <span className="inline-flex shrink-0 items-center gap-0.5 rounded-chip bg-ok-soft px-1.5 text-[11px] font-bold text-ok"><Check size={11} aria-hidden /> 씀</span>}
        {dirty && <span className="shrink-0 whitespace-nowrap rounded-chip bg-soft px-1.5 text-[11px] font-bold text-mute">쓰는 중 · 저절로 저장</span>}
      </span>
      {big ? (
        // 조각 원문은 접어 두고 필요할 때 편다 (2026-12-10 사용자)
        <div className="flex flex-col gap-1 rounded-control bg-bg px-3 py-2.5">
          <p className={cx("text-[13px] leading-[21px] text-sub break-keep", !open && "line-clamp-2")}>{body}</p>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="self-start text-[12px] font-bold text-key-strong hover:underline">{open ? "접기 ▴" : "펼치기 ▾"}</button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          className={cx("text-left text-[12px] leading-5 text-mute break-keep", !open && "line-clamp-1")}>
          조각 · {body} <b className="font-bold text-sub">{open ? "접기" : "펼치기"}</b>
        </button>
      )}
      {tools}
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={SENTENCE_MAX} disabled={writing || saving}
        aria-label={`${act || "조각"} 생기부 문장`} placeholder="이 조각으로 쓸 생기부 문장을 여기에 써요"
        className={cx("w-full resize-y rounded-control border border-hair bg-bg px-3.5 py-3 text-[15px] leading-[26px] [field-sizing:content] focus:border-key focus:outline-none disabled:opacity-60 md:text-[14px] md:leading-6", big ? "min-h-[220px] md:min-h-[280px] md:text-[15px] md:leading-[26px]" : "min-h-[120px] md:min-h-[140px]")} />
      <span className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 text-[12px] tabular-nums text-mute">{count}</span>
        {prev && onRestore && (
          <button type="button" onClick={onRestore} disabled={writing || saving} title={prev}
            className="h-9 shrink-0 whitespace-nowrap rounded-control px-2 text-[13px] font-bold text-sub hover:bg-soft disabled:opacity-50 md:h-8">이전 글로</button>
        )}
        {aiOn && (
          <button type="button" onClick={onWrite} disabled={writing || saving}
            className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-control border border-key bg-[#fff] px-3 text-[13px] font-bold text-key-strong hover:bg-key-soft disabled:opacity-50 md:h-8">
            <Sparkles size={13} aria-hidden /> {writing ? "쓰는 중…" : has ? "다시 쓰기" : "AI로 쓰기"}
          </button>
        )}
        <button type="button" onClick={save} disabled={!dirty || saving || writing}
          className={cx("h-9 shrink-0 whitespace-nowrap rounded-control px-3 text-[13px] font-bold disabled:opacity-50 md:h-8",
            dirty ? "bg-key text-[#fff] hover:bg-key-strong" : "border border-hair bg-[#fff] text-ink")}>
          {saving ? "저장 중…" : "저장"}
        </button>
      </span>
      {(err || saveError) && <p role="alert" className="text-[12px] font-bold text-bad break-keep">{err || saveError}{!err && " · 쓴 글은 이 기기에 남아 있어요"}</p>}
    </li>
  );
}
