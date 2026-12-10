"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronRight, ChevronUp, Copy, Download, Pencil, Printer, Send } from "lucide-react";
import { cx } from "@/components/ui";
import { ExcelExport } from "@/components/writing/excel-export";
import { ImportButton } from "./import-dialog";
import { useToast } from "@/components/writing/toast";
import type { ScopeArg } from "@/app/(app)/teacher/class-actions";
import {
  bytesLabel, bytesTone, copyAllLogsTsv, copyAllTsv, logDate, logStats, logText, STATUS_LABEL,
  type LogRow, type TextRow, type TextsTab, type TextsWho,
} from "@/lib/domain/texts-view";
import { textsCopyLog } from "./actions";
import { reviseSetuk, saveSetuk } from "@/app/(app)/teacher/setuk/actions";
import { reviseRecordAction, saveRecord } from "@/app/(app)/teacher/write/actions";
import { neisBytes } from "@/lib/domain/length";

// 글 모아 보기 (Figma N49 (d) PC 576:14499 · 모바일 577:9472): 머리 동작 · 범위 고르기 · 행(PC 글 전체 / 모바일 3줄 + 펼치기).
// 바로 고치기 (N86 a 2043:23780 · b 2043:36223): 연필 → 그 자리 글 칸 → 저장 = 글 짓기와 같은 저장(saveSetuk · saveRecord, 새 버전 · 확정이면 다시 확정)

async function writeClipboard(text: string) {
  await navigator.clipboard.writeText(text);
}

