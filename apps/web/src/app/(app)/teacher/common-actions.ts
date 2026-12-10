"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cleanActivity, withActivity } from "@/lib/domain/activity-name";
import { commonScope, parseScope } from "@/lib/domain/common-activity";
import { PIECE_MAX, PIECE_MIN } from "@/lib/domain/merge";
import { seoulNow } from "@/lib/domain/night";
import { schoolYear } from "@/lib/domain/curriculum";
import type { Viewer } from "@/lib/domain/types";
import { readEvidence, type EvidenceFile, type EvidenceResult } from "@/lib/server/ai/read-evidence";
import { matchImport } from "@/lib/domain/texts-import";
import { resolveScope } from "@/lib/server/common-activity";
import { readTemplateFile } from "@/lib/server/excel";
import { peopleAround, takeEvidenceFile } from "@/lib/server/evidence-upload";
import { repo } from "@/lib/server/repo";
import { requireCan } from "@/lib/server/viewer";

// 공통 활동 (Figma N26): 등록 → 학생 자료 한꺼번에 → 학생마다 "[활동명] …" 조각.
// 세특은 세특 쓰기 권한, 창체·행발은 기록 쓰기 권한. 범위(과목·분반 / 담임 반 / 동아리)는 서버에서 다시 확인한다.

const NO = "내 과목·반·동아리 학생만 쓸 수 있어요";

/** 범위 종류에 맞는 권한으로 확인 */
async function viewerFor(scope: string): Promise<Viewer | null> {
  const ref = parseScope(scope);
  if (!ref) return null;
  return requireCan(ref.kind === "세특" ? "setuk.write" : "record.write");
}

const CreateSchema = z.object({
  scope: z.string().min(1).max(200),
  name: z.string().max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  description: z.string().max(300, "설명은 300자까지예요").optional().default(""),
  /** "차시에서 고르기"(N43)로 채웠으면 그 차시 */
  lessonItemId: z.string().max(60).nullable().optional(),
});

export async function createCommonActivity(input: z.input<typeof CreateSchema>): Promise<{ error?: string; id?: string }> {
  const p = CreateSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const v = await viewerFor(p.data.scope);
  if (!v) return { error: NO };
  const r = await resolveScope(v, p.data.scope);
  if (!r) return { error: NO };
  const name = cleanActivity(p.data.name);
  if (!name) return { error: "활동명을 적어 주세요" };
  // 차시 연결은 이 범위 수업 계획의 차시만
  const lessonItemId = p.data.lessonItemId && (await repo.getLessonPlan(p.data.scope, schoolYear()))?.items.some((i) => i.id === p.data.lessonItemId) ? p.data.lessonItemId : null;
  try {
    const a = await repo.addCommonActivity({ scope: p.data.scope, name, date: p.data.date ?? null, description: p.data.description.trim(), authorId: v.accountId, lessonItemId });
    await repo.audit(v.accountId, "common.create", `${r.ref.kind} ${r.label} · ${name}`);
    revalidatePath(r.backHref.split("?")[0]);
    return { id: a.id };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "등록하지 못했어요" };
  }
}

/** 활동 + 이 교사가 쓸 수 있는지 + 그 학생 */
async function activityTarget(activityId: string, studentId: string) {
  const a = await repo.getCommonActivity(activityId);
  if (!a) return null;
  const v = await viewerFor(a.scope);
  if (!v) return null;
  const r = await resolveScope(v, a.scope);
  const student = r?.students.find((s) => s.id === studentId);
  if (!r || !student) return null;
  return { v, a, r, student };
}

/**
 * 학생 자료 한 조각(큰 PDF는 브라우저가 쪽을 나눠 여러 번) → 기준별 분석 · 총평 · 잘한 점 · 보완할 점 (활동 설명이 평가 기준).
 * "모두에게 하나"(mode=log)는 학생마다 같은 활동지라 누가기록 1~2문장 · 그 파일은 저장하지 않는다
 */
export async function summarizeCommonFile(form: FormData): Promise<EvidenceResult> {
  const t = await activityTarget(String(form.get("activityId") ?? ""), String(form.get("studentId") ?? ""));
  if (!t) return { ok: false, error: NO };
  const file = await takeEvidenceFile(form);
  if (typeof file === "string") return { ok: false, error: file };
  const mode = form.get("mode") === "log" ? "log" : "analysis";
  // 원본 보기 (N92): 학생 자료는 원본도 남긴다(보존 기간 뒤 자동 파기). 다시 시도 · 다시 올리기는 같은 이름 · 크기면 건너뜀.
  // 저장이 안 돼도(0043 전 등) 읽기는 그대로 한다
  if (mode === "analysis") await keepOriginal(t, file).catch((e) => console.error("공통 활동 원본을 남기지 못했어요", e instanceof Error ? e.message : e));
  const r = await readEvidence(file, { mode, kind: `${t.r.kind} · ${t.a.name}`, context: t.a.description || null, people: peopleAround(t.student, await repo.listStudents({ external: true })) });
  await repo.audit(t.v.accountId, "common.ai_file", `${t.r.ref.kind} ${t.student.pseudonymId}`);
  return r;
}

/** 원본 한 파일 남기기 · 같은 학생에 같은 이름 · 크기 원본이 있으면 건너뜀 */
async function keepOriginal(t: NonNullable<Awaited<ReturnType<typeof activityTarget>>>, file: EvidenceFile) {
  const kept = await repo.listCommonFiles([t.a.id]);
  if (kept.some((f) => f.studentId === t.student.id && f.fileName === file.name && f.size === file.bytes.length && f.filePath)) return;
  await repo.addCommonFile({ activityId: t.a.id, studentId: t.student.id, fileName: file.name, mime: file.mime, size: file.bytes.length, uploaderId: t.v.accountId }, file.bytes);
}

