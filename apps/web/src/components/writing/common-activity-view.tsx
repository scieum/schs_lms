"use client";
import { Fragment, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, FileSpreadsheet, FileUp, Files, Paperclip, Scissors, Sparkles, Users, X } from "lucide-react";
import { Button, Tag, cx } from "@/components/ui";
import { prepareUpload } from "@/lib/client/shrink-upload";
import { matchFileWhy, type Matchable, type MatchHow } from "@/lib/domain/common-activity";
import { readCommonExcel, saveCommonPiece, summarizeCommonFile, uploadCommonOriginal } from "@/app/(app)/teacher/common-actions";
import { ACCEPT } from "./evidence-files";
import { PdfSplitDialog } from "./pdf-split-dialog";
import { OriginalViewer, OriginalsCard, type OriginalFile } from "./common-original-viewer";

// 공통 활동 화면 (Figma N26): 파일 이름(5자리 학번 · 이름)으로 학생을 맞추고(AI 없이), 모르는 파일은 교사가 고른다.
// 학생마다 브라우저가 파일을 나눠(prepareUpload) 보내 요약 → "[활동명] …" 조각으로 남긴다. 읽은 파일 원본은 보존 기간 동안 남아 원본 보기(N92)로 본다.
// 올리는 방식 (N64): 각각 따로(파일 이름으로 맞춤) | 합본 나누기(PDF 하나 → 번호순 · 페이지 지정 → 학생 칸에 붙음) | 모두에게 하나(한 번 읽고 같은 조각을 모든 학생에게).

type Up = { key: string; file: File; studentId: string | null; how: MatchHow | "직접" };
// 엑셀로 (N87): 누가기록_양식.xlsx(학번 · 이름 · 누가기록) → 학생 칸에 "엑셀 글" → AI 없이 그 글이 그대로 "[활동명] …" 조각.
type Mode = "each" | "split" | "all" | "excel";
// 올리는 방식 카드 (N89c): 아이콘 + 이름 + 한 줄
const MODES: { k: Mode; label: string; sub: string; Icon: typeof Files }[] = [
  { k: "each", label: "각각 따로", sub: "학생마다 나뉜 파일 · 이름으로 자동 맞춤", Icon: Files },
  { k: "split", label: "합본 나누기", sub: "반 전체를 스캔한 PDF 하나를 학생별로 나누기", Icon: Scissors },
  { k: "all", label: "모두에게 하나", sub: "활동지 · 단체 결과물 하나를 모든 학생에게", Icon: Users },
  { k: "excel", label: "엑셀로", sub: "누가기록 양식에 글을 채워 올리기 · AI 없이", Icon: FileSpreadsheet },
];
const HOW_CHIP: Record<MatchHow | "직접", string> = {
  "학번 · 이름": "bg-ok-soft text-ok", 학번: "bg-ok-soft text-ok", 이름: "bg-ok-soft text-ok", 직접: "bg-key-soft text-key-strong",
  동명이인: "bg-wait-soft text-[#9A6400]", 모름: "bg-wait-soft text-[#9A6400]",
};
type Excel = { name: string; texts: Map<string, string>; problems: { line: number; studentNo: string; name: string; problem: string }[] };
type Status = "대기" | "만드는 중" | "조각 만듦" | "실패";
const SHOWN = 8;
const STATUS_CHIP: Record<Status, string> = {
  대기: "bg-soft text-sub",
  "만드는 중": "bg-wait-soft text-[#9A6400]",
  "조각 만듦": "bg-ok-soft text-ok",
  실패: "bg-bad-soft text-bad",
};

function FileChip({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-chip border border-line bg-[#fff] px-2 py-1 text-[12px] font-medium">
      <Paperclip size={12} className="shrink-0 text-mute" />
      <span className="min-w-0 truncate">{name}</span>
      {onRemove && <button type="button" aria-label="파일 빼기" onClick={onRemove} className="shrink-0 text-mute"><X size={12} /></button>}
    </span>
  );
}

function UploadBox({ title, sub, onClick, disabled }: { title: string; sub: string; onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className="flex items-center gap-3 rounded-inner border-2 border-dashed border-[#C2CAFF] bg-[#fff] px-4 py-3.5 text-left disabled:opacity-60">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-key-soft text-key"><FileUp size={20} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium">{title}</span>
        <span className="block text-[12px] text-mute">{sub}</span>
      </span>
    </button>
  );
}

function Chips({ matched, missing, unknown }: { matched: number; missing: number; unknown: number }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <span className="rounded-chip bg-ok-soft px-1.5 py-0.5 text-[12px] font-bold text-ok">맞춤 {matched}명</span>
      <span className="rounded-chip bg-soft px-1.5 py-0.5 text-[12px] font-bold text-mute">자료 없음 {missing}명</span>
      {unknown > 0 && <span className="rounded-chip bg-wait-soft px-1.5 py-0.5 text-[12px] font-bold text-[#9A6400]">모름 {unknown}개</span>}
    </span>
  );
}