// ---------- 인쇄 (N88 a 2048:23829 · b 2048:35940 · c 2048:35996): 고른 학생(없으면 보이는 모두) · 행 하나 → 학생 한 장씩 A4 ----------
// 머리 버튼과 행 체크는 서로 다른 곳에 그려져 작은 공용 저장소로 잇는다. 인쇄 모양은 globals.css .print-root · .print-paper
const picks = new Set<string>();
let printing: string[] | null = null;
let ver = 0;
const subs = new Set<() => void>();
const emit = () => { ver++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useStore = () => useSyncExternalStore(subscribe, () => ver, () => 0);
const printStudents = (ids: string[]) => { if (ids.length) { printing = ids; emit(); } };

export type PrintItem = { id: string; no: string; name: string; stat: string; text?: string; lines?: LogRow["lines"] };

/** 인쇄할 때만 학생마다 A4 한 장을 그리고 window.print() */
export function PrintSheets({ head, items }: { head: string; items: PrintItem[] }) {
  useStore();
  const ids = printing;
  useEffect(() => {
    if (!ids) return;
    window.print();
    printing = null;
    emit();
  }, [ids]);
  if (!ids) return null;
  const want = new Set(ids);
  const today = new Date().toLocaleDateString("sv-SE");
  // body 바로 아래 (앱 틀의 overflow · 위치에 끌려가지 않게)
  return createPortal(
    <div className="print-root hidden print:block">
      <div>
        {items.filter((x) => want.has(x.id)).map((x) => (
          <div key={x.id} className="print-paper flex min-h-[297mm] w-[210mm] flex-col gap-3.5 bg-[#fff] p-[18mm] text-ink">
            <p className="text-[11px] font-medium text-mute">{head}</p>
            <div className="flex items-baseline gap-2.5 border-b-[1.5px] border-ink pb-3">
              <h2 className="flex-1 text-[20px] font-bold">{x.no}번 {x.name}</h2>
              <span className="text-[12px] font-medium text-sub">{x.stat}</span>
            </div>
            {x.lines ? x.lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[40px_minmax(0,1fr)] gap-3">
                <span className="text-[12px] font-medium text-mute">{logDate(l.date)}</span>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-[1.7]">{l.content}</p>
              </div>
            )) : <p className="whitespace-pre-wrap break-words text-[13px] leading-[1.7]">{x.text || "아직 쓴 글이 없어요"}</p>}
            <p className="mt-auto text-[9px] text-faint">속초고 쌤기부 · {today} 인쇄</p>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}

/** 행 고르기 (선택 인쇄) */
function PickBox({ id, name }: { id: string; name: string }) {
  useStore();
  return (
    <input type="checkbox" checked={picks.has(id)} aria-label={`${name} 인쇄할 학생으로 고르기`}
      onChange={(e) => { if (e.target.checked) picks.add(id); else picks.delete(id); emit(); }}
      className="size-[18px] shrink-0 accent-key md:mt-1" />
  );
}

/** 행 하나 인쇄 (학생 한 장) */
function PrintOne({ id, disabled }: { id: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={() => printStudents([id])} disabled={disabled}
      className={cx("inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-control border px-2 text-[12px] font-bold md:h-8",
        disabled ? "border-line bg-[#fff] text-faint" : "border-hair bg-[#fff] text-ink hover:bg-soft")}>인쇄</button>
  );
}

type Excel = { kind: "modal"; scope: ScopeArg; who: TextsWho } | { kind: "link"; href: string } | null;

/** 머리 [⧉ 모두 복사] [↓ 엑셀로 받기] — PC 흰 1px 32 · 모바일 머리 아래 반반 44 */
export function TextsActions({ tab, rows, logs, excel, disabled, mobile }: {
  tab: TextsTab; rows?: TextRow[]; logs?: LogRow[]; excel: Excel; disabled: boolean; mobile?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  useStore();
  const n = logs ? logs.length : rows?.length ?? 0;
  const ids = (logs ?? rows ?? []).map((r) => r.id);
  const picked = ids.filter((id) => picks.has(id));
  const copyAll = async () => {
    if (disabled || !n) return;
    try {
      await writeClipboard(logs ? copyAllLogsTsv(logs) : copyAllTsv(rows ?? []));
      toast.show(`${n}명 복사했어요 · 시트 첫 칸에 붙여 넣으세요`);
      void textsCopyLog({ tab, n }).catch(() => undefined);
    } catch {
      toast.show("복사하지 못했어요 · 다시 눌러 주세요", true);
    }
  };
  // 나이스 입력 버튼(북마클릿)이 읽는 schs-neis/1 자료 — 확정 글만. 받아 오는 동안에도 누른 순간의 권한이 살도록 Promise 로 넘긴다
  const neisHref = excel?.kind === "modal" ? (excel.scope.kind === "setuk"
    ? `/teacher/setuk/export?course=${encodeURIComponent(excel.scope.courseId)}${excel.scope.section ? `&section=${encodeURIComponent(excel.scope.section)}` : ""}`
    : `/teacher/write/export?area=${encodeURIComponent(excel.scope.area)}${excel.scope.clubId ? `&club=${encodeURIComponent(excel.scope.clubId)}` : ""}`) : null;
  const copyNeis = async () => {
    if (!neisHref || disabled) return;
    const text = fetch(neisHref, { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); return r.text(); });
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
      else await navigator.clipboard.writeText(await text);
      const n = (JSON.parse(await text) as { students: unknown[] }).students.length;
      toast.show(`확정 ${n}명 복사했어요 · 나이스 화면에서 '나이스 입력'을 눌러 붙여 넣으세요`);
    } catch (e) {
      toast.show(e instanceof Error && e.message && !/clipboard|Document/i.test(e.message) ? e.message : "복사하지 못했어요 · 다시 눌러 주세요", true);
    }
  };
  const btn = cx("inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-hair bg-[#fff] font-medium",
    mobile ? "h-11 flex-1 text-[15px]" : "h-8 px-3 text-[13px]", disabled ? "pointer-events-none text-faint" : "text-ink hover:bg-soft");
  return (
    <div className={mobile ? "grid grid-cols-2 gap-2 md:hidden" : "hidden gap-2 md:flex"}>
      {neisHref && <button type="button" onClick={copyNeis} disabled={disabled} aria-disabled={disabled} title="확정한 글만 · 나이스 화면의 '나이스 입력' 창에 붙여 넣어요"
        className={cx("inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-bold", mobile ? "col-span-2 h-11 text-[15px]" : "h-8 px-3 text-[13px]", disabled ? "pointer-events-none bg-soft text-faint" : "bg-key text-[#fff] hover:bg-key-strong")}>
        <Send size={mobile ? 16 : 14} /> 나이스로 복사</button>}
      <button type="button" onClick={copyAll} disabled={disabled} aria-disabled={disabled} className={btn}><Copy size={mobile ? 16 : 14} /> 모두 복사</button>
      {excel?.kind === "link" ? (
        <a href={excel.href} download aria-disabled={disabled} className={btn}><Download size={mobile ? 16 : 14} /> 엑셀로 받기</a>
      ) : excel ? (
        <button type="button" onClick={() => setOpen(true)} disabled={disabled} className={btn}><Download size={mobile ? 16 : 14} /> 엑셀로 받기</button>
      ) : null}
      <button type="button" onClick={() => printStudents(picked.length ? picked : ids)} disabled={disabled} className={btn}>
        <Printer size={mobile ? 16 : 14} /> {picked.length ? `선택 ${picked.length}명 인쇄` : "전체 인쇄"}
      </button>
      {excel?.kind === "modal" && <ImportButton scope={excel.scope} mobile={mobile} className={cx("inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-hair bg-[#fff] font-medium text-ink hover:bg-soft", mobile ? "h-11 flex-1 text-[15px]" : "h-8 px-3 text-[13px]")} />}
      {excel?.kind === "modal" && <ExcelExport scope={excel.scope} open={open} onClose={() => setOpen(false)} defaultWho={excel.who} />}
      {toast.node}
    </div>
  );
}

/** 범위 고르기 [물리학 1분반 · 28명 ⌄] */
export function ScopeSelect({ options, value, label }: { options: { key: string; label: string; href: string }[]; value: string; label: string }) {
  const router = useRouter();
  return (
    <label className="relative flex h-11 w-full min-w-0 items-center rounded-control border border-hair bg-[#fff] md:h-10 md:w-auto">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => { const o = options.find((x) => x.key === e.target.value); if (o) router.push(o.href); }}
        className="h-full w-full min-w-0 appearance-none truncate bg-transparent pl-3.5 pr-9 text-[15px] font-bold outline-none md:w-auto md:text-[14px]">
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute right-3 text-sub" />
    </label>
  );
}

/** 행 복사 32(모바일 36) → "✓ 복사됨" 2.5초 (N47) */
function CopyOne({ text, disabled }: { text: string; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const copy = async () => {
    try {
      await writeClipboard(text);
      setState("done");
    } catch {
      setState("fail");
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2500);
  };
  return (
    <button type="button" onClick={copy} disabled={disabled} aria-label={state === "done" ? "복사됨" : "글 복사"} aria-live="polite"
      className={cx("inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-control border text-[12px] font-bold md:h-8 md:min-w-8",
        disabled ? "border-line bg-[#fff] text-faint" : state === "done" ? "border-key bg-key-soft px-2 text-key-strong" : state === "fail" ? "border-hair bg-[#fff] text-bad" : "border-hair bg-[#fff] text-ink hover:bg-soft")}>
      {state === "done" ? <><Check size={14} strokeWidth={3} /> 복사됨</> : <Copy size={15} />}
    </button>
  );
}

const CHIP: Record<TextRow["status"], string> = { confirmed: "bg-ok-soft text-ok", draft: "bg-wait-soft text-[#9A6400]", empty: "bg-soft text-mute" };
const TONE = { over: "text-bad", short: "text-due", ok: "text-ink", none: "text-faint" } as const;

function StatusChip({ s }: { s: TextRow["status"] }) {
  return <span className={cx("inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-chip px-2 text-[12px] font-bold", CHIP[s])}>{STATUS_LABEL[s]}</span>;
}

/** 세특 · 창체 · 행발 목록 (흰 r12 · 행 사이 1px) */
export function TextRows({ rows, max, scope }: { rows: (TextRow & { href: string })[]; max: number; scope: ScopeArg }) {
  return (
    <ul className="surface overflow-hidden rounded-card">
      {rows.map((r) => <TextRowItem key={r.id} r={r} max={max} scope={scope} />)}
    </ul>
  );
}

function EditButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="글 고치기" aria-pressed={on}
      className={cx("inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-control border md:h-8 md:min-w-8", on ? "border-key bg-key-soft text-key-strong" : "border-hair bg-[#fff] text-ink hover:bg-soft")}>
      <Pencil size={15} />
    </button>
  );
}