/** 원본만 올리기 (N94): 이미 조각을 만든 학생 — AI로 다시 읽지 않고 원본만 남긴다 (큰 PDF는 브라우저가 나눠 여러 번) */
export async function uploadCommonOriginal(form: FormData): Promise<{ error?: string }> {
  const t = await activityTarget(String(form.get("activityId") ?? ""), String(form.get("studentId") ?? ""));
  if (!t) return { error: NO };
  const file = await takeEvidenceFile(form);
  if (typeof file === "string") return { error: file };
  try {
    await keepOriginal(t, file);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "원본을 올리지 못했어요" };
  }
  await repo.audit(t.v.accountId, "common.original", `${t.r.ref.kind} ${t.student.pseudonymId}`);
  revalidatePath(t.r.backHref.split("?")[0]);
  return {};
}

export type CommonExcelRead =
  | { ok: true; texts: { studentId: string; text: string }[]; problems: { line: number; studentNo: string; name: string; problem: string }[] }
  | { ok: false; error: string };

/**
 * 엑셀로 (N87): 누가기록_양식.xlsx 를 읽어 이 활동 학생과 맞춰 보기만 (저장 안 함, AI 없음).
 * 저장은 학생마다 saveCommonPiece 그대로 — 권한 · 중복 · 길이 검사를 다시 거친다.
 */
export async function readCommonExcel(form: FormData): Promise<CommonExcelRead> {
  const a = await repo.getCommonActivity(String(form.get("activityId") ?? ""));
  const v = a ? await viewerFor(a.scope) : null;
  const r = a && v ? await resolveScope(v, a.scope) : null;
  if (!a || !r) return { ok: false, error: NO };
  const t = await readTemplateFile(form.get("file"), "common");
  if ("error" in t) return { ok: false, error: t.error };
  // 같은 활동에 엑셀을 여러 번(루브릭이 다른 평가 기록) 올려도 된다 · 같은 학생에 같은 글만 막는다
  const done = new Set((await repo.listCommonActivityPieces([a.id])).map((x) => `${x.studentId}|${x.content}`));
  const room = PIECE_MAX - a.name.length - 3;
  const rows = matchImport(t.body, r.students.map((s) => ({ id: s.id, studentNo: s.studentNo, name: s.name })), new Map(), Infinity)
    .map((x) => ({ ...x, problem: x.problem ?? (done.has(`${x.studentId}|${pieceText(a.name, x.text)}`) ? "같은 글이 이미 있어요" : x.text.length > room ? `${room}자까지예요` : null) }));
  const texts = rows.filter((x) => !x.problem).map((x) => ({ studentId: x.studentId!, text: x.text }));
  if (!rows.length) return { ok: false, error: "넣을 글이 없어요 · '누가기록' 칸에 붙여 넣어 주세요" };
  await repo.audit(v!.accountId, "common.excel", `${r.ref.kind} ${a.name} n=${texts.length}`);
  return { ok: true, texts, problems: rows.filter((x) => x.problem).map((x) => ({ line: x.line, studentNo: x.studentNo, name: x.name, problem: x.problem! })) };
}

/** 저장되는 조각 글 그대로 (중복 비교도 이것으로) */
// 분석 글의 줄바꿈(기준 · [잘한 점] · [보완할 점])은 살린다
const pieceText = (name: string, text: string) => withActivity(name, text.replace(/[^\S\n]+/g, " ").replace(/ *\n[\n ]*/g, "\n").trim()).slice(0, PIECE_MAX);

const SaveSchema = z.object({
  activityId: z.string().min(1),
  studentId: z.string().min(1),
  text: z.string().max(8000),
  fileCount: z.number().int().min(0).max(50),
});

/**
 * 만든 요약을 그 학생 조각으로 남긴다 (추가만, C4). 글은 "[활동명] …".
 * 세특 → 과목 공통 활동 메모 · 행발 → 행발 공통 활동 메모 · 자율·자치·진로·동아리 → 누가기록(공통 활동 표시)
 */
export async function saveCommonPiece(input: z.input<typeof SaveSchema>): Promise<{ error?: string }> {
  const p = SaveSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const t = await activityTarget(p.data.activityId, p.data.studentId);
  if (!t) return { error: NO };
  const text = pieceText(t.a.name, p.data.text);
  const done = await repo.listCommonActivityPieces([t.a.id]);
  if (done.some((x) => x.studentId === t.student.id && x.content === text)) return { error: "같은 글이 이미 있어요" };
  if (text.length < PIECE_MIN + t.a.name.length + 3) return { error: "자료에서 글을 찾지 못했어요" };

  const ref = t.r.ref;
  try {
    if (ref.kind === "세특") {
      await repo.addRecordMemo({ scope: commonScope(`세특:${ref.courseId}`), studentId: t.student.id, authorId: t.v.accountId, content: text });
    } else if (ref.kind === "행발") {
      await repo.addRecordMemo({ scope: commonScope("행발"), studentId: t.student.id, authorId: t.v.accountId, content: text });
    } else {
      await repo.addActivityLogs([{
        area: ref.kind, studentId: t.student.id, authorId: t.v.accountId, clubId: ref.kind === "동아리" ? ref.clubId : null,
        date: t.a.date ?? seoulNow().date, content: text, commonActivityId: t.a.id,
      }]);
      revalidatePath("/teacher/logs");
    }
    await repo.addCommonActivityPiece({ activityId: t.a.id, studentId: t.student.id, authorId: t.v.accountId, content: text, fileCount: p.data.fileCount });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "남기지 못했어요" };
  }
  await repo.audit(t.v.accountId, "common.piece", `${ref.kind} ${t.student.pseudonymId}`);
  revalidatePath("/teacher/pieces");
  return {};
}