export function CommonActivityView({ activity, students, made, label, originals = [], pieces = {} }: {
  activity: { id: string; name: string; description: string };
  students: Matchable[];
  made: string[];
  label: "AI" | "자동";
  /** 남긴 원본 (N92) · 학생마다 마지막 조각 글 */
  originals?: OriginalFile[];
  pieces?: Record<string, string>;
}) {
  const router = useRouter();
  const [viewing, setViewing] = useState<string | null>(null);
  // 원본만 올리기 (N94): 이미 조각을 만든 학생 — 고른 학생 · 올리는 중 · 실패 문구
  const origInput = useRef<HTMLInputElement>(null);
  const origFor = useRef<string | null>(null);
  // 학생 줄에서 바로 파일 올리기 (N95)
  const rowInput = useRef<HTMLInputElement>(null);
  const rowFor = useRef<string | null>(null);
  const [origBusy, setOrigBusy] = useState<string | null>(null);
  const [origErr, setOrigErr] = useState<{ id: string; msg: string } | null>(null);
  const uploadOriginal = async (studentId: string, file: File) => {
    setOrigBusy(studentId);
    setOrigErr(null);
    let err: string | null = null;
    for (const part of await prepareUpload(file)) {
      const fd = new FormData();
      fd.set("activityId", activity.id);
      fd.set("studentId", studentId);
      fd.set("file", part);
      const r = await uploadCommonOriginal(fd).catch(() => ({ error: "원본을 올리지 못했어요" }));
      if (r.error) { err = r.error; break; }
    }
    setOrigBusy(null);
    if (err) setOrigErr({ id: studentId, msg: err });
    router.refresh();
  };
  const withFile = students.filter((s) => originals.some((f) => f.studentId === s.id));
  const input = useRef<HTMLInputElement>(null);
  const [ups, setUps] = useState<Up[]>([]);
  const [done, setDone] = useState<Set<string>>(() => new Set(made));
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [progress, setProgress] = useState<{ total: number; done: number; made: number } | null>(null);
  const [all, setAll] = useState(false);
  const [mode, setMode] = useState<Mode>("each");
  const [shared, setShared] = useState<File | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const sharedInput = useRef<HTMLInputElement>(null);
  const excelInput = useRef<HTMLInputElement>(null);
  const [excel, setExcel] = useState<Excel | null>(null);
  // 엑셀은 파일마다 따로 (같은 활동에 루브릭이 다른 엑셀을 또 올릴 수 있다)
  const [excelDone, setExcelDone] = useState<Set<string>>(new Set());
  const [excelMsg, setExcelMsg] = useState("");
  const [reading, setReading] = useState(false);
  const busy = (!!progress && progress.done < progress.total) || reading;
  // 모두에게 하나: 파일 하나가 아직 조각 없는 모든 학생 몫
  const toAll = mode === "all" && !!shared;
  const toExcel = mode === "excel" && !!excel;

  const byStudent = useMemo(() => {
    const m = new Map<string, Up[]>();
    for (const u of ups) if (u.studentId) m.set(u.studentId, [...(m.get(u.studentId) ?? []), u]);
    return m;
  }, [ups]);
  const unknown = ups.filter((u) => !u.studentId);
  const matched = students.filter((s) => byStudent.has(s.id)).length;
  const counts = { matched, missing: students.length - matched, unknown: unknown.length };
  const pending = toAll ? students.filter((s) => !done.has(s.id))
    : toExcel ? students.filter((s) => excel.texts.has(s.id) && !excelDone.has(s.id))
    : students.filter((s) => byStudent.has(s.id) && !done.has(s.id));
  const pendingFiles = toAll ? 1 : toExcel ? pending.length : pending.reduce((n, s) => n + (byStudent.get(s.id)?.length ?? 0), 0);

  const status = (id: string): Status | null =>
    (toExcel ? excelDone : done).has(id) ? "조각 만듦" : running.has(id) ? "만드는 중" : failed.has(id) ? "실패" : (toExcel ? excel.texts.has(id) : byStudent.has(id) || toAll) ? "대기" : null;

  const readExcel = async (f: File | undefined) => {
    if (!f) return;
    setReading(true);
    setExcelMsg("");
    const fd = new FormData();
    fd.set("activityId", activity.id);
    fd.set("file", f);
    const r = await readCommonExcel(fd).catch(() => ({ ok: false as const, error: "엑셀을 읽지 못했어요" }));
    setReading(false);
    if (!r.ok) return setExcelMsg(r.error);
    setExcel({ name: f.name, texts: new Map(r.texts.map((x) => [x.studentId, x.text])), problems: r.problems });
    setExcelDone(new Set());
    setProgress(null);
  };

  const add = (files: FileList | null) => {
    if (!files?.length) return;
    const next = [...files].map((file, i) => ({ key: `${Date.now()}-${i}-${file.name}`, file, ...matchFileWhy(file.name, students) }));
    setUps((cur) => [...cur, ...next]);
  };
  const assign = (key: string, studentId: string) => setUps((cur) => cur.map((u) => (u.key === key ? { ...u, studentId: studentId || null, how: studentId ? "직접" : "모름" } : u)));
  const pick = (k: Mode) => {
    setMode(k);
    if (k === "each") input.current?.click();
    else if (k === "split") setSplitOpen(true);
    else if (k === "all" && !shared) sharedInput.current?.click();
  };
  const remove = (key: string) => setUps((cur) => cur.filter((u) => u.key !== key));

  /** 한 학생: 파일마다 나눠 보내 요약 → 이어 붙여 조각으로 */
  const makeOne = async (studentId: string, files: Up[]): Promise<string | null> => {
    const texts: string[] = [];
    for (const u of files) {
      for (const part of await prepareUpload(u.file)) {
        const fd = new FormData();
        fd.set("activityId", activity.id);
        fd.set("studentId", studentId);
        fd.set("file", part);
        // AI 답이 가끔 끊기면 한 번 더
        let r = await summarizeCommonFile(fd);
        if (!r.ok) r = await summarizeCommonFile(fd);
        if (!r.ok) return r.error;
        texts.push(r.text);
      }
    }
    const r = await saveCommonPiece({ activityId: activity.id, studentId, text: texts.join("\n"), fileCount: files.length });
    return r.error ?? null;
  };

  /** 모두에게 하나: 한 번만 읽고(첫 학생 범위로 권한 확인) 같은 요약을 학생마다 조각으로 */
  const runAll = async (file: File) => {
    const queue = pending.map((s) => s.id);
    setFailed(new Map());
    setProgress({ total: queue.length, done: 0, made: 0 });
    setRunning(new Set(queue));
    const texts: string[] = [];
    let readErr: string | null = null;
    for (const part of await prepareUpload(file)) {
      const fd = new FormData();
      fd.set("activityId", activity.id);
      fd.set("studentId", queue[0]);
      fd.set("mode", "log");
      fd.set("file", part);
      let r = await summarizeCommonFile(fd);
      if (!r.ok) r = await summarizeCommonFile(fd);
      if (!r.ok) { readErr = r.error; break; }
      texts.push(r.text);
    }
    for (const id of queue) {
      const err = readErr ?? (await saveCommonPiece({ activityId: activity.id, studentId: id, text: texts.join(" ").slice(0, 900), fileCount: 1 }).then((r) => r.error ?? null, () => "만들지 못했어요"));
      setRunning((s) => { const n = new Set(s); n.delete(id); return n; });
      if (err) setFailed((m) => new Map(m).set(id, err));
      else setDone((s) => new Set(s).add(id));
      setProgress((p) => p && { ...p, done: p.done + 1, made: p.made + (err ? 0 : 1) });
    }
    router.refresh();
  };

  const run = async () => {
    if (toAll) return runAll(shared!);
    const queue = pending.map((s) => ({ id: s.id, files: byStudent.get(s.id) ?? [] }));
    // 엑셀 글은 읽을 것 없이 그대로 조각으로 (서버가 권한 · 중복 · 길이를 다시 본다)
    const one = toExcel
      ? (id: string) => saveCommonPiece({ activityId: activity.id, studentId: id, text: excel.texts.get(id) ?? "", fileCount: 0 }).then((r) => r.error ?? null)
      : (id: string, files: Up[]) => makeOne(id, files);
    if (!queue.length) return;
    setFailed(new Map());
    setProgress({ total: queue.length, done: 0, made: 0 });
    let i = 0;
    // 두 명씩 같이 (요청 하나는 4.5MB 아래)
    const worker = async () => {
      while (i < queue.length) {
        const q = queue[i++];
        setRunning((s) => new Set(s).add(q.id));
        const err = await one(q.id, q.files).catch(() => "만들지 못했어요");
        setRunning((s) => { const n = new Set(s); n.delete(q.id); return n; });
        if (err) setFailed((m) => new Map(m).set(q.id, err));
        else {
          setDone((s) => new Set(s).add(q.id));
          if (toExcel) setExcelDone((s) => new Set(s).add(q.id));
        }
        setProgress((p) => p && { ...p, done: p.done + 1, made: p.made + (err ? 0 : 1) });
      }
    };
    await Promise.all([worker(), worker()]);
    router.refresh();
  };

  const firstError = [...failed.values()][0];
  // 이 활동 조각이 이미 있는 학생은 아래로 따로 (서버가 준 made 기준이라 만드는 중에 줄이 튀지 않음)
  const hadPiece = new Set(made);
  const ordered = [...students.filter((s) => !hadPiece.has(s.id)), ...students.filter((s) => hadPiece.has(s.id))];
  const firstHad = ordered.find((s) => hadPiece.has(s.id))?.id;
  const visible = all ? ordered : ordered.slice(0, SHOWN);
  const fileMode = mode === "each" || mode === "split";
  // 못 맞춘 파일을 위로
  const shownUps = [...unknown, ...ups.filter((u) => u.studentId)];
  const [over, setOver] = useState(false);

  return (
    <div className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      {fileMode ? (
      /* 올린 파일 (N89a · b): 파일마다 한 줄 → 자동으로 맞춘 학생 · 근거, 못 맞춘 파일은 위에서 학생 고르기 */
      <section className="surface order-3 flex flex-col gap-3.5 rounded-card p-4 md:order-none md:p-6" aria-label="올린 파일">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-[15px] font-bold md:text-[17px]">올린 파일 <span className="font-normal text-mute">{ups.length}개</span></h2>
          {ups.length > 0 && (
            <span className="flex shrink-0 gap-1.5">
              <span className="rounded-chip bg-ok-soft px-1.5 py-0.5 text-[12px] font-bold text-ok">맞춤 {ups.length - unknown.length}</span>
              {unknown.length > 0 && <span className="rounded-chip bg-wait-soft px-1.5 py-0.5 text-[12px] font-bold text-[#9A6400]">학생 고르기 {unknown.length}</span>}
            </span>
          )}
        </div>
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); }}
          className={cx("flex items-center gap-2.5 rounded-inner border-2 border-dashed px-4", ups.length ? "py-3" : "flex-col py-10 text-center", over ? "border-key bg-key-soft" : "border-[#C2CAFF] bg-bg")}>
          {!ups.length && <span className="flex size-10 items-center justify-center rounded-control bg-key-soft text-key"><FileUp size={20} /></span>}
          <span className="text-[13px] text-sub">파일을 여기로 끌어 놓거나</span>
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-control border border-line bg-[#fff] px-2.5 text-[13px] font-bold text-key-strong disabled:opacity-60">파일 더하기</button>
          <span className={cx("text-[12px] text-mute", ups.length ? "ml-auto hidden lg:inline" : "")}>파일 이름: 학번+이름 · 동명이인 없으면 이름만도 돼요</span>
        </div>
        {ups.length > 0 && (
          <div>
            <div className="hidden rounded-control bg-bg px-4 py-2.5 text-[13px] text-mute md:grid md:grid-cols-[minmax(0,1fr)_200px_88px_16px] md:gap-3">
              <span>파일</span><span>학생</span><span>맞춘 근거</span><span />
            </div>
            <ul>
              {shownUps.map((u) => {
                const st = u.studentId ? status(u.studentId) : null;
                const chip = st && st !== "대기"
                  ? <span className={cx("whitespace-nowrap rounded-chip px-1.5 py-0.5 text-[12px] font-bold", STATUS_CHIP[st])} title={failed.get(u.studentId!)}>{st}</span>
                  : <span className={cx("whitespace-nowrap rounded-chip px-1.5 py-0.5 text-[12px] font-bold", HOW_CHIP[u.how])}>{u.how}</span>;
                const x = busy ? <span className="w-4" /> : <button type="button" aria-label={`${u.file.name} 빼기`} onClick={() => remove(u.key)} className="shrink-0 text-mute"><X size={16} /></button>;
                return (
                  <li key={u.key} className="flex flex-col gap-2 border-t border-line py-3 first:border-0 md:grid md:grid-cols-[minmax(0,1fr)_200px_88px_16px] md:items-center md:gap-3 md:px-4 md:py-2.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Paperclip size={14} className={cx("shrink-0", u.studentId ? "text-faint" : "text-wait")} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium" title={u.file.name}>{u.file.name}</span>
                      <span className="md:hidden">{x}</span>
                    </span>
                    <span className="flex items-center gap-2 md:contents">
                      <label className="relative min-w-0 flex-1">
                        <select value={u.studentId ?? ""} disabled={busy} onChange={(e) => assign(u.key, e.target.value)} aria-label={`${u.file.name} 학생`}
                          className={cx("h-9 w-full appearance-none truncate rounded-control px-3 pr-8 text-[14px] outline-none focus:ring-2 focus:ring-key",
                            u.studentId ? "bg-soft" : "bg-wait-soft font-medium text-[#9A6400]")}>
                          <option value="">학생 고르기</option>
                          {students.map((s) => <option key={s.id} value={s.id}>{s.studentNo} {s.name}</option>)}
                        </select>
                        <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-2.5 text-mute" />
                      </label>
                      <span className="shrink-0">{chip}</span>
                    </span>
                    <span className="hidden md:block">{x}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {students.length === 0 ? (
          <p className="rounded-inner bg-bg py-6 text-center text-[13px] text-mute">이 범위에 학생이 없어요</p>
        ) : (
          /* 아직 조각이 없는 학생 (N95 2072:405 · 2072:440): 줄마다 파일을 바로 올려 그 학생 칸에 붙인다 */
          students.some((s) => !hadPiece.has(s.id)) && (
          <div>
            <p className="flex items-center gap-1.5 rounded-control bg-bg px-3.5 py-2.5 text-[13px] font-bold text-sub">
              아직 조각이 없는 학생 <span className="font-normal text-mute">{students.filter((s) => !hadPiece.has(s.id)).length}명 · 줄마다 파일을 바로 올려요</span>
            </p>
            <ul>
              {students.filter((s) => !hadPiece.has(s.id)).map((s) => {
                const files = byStudent.get(s.id) ?? [];
                const st = status(s.id);
                const tail = (
                  <span className="flex shrink-0 items-center gap-2">
                    {st && <span className={cx("whitespace-nowrap rounded-chip px-1.5 py-0.5 text-[12px] font-bold", STATUS_CHIP[st])} title={failed.get(s.id)}>{st}</span>}
                    {!done.has(s.id) && (
                      <button type="button" disabled={busy} onClick={() => { rowFor.current = s.id; rowInput.current?.click(); }}
                        className="inline-flex h-8 items-center whitespace-nowrap rounded-control border border-line bg-[#fff] px-2.5 text-[13px] font-bold text-key-strong disabled:opacity-60">
                        {files.length ? "파일 더하기" : "파일 올리기"}
                      </button>
                    )}
                  </span>
                );
                return (
                  <li key={s.id} className="flex flex-col gap-1.5 border-t border-line py-3 md:flex-row md:items-center md:gap-3 md:px-3.5 md:py-2.5">
                    <span className="flex min-w-0 items-center gap-2 md:w-[200px] md:shrink-0">
                      <span title={s.studentNo} className="min-w-12 max-w-[96px] shrink-0 truncate whitespace-nowrap tabular-nums text-[13px] text-mute">{s.studentNo}</span>
                      <span className="min-w-0 truncate text-[15px] font-medium">{s.name}</span>
                      <span className="md:hidden">{tail}</span>
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap gap-1">
                      {files.length ? files.map((u) => <FileChip key={u.key} name={u.file.name} onRemove={busy ? undefined : () => remove(u.key)} />)
                        : <span className="text-[13px] text-faint">{done.has(s.id) ? "" : "자료 없음"}</span>}
                    </span>
                    <span className="hidden md:block">{tail}</span>
                  </li>
                );
              })}
            </ul>
            <input ref={rowInput} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="이 학생 자료"
              onChange={(e) => {
                const id = rowFor.current;
                const list = [...(e.target.files ?? [])];
                e.target.value = "";
                if (!id || !list.length) return;
                const stamp = Date.now();
                setUps((cur) => [...cur, ...list.map((file, i) => ({ key: `${stamp}-r${i}-${file.name}`, file, studentId: id, how: "직접" as const }))]);
              }} />
          </div>
          )
        )}
        {/* 이미 조각을 만든 학생 (N94 2070:405 · 2070:443): 서버가 준 made 기준 · 원본이 있으면 [원본 ›] */}
        {hadPiece.size > 0 && (
          <div>
            <p className="flex items-center gap-1.5 rounded-control bg-bg px-3.5 py-2.5 text-[13px] font-bold text-sub">
              이미 조각을 만든 학생 <span className="font-normal text-mute">{students.filter((s) => hadPiece.has(s.id)).length}명</span>
            </p>
            <ul>
              {students.filter((s) => hadPiece.has(s.id)).map((s) => {
                const tail = (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="whitespace-nowrap rounded-chip bg-ok-soft px-1.5 py-0.5 text-[12px] font-bold text-ok">조각 만듦</span>
                    {withFile.some((x) => x.id === s.id) ? (
                      <button type="button" onClick={() => setViewing(s.id)} className="whitespace-nowrap text-[13px] font-bold text-key-strong">원본 ›</button>
                    ) : (
                      <button type="button" disabled={!!origBusy} onClick={() => { origFor.current = s.id; origInput.current?.click(); }}
                        className="whitespace-nowrap text-[13px] font-bold text-sub disabled:opacity-60">{origBusy === s.id ? "올리는 중…" : "원본 올리기"}</button>
                    )}
                  </span>
                );
                return (
                  <li key={s.id} className="flex flex-col gap-1.5 border-t border-line py-3 md:flex-row md:flex-wrap md:items-center md:gap-3 md:px-3.5 md:py-2.5">
                    <span className="flex min-w-0 items-center gap-2 md:w-[200px] md:shrink-0">
                      <span title={s.studentNo} className="min-w-12 max-w-[96px] shrink-0 truncate whitespace-nowrap tabular-nums text-[13px] text-mute">{s.studentNo}</span>
                      <span className="min-w-0 truncate text-[15px] font-medium">{s.name}</span>
                      <span className="md:hidden">{tail}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-sub" title={pieces[s.id]}>{pieces[s.id] ?? ""}</span>
                    <span className="hidden md:block">{tail}</span>
                    {origErr?.id === s.id && <span className="text-[12px] text-bad md:basis-full" role="alert">{origErr.msg}</span>}
                  </li>
                );
              })}
            </ul>
            <input ref={origInput} type="file" accept={ACCEPT} className="sr-only" aria-label="원본 파일"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && origFor.current) void uploadOriginal(origFor.current, f); }} />
          </div>
        )}
      </section>
      ) : (
      /* 학생 자료 (모두에게 하나 · 엑셀로: 학생마다 한 줄) */
      <section className="surface order-3 flex flex-col gap-3 rounded-card p-4 md:order-none md:p-6" aria-label="학생 자료">
        <div className="hidden items-center gap-2 md:flex">
          <h2 className="min-w-0 flex-1 text-[17px] font-bold">학생 자료 <span className="font-normal text-mute">{students.length}명</span></h2>
          {mode !== "excel" && <Chips {...counts} />}
        </div>
        {students.length === 0 ? (
          <p className="rounded-inner bg-bg py-6 text-center text-[13px] text-mute">이 범위에 학생이 없어요</p>
        ) : (
          <div>
            <div className="hidden rounded-control bg-bg px-4 py-2.5 text-[13px] text-mute md:grid md:grid-cols-[96px_minmax(64px,1fr)_minmax(0,1.6fr)_88px] md:gap-3">
              <span>학번</span><span>이름</span><span>자료</span><span>상태</span>
            </div>
            <ul>
              {visible.map((s) => {
                const files = byStudent.get(s.id) ?? [];
                const st = status(s.id);
                const chip = st ? <span className={cx("whitespace-nowrap rounded-chip px-1.5 py-0.5 text-[12px] font-bold", STATUS_CHIP[st])} title={failed.get(s.id)}>{st}</span> : <span className="text-[13px] text-faint">—</span>;
                return (
                  <Fragment key={s.id}>
                  {s.id === firstHad && (
                    <li className="mt-3 flex items-center gap-2 rounded-control bg-bg px-3 py-2 text-[13px] font-bold text-sub md:px-4">
                      이미 조각이 있는 학생 <span className="font-normal text-mute">{students.filter((x) => hadPiece.has(x.id)).length}명</span>
                    </li>
                  )}
                  <li className="flex flex-col gap-1.5 border-t border-line py-3 first:border-0 md:grid md:grid-cols-[96px_minmax(64px,1fr)_minmax(0,1.6fr)_88px] md:items-center md:gap-3 md:border-line md:px-4 md:first:border-0">
                    <span className="flex items-center gap-2 md:contents">
                      <span title={s.studentNo} className="min-w-12 max-w-[96px] shrink-0 truncate whitespace-nowrap tabular-nums text-[13px] text-mute">{s.studentNo}</span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium md:flex-none">{s.name}</span>
                      <span className="shrink-0 md:hidden">{chip}</span>
                    </span>
                    <span className="flex min-w-0 flex-wrap gap-1">
                      {toAll && !done.has(s.id) ? <FileChip name={`모두 · ${shared!.name}`} />
                        : toExcel ? (excel.texts.has(s.id) && !excelDone.has(s.id) ? <FileChip name="엑셀 글" /> : <span className="text-[13px] text-faint">{excelDone.has(s.id) ? "" : "없음"}</span>)
                        : files.length ? files.map((u) => <FileChip key={u.key} name={u.file.name} onRemove={busy ? undefined : () => remove(u.key)} />)
                        : <span className="text-[13px] text-faint">{done.has(s.id) ? "" : <><span className="md:hidden">자료 없음</span><span className="hidden md:inline">없음</span></>}</span>}
                    </span>
                    <span className="hidden md:block">{chip}</span>
                  </li>
                  </Fragment>
                );
              })}
            </ul>
            {students.length > SHOWN && (
              <button type="button" onClick={() => setAll(!all)} className="flex w-full items-center justify-center gap-1 border-t border-line pt-3 text-[13px] font-medium text-sub">
                {all ? "접기" : `${students.length - SHOWN}명 더 보기`}<ChevronDown size={14} className={all ? "rotate-180" : ""} />
              </button>
            )}
          </div>
        )}
      </section>
      )}

      {/* 오른쪽 열 (모바일은 contents 로 풀어 순서대로) */}
      <div className="contents md:flex md:flex-col md:gap-6">
      {/* 자료 올리기 */}
      <section className="surface order-2 flex flex-col gap-3 rounded-card p-4 md:order-none md:p-5" aria-label="자료 올리기">
        <h2 className="hidden text-[15px] font-bold md:block">자료 올리기</h2>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="올리는 방식">
          {MODES.map(({ k, label: l, sub, Icon }) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} disabled={busy} onClick={() => pick(k)}
              className={cx("flex items-center gap-3 rounded-inner border px-3.5 py-3 text-left disabled:opacity-60", mode === k ? "border-key bg-key-soft" : "border-line bg-[#fff]")}>
              <span className={cx("flex size-10 shrink-0 items-center justify-center rounded-control text-key", mode === k ? "bg-[#fff]" : "bg-key-soft")}><Icon size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className={cx("block text-[15px] font-bold", mode === k && "text-key-strong")}>{l}</span>
                <span className="block text-[12px] text-mute">{sub}</span>
              </span>
            </button>
          ))}
        </div>
        {mode === "excel" ? (
          <>
            {excel ? (
              <>
                <span className="flex"><FileChip name={excel.name} onRemove={busy ? undefined : () => setExcel(null)} /></span>
                <span className="flex flex-wrap gap-1.5">
                  <span className="rounded-chip bg-ok-soft px-1.5 py-0.5 text-[12px] font-bold text-ok">넣을 글 {excel.texts.size}명</span>
                  {excel.problems.length > 0 && <span className="rounded-chip bg-wait-soft px-1.5 py-0.5 text-[12px] font-bold text-[#9A6400]">못 넣음 {excel.problems.length}줄</span>}
                </span>
                {excel.problems.length > 0 && (
                  <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-inner bg-bg px-3 py-2.5 text-[12px] text-sub">
                    {excel.problems.map((p) => <li key={p.line}>{p.line}줄 {[p.studentNo, p.name].filter(Boolean).join(" ")} · {p.problem}</li>)}
                  </ul>
                )}
                <p className="text-[12px] text-mute">학생 칸에 &quot;엑셀 글&quot;이 붙어요 · [조각 한꺼번에 만들기]를 누르면 AI 없이 그대로 조각이 돼요</p>
              </>
            ) : (
              <>
                <UploadBox disabled={busy} onClick={() => excelInput.current?.click()} title={reading ? "읽는 중…" : "채운 누가기록 양식 올리기"} sub="양식의 누가기록 칸을 채워 올려요" />
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 text-[12px] text-mute">모두 같은 글이면 첫 칸에 쓰고 아래로 채우기</p>
                  <a href={`/teacher/common-template?a=${activity.id}`} className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-control border border-line bg-[#fff] px-3 text-[13px] font-bold">양식 받기</a>
                </div>
              </>
            )}
            {excelMsg && <p className="text-[13px] text-bad" role="alert">{excelMsg}</p>}
            <input ref={excelInput} type="file" accept=".xlsx" className="sr-only" aria-label="누가기록 양식"
              onChange={(e) => { void readExcel(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        ) : mode === "all" && shared ? (
          <div className="flex items-center gap-2 rounded-inner bg-bg px-3 py-2.5">
            <FileChip name={shared.name} onRemove={busy ? undefined : () => setShared(null)} />
            <span className="ml-auto shrink-0 text-[12px] text-mute">아직 조각 없는 {students.filter((s) => !done.has(s.id)).length}명에게</span>
          </div>
        ) : null}
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="학생 자료"
          onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        <input ref={sharedInput} type="file" accept={ACCEPT} className="sr-only" aria-label="모두에게 줄 자료"
          onChange={(e) => { setShared(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        {splitOpen && (
          <PdfSplitDialog students={students.map((s) => ({ id: s.id, no: s.studentNo, name: s.name }))} onClose={() => setSplitOpen(false)}
            confirm={(n) => `${n}명 칸에 붙이기`} note="나눈 파일은 학생 칸에 붙어요 · [조각 한꺼번에 만들기]를 누르면 AI가 읽어요"
            run={async (parts) => {
              const no = new Map(students.map((s) => [s.id, `${s.studentNo} ${s.name}`]));
              const stamp = Date.now();
              setUps((cur) => [...cur, ...parts.map((p, i) => ({ key: `${stamp}-s${i}`, studentId: p.studentId, how: "직접" as const,
                file: new File([p.file], `${no.get(p.studentId)} ${p.range.from}–${p.range.to}쪽.pdf`, { type: "application/pdf" }) }))]);
              return null;
            }} />
        )}
      </section>

      {/* 조각 한꺼번에 만들기 (모바일 맨 위) */}
      <section className="surface order-1 flex flex-col gap-3 rounded-card p-4 md:order-none md:p-5" aria-label="조각 한꺼번에 만들기">
        <div className="flex items-center gap-2">
          <Tag tone={label === "AI" && !toExcel ? "bg-new-soft text-new" : "bg-key-soft text-key-strong"}>{toExcel ? "자동" : label}</Tag>
          <h2 className="text-[15px] font-bold">조각 한꺼번에 만들기</h2>
        </div>
        {progress ? (
          <>
            <div className="flex items-center gap-2">
              <span className="flex-1 text-[14px] text-mute"><b className="text-ink">{progress.done}</b>/{progress.total} <span className="font-bold text-ink">{busy ? "만드는 중" : "끝"}</span></span>
              <span className="text-[12px] font-medium text-ok">조각 만듦 {progress.made}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className="h-full rounded-full bg-key transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            {busy ? (
              <Button type="button" disabled className="h-11 w-full disabled:bg-key disabled:opacity-40">만드는 중…</Button>
            ) : (
              <div className="flex items-center gap-2">
                <Link href={`/teacher/pieces${students[0] ? `?student=${students[0].id}` : ""}`} className="mr-auto whitespace-nowrap text-[13px] font-medium text-key-strong">생기부 조각 ›</Link>
                {pending.length > 0 && <Button type="button" kind="soft" size="sm" onClick={run}><Sparkles size={14} /> 남은 {pending.length}명 만들기</Button>}
              </div>
            )}
            {firstError && !busy && <p className="text-[13px] text-bad" role="alert">{failed.size}명 실패: {firstError}</p>}
          </>
        ) : (
          <>
            <p className="text-[13px] font-medium text-sub">{toExcel ? "엑셀 글" : "자료"} {pendingFiles}개 → 조각 {pending.length}개</p>
            <p className="truncate rounded-inner bg-bg px-3 py-2.5 text-[13px] text-sub">[{activity.name}] {(toExcel && pending[0] ? excel.texts.get(pending[0].id) : null) ?? (activity.description ? "기준별 분석 · 잘한 점 · 보완할 점" : "주제 · 개념 · 자료 활용 분석 · 잘한 점 · 보완할 점")} …</p>
            <Button type="button" disabled={!pending.length} onClick={run} className="h-11 w-full disabled:bg-key disabled:opacity-40">
              <Sparkles size={14} /> 조각 한꺼번에 만들기
            </Button>
          </>
        )}
      </section>
      <OriginalsCard students={withFile} onOpen={setViewing} />
      </div>
      {viewing && <OriginalViewer activityName={activity.name} students={withFile} files={originals} pieces={pieces} startId={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