/** 그 자리 고치기: 저장은 글 짓기와 같은 서버 확인(담당 학생 · 실명 · 금칙어 · 분량)을 거친다 */
function EditBox({ r, max, scope, onDone }: { r: TextRow; max: number; scope: ScopeArg; onDone: () => void }) {
  const router = useRouter();
  const [text, setText] = useState(r.text);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = r.status === "confirmed";
  const bytes = neisBytes(text);
  // N90: 드래그한 부분만 AI로 고치기 (확정 앞부분 잠금은 서버가 판정)
  const [part, setPart] = useState<{ start: number; end: number } | null>(null);
  const [ask, setAsk] = useState("");
  const [undo, setUndo] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const pick = (e: SyntheticEvent<HTMLTextAreaElement>) => {
    const { selectionStart: s, selectionEnd: t } = e.currentTarget;
    setPart(t > s && text.slice(s, t).trim() ? { start: s, end: t } : null);
  };
  const runAi = async () => {
    if (!part && !ask.trim()) return setError("고칠 점을 적거나, 고칠 부분을 드래그해 주세요");
    setBusy(true); setError(""); setNotice("");
    const base = { studentId: r.id, text, request: ask.trim(), unit: "bytes" as const, max, ...(part ? { part } : {}) };
    let res: { ok: boolean; text?: string; error?: string; notice?: string };
    try {
      res = scope.kind === "setuk" ? await reviseSetuk({ courseId: scope.courseId, ...base }) : await reviseRecordAction({ area: scope.area, clubId: scope.clubId, ...base });
    } catch { res = { ok: false, error: "AI가 고치지 못했어요 · 다시 눌러 주세요" }; }
    setBusy(false);
    if (!res.ok || !res.text) return setError(res.error ?? "AI가 고치지 못했어요");
    setUndo(text); setText(res.text); setPart(null); setNotice(res.notice ?? "");
  };
  const save = async () => {
    if (confirmed && bytes > max) return setError(`${max.toLocaleString()}B를 넘었어요 (지금 ${bytes.toLocaleString()}B). 줄여서 저장하거나 쓰러 가기에서 확정해 주세요`);
    setBusy(true); setError("");
    const fd = new FormData();
    fd.set("studentId", r.id); fd.set("content", text); fd.set("lengthUnit", "bytes"); fd.set("lengthMax", String(max)); fd.set("intent", confirmed ? "confirmed" : "draft");
    let res: { error?: string; saved?: string };
    try {
      if (scope.kind === "setuk") { fd.set("courseId", scope.courseId); res = await saveSetuk({}, fd); }
      else { fd.set("area", scope.area); if (scope.clubId) fd.set("clubId", scope.clubId); res = await saveRecord({}, fd); }
    } catch { res = { error: "저장하지 못했어요 · 다시 눌러 주세요" }; }
    setBusy(false);
    if (!res.saved) return setError(res.error ?? "저장하지 못했어요");
    onDone();
    router.refresh();
  };
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <textarea value={text} onChange={(e) => { setText(e.target.value); setPart(null); }} onSelect={pick} onMouseUp={pick} onKeyUp={pick} onTouchEnd={pick} autoFocus aria-label={`${r.name} 글`} disabled={busy}
        className="min-h-28 w-full resize-y rounded-control border-2 border-key bg-[#fff] px-3 py-2.5 text-[15px] leading-6 [field-sizing:content] focus:outline-none md:text-[14px]" />
      <div className="flex flex-col gap-2 rounded-control bg-bg p-2.5 md:flex-row md:items-center">
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded bg-[#e6f6fb] px-1.5 py-0.5 text-[11px] font-bold text-[#0e7c9b]">AI</span>
          {part && <span className="whitespace-nowrap rounded bg-key-soft px-1.5 py-0.5 text-[12px] font-bold text-key">고른 부분 {(part.end - part.start).toLocaleString()}자</span>}
        </div>
        <div className="flex min-w-0 flex-1 gap-2">
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void runAi(); } }} disabled={busy} maxLength={300}
            placeholder={part ? "고칠 점 (비우면 자연스럽게 다듬기)" : "고칠 점 · 일부만은 드래그"} aria-label="AI에게 고칠 점"
            className="h-11 min-w-0 flex-1 rounded-control border border-hair bg-[#fff] px-3 text-[15px] md:h-8 md:text-[13px]" />
          <button type="button" onClick={runAi} disabled={busy} className="h-11 shrink-0 whitespace-nowrap rounded-control bg-key px-3.5 text-[15px] font-bold text-[#fff] disabled:opacity-50 md:h-8 md:text-[13px]">
            {busy ? "고치는 중…" : part ? "고른 부분 고치기" : "AI로 고치기"}
          </button>
        </div>
      </div>
      {(notice || undo !== null) && (
        <p className="flex items-center gap-2 text-[13px] text-mute">
          <span className="min-w-0 flex-1">{notice || "AI가 고쳤어요 · 확인하고 저장해 주세요"}</span>
          {undo !== null && <button type="button" onClick={() => { setText(undo); setUndo(null); setNotice(""); }} className="shrink-0 whitespace-nowrap font-bold text-key">되돌리기</button>}
        </p>
      )}
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <p className="flex-1 text-[13px] text-mute">
          <span className={cx("font-bold", TONE[bytesTone(bytes, max)])}>{bytesLabel(bytes)}</span><span className="hidden md:inline"> · 드래그한 부분만 AI가 고쳐요</span> · {confirmed ? "저장하면 새 확정본으로 남아요" : "저장해야 남아요"}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onDone} disabled={busy} className="h-11 flex-1 whitespace-nowrap rounded-control border border-hair bg-[#fff] px-3.5 text-[15px] font-bold md:h-8 md:flex-none md:text-[13px]">취소</button>
          <button type="button" onClick={save} disabled={busy || text.trim() === r.text.trim()} className="h-11 flex-1 whitespace-nowrap rounded-control bg-key px-3.5 text-[15px] font-bold text-[#fff] disabled:opacity-50 md:h-8 md:flex-none md:text-[13px]">{busy ? "저장 중…" : "저장"}</button>
        </div>
      </div>
      {error && <p role="alert" className="text-[13px] font-bold text-bad">{error}</p>}
    </div>
  );
}

