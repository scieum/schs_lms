"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileText } from "lucide-react";
import { Tag, cx } from "@/components/ui";

// 공통 활동 원본 보기 (Figma N92 a 2065:405 · b 2065:446 · c 2067:405): 학생 자료 원본(왼쪽)과 AI가 만든 조각(오른쪽)을 나란히.
// 모바일은 원본 · AI 조각 탭 + 아래 이전 · 다음. 파일은 /teacher/common-file/<id> (서버가 범위 권한을 다시 확인).

export type OriginalFile = { id: string; studentId: string; fileName: string; mime: string; createdAt: string; gone: boolean };
export type OriginalStudent = { id: string; studentNo: string; name: string };

const md = (iso: string) => `${+iso.slice(5, 7)}.${+iso.slice(8, 10)}`;
const src = (f: OriginalFile) => `/teacher/common-file/${f.id}`;

/** 활동 화면 카드: 원본이 있는 학생 칩 → 누르면 보기 */
export function OriginalsCard({ students, onOpen }: { students: OriginalStudent[]; onOpen: (id: string) => void }) {
  if (!students.length) return null;
  return (
    <section className="surface order-4 flex flex-col gap-3 rounded-card p-4 md:order-none md:p-5" aria-label="학생 원본">
      <h2 className="text-[15px] font-bold">학생 원본 <span className="font-normal text-mute">{students.length}명</span></h2>
      <p className="-mt-1.5 text-[12px] text-mute">AI가 읽은 자료를 옆에 띄워 조각과 비교해요</p>
      <span className="flex flex-wrap gap-1.5">
        {students.map((s) => (
          <button key={s.id} type="button" onClick={() => onOpen(s.id)}
            className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-chip border border-line bg-[#fff] px-2.5 py-1.5 text-[13px] font-medium text-key-strong">
            <FileText size={13} className="shrink-0 text-mute" /><span className="truncate">{s.studentNo} {s.name}</span>
          </button>
        ))}
      </span>
      <p className="text-[12px] text-mute">원본은 자료 보존 기간이 지나면 지워져요</p>
    </section>
  );
}

function Preview({ f }: { f: OriginalFile }) {
  if (f.gone) return <p className="m-auto px-6 text-center text-[14px] text-[#fff]">자료 보존 기간이 지나 원본을 지웠어요</p>;
  if (f.mime === "application/pdf") return <iframe key={f.id} src={src(f)} title={f.fileName} className="size-full border-0 bg-[#fff]" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (f.mime.startsWith("image/")) return <img key={f.id} src={src(f)} alt={f.fileName} className="m-auto max-h-full max-w-full object-contain" />;
  return (
    <p className="m-auto px-6 text-center text-[14px] text-[#fff]">
      이 형식은 여기서 바로 볼 수 없어요 · <a href={src(f)} target="_blank" rel="noreferrer" className="font-bold underline">새 창으로 열기</a>
    </p>
  );
}

export function OriginalViewer({ activityName, students, files, pieces, startId, onClose }: {
  activityName: string;
  students: OriginalStudent[];
  files: OriginalFile[];
  pieces: Record<string, string>;
  startId: string;
  onClose: () => void;
}) {
  const [i, setI] = useState(() => Math.max(0, students.findIndex((s) => s.id === startId)));
  const [fileIdx, setFileIdx] = useState(0);
  const [tab, setTab] = useState<"원본" | "AI 조각">("원본");
  const s = students[i];
  const mine = files.filter((f) => f.studentId === s?.id);
  const f = mine[Math.min(fileIdx, mine.length - 1)];
  const piece = s ? pieces[s.id] : undefined;
  const go = (d: number) => { setI((x) => Math.min(students.length - 1, Math.max(0, x + d))); setFileIdx(0); };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose]);
  if (!s) return null;

  const navBtn = "h-9 shrink-0 items-center whitespace-nowrap rounded-control border border-line bg-[#fff] px-3 text-[13px] font-bold disabled:opacity-40";
  return (
    <div className="fixed inset-0 z-50 flex bg-[#000]/40 md:p-8" role="dialog" aria-modal aria-label={`${s.name} 원본 보기`} onClick={onClose}>
      <div className="flex size-full flex-col overflow-hidden bg-[#fff] md:mx-auto md:max-w-[1240px] md:rounded-card" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-2 px-4 py-3 md:px-5">
          <h2 className="hidden shrink-0 text-[18px] font-bold md:block">{activityName}</h2>
          <p className="min-w-0 flex-1 truncate text-[16px] font-bold md:text-[13px] md:font-normal md:text-mute">
            {s.studentNo} {s.name} <span className="text-[12px] font-normal text-mute">· {i + 1} / {students.length}</span>
          </p>
          <button type="button" className={cx(navBtn, "hidden md:inline-flex")} disabled={i === 0} onClick={() => go(-1)}>‹ 이전 학생</button>
          <button type="button" className={cx(navBtn, "hidden md:inline-flex")} disabled={i === students.length - 1} onClick={() => go(1)}>다음 학생 ›</button>
          <button type="button" className={cx(navBtn, "inline-flex")} onClick={onClose}>닫기</button>
        </header>
        <div className="flex gap-1.5 px-4 pb-3 md:hidden" role="tablist">
          {(["원본", "AI 조각"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cx("h-8 whitespace-nowrap rounded-control px-3 text-[13px] font-bold", tab === t ? "bg-key text-[#fff]" : "border border-line bg-[#fff]")}>{t}</button>
          ))}
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,540px)]">
          <div className={cx("min-h-0 flex-1 flex-col", tab === "원본" ? "flex" : "hidden md:flex")}>
            <div className="flex items-center gap-2 px-4 py-2.5">
              {mine.length > 1 ? (
                <span className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
                  {mine.map((x, k) => (
                    <button key={x.id} type="button" onClick={() => setFileIdx(k)} title={x.fileName}
                      className={cx("max-w-[220px] shrink-0 truncate rounded-chip px-2 py-1 text-[12px] font-medium", x === f ? "bg-key-soft text-key-strong" : "bg-soft text-sub")}>{x.fileName}</button>
                  ))}
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate text-[13px] font-bold" title={f?.fileName}>{f?.fileName}</span>
              )}
              {f && <span className="shrink-0 text-[12px] text-mute">{md(f.createdAt)} 올림</span>}
              {f && !f.gone && (
                <a href={src(f)} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[13px] font-bold text-key-strong">
                  새 창으로 <ExternalLink size={13} />
                </a>
              )}
            </div>
            <div className="flex min-h-0 flex-1 bg-[#525866]">{f ? <Preview f={f} /> : <p className="m-auto text-[14px] text-[#fff]">원본이 없어요</p>}</div>
          </div>
          <div className={cx("min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-5", tab === "AI 조각" ? "flex" : "hidden md:flex")}>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-bold">AI가 만든 조각</h3>
              {piece ? <Tag tone="bg-ok-soft text-ok">조각 만듦</Tag> : <Tag tone="bg-soft text-sub">아직 없음</Tag>}
            </div>
            <p className="whitespace-pre-wrap rounded-inner bg-bg px-4 py-3.5 text-[14px] leading-relaxed">{piece ?? "이 학생은 아직 조각이 없어요 · [조각 한꺼번에 만들기]로 만들어요"}</p>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-[12px] text-mute">원본은 자료 보존 기간이 지나면 지워져요</p>
              <Link href={`/teacher/pieces?student=${s.id}`} className={cx(navBtn, "inline-flex")}>조각 고치기</Link>
            </div>
          </div>
        </div>
        <footer className="flex gap-2 border-t border-line px-4 py-3 md:hidden">
          <button type="button" className={cx(navBtn, "inline-flex h-11 flex-1 justify-center")} disabled={i === 0} onClick={() => go(-1)}>‹ 이전</button>
          <button type="button" disabled={i === students.length - 1} onClick={() => go(1)}
            className="inline-flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-control bg-key text-[14px] font-bold text-[#fff] disabled:opacity-40">다음 학생 ›</button>
        </footer>
      </div>
    </div>
  );
}