function TextRowItem({ r, max, scope }: { r: TextRow & { href: string }; max: number; scope: ScopeArg }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const empty = r.status === "empty" || !r.text;
  const tone = TONE[bytesTone(r.bytes, max)];
  const edit = !empty && <EditButton on={editing} onClick={() => setEditing((e) => !e)} />;
  const box = editing && <EditBox r={r} max={max} scope={scope} onDone={() => setEditing(false)} />;
  const go = <Link href={r.href} className="inline-flex shrink-0 items-center whitespace-nowrap text-[13px] font-bold text-key-strong">쓰러 가기 <ChevronRight size={14} /></Link>;
  return (
    <li className="border-b border-line px-4 py-4 last:border-b-0 md:px-5">
      {/* PC: 고르기 18 | 번호 32 | 이름 72 | 글 전체 | 오른쪽 190 */}
      <div className="hidden grid-cols-[18px_32px_72px_minmax(0,1fr)_190px] gap-x-4 md:grid">
        <PickBox id={r.id} name={r.name} />
        <span className="pt-0.5 text-[13px] text-mute">{r.no}</span>
        <span className="truncate text-[15px] font-bold">{r.name}</span>
        {box || <p className={cx("whitespace-pre-wrap break-words text-[14px] leading-6", empty ? "text-mute" : "text-ink")}>{empty ? "아직 쓴 글이 없어요" : r.text}</p>}
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            <span className={cx("text-[14px] font-bold", tone)}>{bytesLabel(r.bytes)}</span>
            {edit}
            <PrintOne id={r.id} disabled={empty} />
            <CopyOne text={r.text} disabled={empty} />
          </div>
          <StatusChip s={r.status} />
          {empty && go}
        </div>
      </div>
      {/* 모바일: 번호 · 이름 · 칩 ↔ 바이트 · 복사 / 글 3줄 / 펼치기 */}
      <div className="flex flex-col gap-2 md:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <PickBox id={r.id} name={r.name} />
          <span className="shrink-0 text-[14px] text-mute">{r.no}</span>
          <span className="min-w-0 truncate text-[16px] font-bold">{r.name}</span>
          <StatusChip s={r.status} />
          <span className="flex-1" />
          <span className={cx("shrink-0 text-[14px] font-bold", tone)}>{bytesLabel(r.bytes)}</span>
          {edit}
          <PrintOne id={r.id} disabled={empty} />
          <CopyOne text={r.text} disabled={empty} />
        </div>
        {empty ? (
          <div className="flex items-center gap-2"><span className="flex-1 text-[14px] text-mute">아직 쓴 글이 없어요</span>{go}</div>
        ) : box || (
          <>
            <p className={cx("whitespace-pre-wrap break-words text-[15px] leading-6", !open && "line-clamp-3")}>{r.text}</p>
            {[...r.text].length > 60 && (
              <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex w-fit items-center gap-0.5 whitespace-nowrap text-[13px] font-bold text-key-strong">
                {open ? <>접기 <ChevronUp size={14} /></> : <>펼치기 <ChevronDown size={14} /></>}
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** 누가기록 목록: 날짜 · 글 줄 (최신 위) · 오른쪽 "3건 · 342B" + 복사(모든 줄) */
export function LogRows({ rows }: { rows: LogRow[] }) {
  return (
    <ul className="surface overflow-hidden rounded-card">
      {rows.map((r) => <LogRowItem key={r.id} r={r} />)}
    </ul>
  );
}

function LogLines({ lines }: { lines: LogRow["lines"] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {lines.map((l, i) => (
        <li key={i} className="grid grid-cols-[40px_minmax(0,1fr)] gap-2">
          <span className="pt-px text-[13px] text-mute">{logDate(l.date)}</span>
          <span className="whitespace-pre-wrap break-words text-[14px] leading-6">{l.content}</span>
        </li>
      ))}
    </ul>
  );
}

function LogRowItem({ r }: { r: LogRow }) {
  const [open, setOpen] = useState(false);
  const more = r.lines.length - 2;
  return (
    <li className="border-b border-line px-4 py-4 last:border-b-0 md:px-5">
      <div className="hidden grid-cols-[18px_32px_72px_minmax(0,1fr)_190px] gap-x-4 md:grid">
        <PickBox id={r.id} name={r.name} />
        <span className="pt-0.5 text-[13px] text-mute">{r.no}</span>
        <span className="truncate text-[15px] font-bold">{r.name}</span>
        <LogLines lines={r.lines} />
        <div className="flex items-start justify-end gap-2">
          <span className="whitespace-nowrap pt-1 text-[14px] font-bold">{logStats(r.lines)}</span>
          <PrintOne id={r.id} />
          <CopyOne text={logText(r.lines)} />
        </div>
      </div>
      <div className="flex flex-col gap-2 md:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <PickBox id={r.id} name={r.name} />
          <span className="shrink-0 text-[14px] text-mute">{r.no}</span>
          <span className="min-w-0 truncate text-[16px] font-bold">{r.name}</span>
          <span className="flex-1" />
          <span className="shrink-0 whitespace-nowrap text-[14px] font-bold">{logStats(r.lines)}</span>
          <PrintOne id={r.id} />
          <CopyOne text={logText(r.lines)} />
        </div>
        <LogLines lines={open ? r.lines : r.lines.slice(0, 2)} />
        {more > 0 && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex w-fit items-center gap-0.5 whitespace-nowrap text-[13px] font-bold text-key-strong">
            {open ? <>접기 <ChevronUp size={14} /></> : <>{more}건 더 보기 <ChevronDown size={14} /></>}
          </button>
        )}
      </div>
    </li>
  );
}
