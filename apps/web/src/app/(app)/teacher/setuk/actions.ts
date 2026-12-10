"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkLength, neisMax, resolveLength, UNIT_LABEL } from "@/lib/domain/length";
import { gateBand, type GateResult } from "@/lib/domain/length-gate";
import { studentsInCourse } from "@/lib/domain/setuk";
import { repo } from "@/lib/server/repo";
import { styleTone } from "@/lib/domain/writing-style";
import { requireCan } from "@/lib/server/viewer";
import { writeRecord } from "@/lib/server/ai/write-record";
import { findIdentity, latestMemoByStudent, scrubIdentity, type AiDraftResult } from "@/lib/domain/writing";
import { forbiddenBlock } from "@/lib/domain/forbidden";
import { readEvidence, type EvidenceResult } from "@/lib/server/ai/read-evidence";
import { fitRecord, fixRecord, joinPieceSentences, mergeRecord, pieceSentence, revisePart, reviseRecord, tagCompetency, variantsRecord } from "@/lib/server/ai/merge-record";
import { SENTENCE_MAX, sentenceScope, sentencesToJoin, type PieceSentence } from "@/lib/domain/piece-sentence";
import { spliceRange, splitLocked } from "@/lib/domain/confirmed-lock";
import { measure } from "@/lib/domain/length";
import type { AiFixResult, VariantsActionResult } from "@/lib/domain/variants";
import { listMemosWithPieces, memoPieces } from "@/lib/server/merge-pieces";
import { lessonBackgroundFor } from "@/lib/server/lessons";
import { lessonScope } from "@/lib/domain/lesson-plan";
import { cleanActivity, withActivity } from "@/lib/domain/activity-name";
import { fitRange, PIECE_MAX, PIECE_MIN, PIECE_SOURCES, pieceScopeOf, type MergePiece, type PieceKind } from "@/lib/domain/merge";
import type { TaggedSentence } from "@/lib/domain/competency";
import { peopleAround, takeEvidenceFile } from "@/lib/server/evidence-upload";
import { fixTranscript, readTranscript, type FixResult } from "@/lib/server/transcript";
import { latestByStudent } from "@/lib/domain/setuk";
import { setukScope } from "@/lib/domain/common-activity";
import { schoolYear } from "@/lib/domain/curriculum";
import { isLevel, levelIn, levelPrompt, type Level } from "@/lib/domain/achievement";
import type { ClassCheckView } from "@/lib/domain/class-check";
import { buildClassView, classAudit } from "@/lib/server/class-check";
import { classProv, confirmAudit, piecesPool, provForSave, saveOriginal } from "@/lib/server/provenance";
import { sourceKey } from "@/lib/domain/provenance";
import { parseKeywordMemo } from "@/lib/domain/writing";
import type { WriteOutcome } from "@/lib/domain/class-write";
import { aiFailed, runClassWrite } from "@/lib/server/class-write";
import { aiEnabled } from "@/lib/server/ai/claude";
import { maskIdentity } from "@/lib/domain/program";
import { polishLog } from "@/lib/server/ai/teacher-ai";

/** needReason (N38): 적게 고친 채 확정 — 까닭을 받아 다시 확정 (n: 몇 번째 응답인지) */
export type SetukState = { error?: string; saved?: "draft" | "confirmed"; at?: string; needReason?: { ratio: number; nosource: number; n: number } };

const Schema = z.object({
  courseId: z.string().min(1),
  studentId: z.string().min(1),
  content: z.string().max(5000, "너무 길어요"),
  lengthUnit: z.enum(["bytes", "chars"]),
  lengthMax: z.coerce.number().int().min(1, "최대 분량을 넣어 주세요"),
  intent: z.enum(["draft", "confirmed"]),
});

/** 세특 저장: 임시 저장(draft) 또는 확정. 언제나 새 버전으로 추가한다 (C4) */
export async function saveSetuk(_: SetukState, form: FormData): Promise<SetukState> {
  const v = await requireCan("setuk.write");
  const p = Schema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const { courseId, studentId, intent } = p.data;
  const content = p.data.content.replace(/\r\n/g, "\n").trim();

  // 내게 배정된 과목이고, 내가 맡은 반 학생인지 서버에서 다시 확인한다
  const [course, mine, student, roster] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getStudent(studentId), repo.getCourseRosters(v.accountId, courseId)]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment || !student || !studentsInCourse([student], course, assignment, roster).length) {
    return { error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  }

  const range = resolveLength("세특", { unit: p.data.lengthUnit, max: p.data.lengthMax });
  if (intent === "confirmed") {
    if (!content) return { error: "빈 내용은 확정할 수 없어요" };
    const c = checkLength(content, range);
    // 분량 초과는 교사가 확인(allowOver)하면 확정한다
    if (c.reason === "too_long" && form.get("allowOver") !== "on") return { error: `${range.max.toLocaleString()}${UNIT_LABEL[range.unit]}를 넘었어요 (지금 ${c.value.toLocaleString()}). 이대로 확정하려면 분량 초과 확인에 체크해 주세요` };
    if (c.reason === "too_long") await repo.audit(v.accountId, "setuk.over_length", `${c.value}/${range.max}`);
    if (findIdentity(content, student).length) return { error: "이름·학번이 들어 있어 확정할 수 없어요" };
    const banned = forbiddenBlock(content);
    if (banned) return { error: banned };
  }

  // N38: AI 원안이 있으면 서버가 문장 근거 · 수정 비율을 다시 계산 (화면 값을 믿지 않음). 적게 고쳤는데 까닭이 없으면 확인 창
  const pv = await provForSave({ aiOriginalId: String(form.get("aiOriginalId") ?? "") || null, pins: form.get("pins"), content, studentId, confirm: intent === "confirmed", reason: String(form.get("lowEditReason") ?? "") });
  if (pv.needReason) return { needReason: { ratio: pv.ratio ?? 0, nosource: pv.nosource, n: Date.now() } };

  const r = await repo.addSetuk({ courseId, studentId, authorId: v.accountId, content, unit: range.unit, max: range.max, status: intent, ...pv.prov });
  // 감사 로그에는 이름 대신 가명ID
  await repo.audit(v.accountId, intent === "confirmed" ? "setuk.confirm" : "setuk.save", `${course.subject} ${student.pseudonymId}`);
  // 수정 비율은 숫자만 (글 · 까닭 · 이름 · 학번 없음)
  if (intent === "confirmed" && pv.ratio != null) await repo.audit(v.accountId, "record.confirm", confirmAudit("setuk", r.id, pv));
  revalidatePath("/teacher/setuk/compose");
  return { saved: intent, at: r.createdAt };
}

const AiSchema = z.object({
  courseId: z.string().min(1),
  studentId: z.string().min(1),
  memo: z.string().max(6000, "메모·자료는 6000자까지예요"),
  /** 활동명 (N27): 초안을 "활동명에서 …"로 */
  activity: z.string().max(60).optional().default(""),
  unit: z.enum(["bytes", "chars"]),
  max: z.number().int().min(1),
  /** 성취수준 (N35 ③): 말투만 바꾼다 */
  level: z.string().nullish(),
});

/**
 * "AI 초안": 관찰 메모(+ 이 과목에서 전에 남긴 메모) + 희망 진로 → NEIS 어미 세특 초안.
 * 결과는 편집기에 채우기만 한다. 저장·확정은 교사가 기존 버튼으로 한다.
 */
export async function aiSetukDraft(input: z.input<typeof AiSchema>): Promise<AiDraftResult> {
  const v = await requireCan("setuk.write");
  const p = AiSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const { courseId, studentId, unit, max } = p.data;
  const [course, mine, student, roster] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getStudent(studentId), repo.getCourseRosters(v.accountId, courseId)]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment || !student || !studentsInCourse([student], course, assignment, roster).length) {
    return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  }

  // 이 과목 관찰 메모는 추가만 한다. 전에 남긴 메모는 누가기록처럼 근거로 같이 보낸다
  const scope = `세특:${courseId}`;
  const memos = await repo.listRecordMemos(scope, [studentId]);
  const memo = p.data.memo.trim();
  const prev = latestMemoByStudent(memos).get(studentId);
  const saved = memo && memo !== prev?.content ? await repo.addRecordMemo({ scope, studentId, authorId: v.accountId, content: memo }) : prev?.content === memo ? prev : undefined;
  const notes = memos.filter((m) => m.content !== memo).map((m) => ({ date: m.createdAt.slice(0, 10), content: m.content, key: sourceKey({ type: "piece", ref: m.id }) }));

  const range = resolveLength("세특", { unit, max });
  const r = await writeRecord({ kind: "세특", student, context: course.subject, memo, memoKey: saved ? sourceKey({ type: "piece", ref: saved.id }) : undefined, logs: notes, range, activity: p.data.activity, tone: await toneFor(p.data.level), level: await levelFor(p.data.level) });
  await repo.audit(v.accountId, "setuk.ai_draft", `${course.subject} ${student.pseudonymId}`);
  if (!r.text) return { ok: false, error: r.notice ?? "초안을 만들지 못했어요. 직접 써 주세요" };
  // AI 원안 (N38): 고칠 수 없게 남기고 문장 근거를 붙인다
  const pool = piecesPool(memoPieces(await listMemosWithPieces(scope, [studentId])), course.subject);
  const o = await saveOriginal({ kind: parseKeywordMemo(memo) ? "setuk_keyword" : "setuk_memo", studentId, scope: courseId, text: r.text, aiSentences: r.sentences, pool, model: r.sample ? "sample" : "write" });
  return { ok: true, text: r.text, sample: r.sample, notice: r.notice, ...(o ?? {}) };
}

// ---------- 조각 모으기 · 자료 (Figma N22 → N32) ----------

/** ① 활동 자료 → 활동 요약 1~2문장 (조각 후보, 저장하지 않음). 큰 PDF는 화면이 쪽을 나눠 여러 번 부른다 */
export async function summarizeSetukFile(form: FormData): Promise<EvidenceResult> {
  const t = await setukTarget(String(form.get("courseId") ?? ""), String(form.get("studentId") ?? ""));
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const file = await takeEvidenceFile(form);
  if (typeof file === "string") return { ok: false, error: file };
  const r = await readEvidence(file, { mode: "log", kind: `${t.course.subject} 교과 세특`, people: peopleAround(t.student, await repo.listStudents({ external: true })) });
  await repo.audit(t.v.accountId, "setuk.ai_piece_file", `${t.course.subject} ${t.student.pseudonymId}`);
  return r;
}

/** 조각 모으기 자료 (N60): 고른 학생 모두에게 같은 요약이 들어가므로 이 과목 학생 이름 · 학번을 모두 가린다. 저장하지 않음 */
export async function readSetukCollectFile(form: FormData): Promise<EvidenceResult> {
  const v = await requireCan("setuk.write");
  const courseId = String(form.get("courseId") ?? "");
  const [course, mine, roster, all] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getCourseRosters(v.accountId, courseId), repo.listStudents({ external: true })]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 쓸 수 있어요" };
  const file = await takeEvidenceFile(form);
  if (typeof file === "string") return { ok: false, error: file };
  const people = studentsInCourse(all, course, assignment, roster).map((s) => ({ name: s.name, studentNo: s.studentNo }));
  const r = await readEvidence(file, { mode: "log", kind: `${course.subject} 교과 세특`, people });
  await repo.audit(v.accountId, "setuk.ai_piece_file", `${course.subject} 조각 모으기`);
  return r;
}

// ---------- 합치기 · 맞추기 · 역량 보기 (Figma N11) ----------

const MergeSchema = z.object({
  pieces: z.array(z.object({ id: z.string(), source: z.enum(PIECE_SOURCES), date: z.string().nullable(), text: z.string().max(6000), weight: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional() })).min(1, "합칠 조각을 골라 주세요").max(80),
  unit: z.enum(["bytes", "chars"]),
  max: z.number().int().min(1),
  level: z.string().nullish(),
  /** 메모 모아 쓰기 (N41): 교사가 정한 순서 그대로 */
  keepOrder: z.boolean().optional(),
  /** 분량 게이트 오차 (N49) — 목표(max) ± tol */
  tol: z.number().int().min(0).max(300).optional(),
  /** 지금 글에 더하기 (N49b): 지금 글(id "body")은 그대로 두고 고른 메모로 이어 쓴다 */
  append: z.boolean().optional(),
  /** 내 스타일 (N58): 이 교사의 세특 프롬프트 · 레퍼런스를 붙인다 */
  style: z.boolean().optional(),
});
/** 더하기면 지금 글 (없으면 새로 쓰기) */
const keepText = (d: { append?: boolean; pieces: { id: string; text: string }[] }) => (d.append ? d.pieces.find((x) => x.id === "body")?.text.trim() || undefined : undefined);
const FitSchema = z.object({ text: z.string().min(1, "본문이 비어 있어요").max(6000), unit: z.enum(["bytes", "chars"]), max: z.number().int().min(1), tol: z.number().int().min(0).max(300).optional() });
/** 수정 요청 (N49): 교사가 AI 글에 보낸 한두 줄 */
const ReviseSchema = FitSchema.extend({
  request: z.string().trim().max(300, "요청은 300자까지예요"),
  /** 고른 부분만 (글 모아 보기 드래그): text 안의 [start, end) */
  part: z.object({ start: z.number().int().min(0), end: z.number().int().min(1) }).optional(),
}).refine((d) => d.part || d.request, { message: "고칠 점을 적어 주세요" });
/** 조각별 쓰기 분량 (목표 ± 오차 · 내 스타일) */
const PieceFitSchema = z.object({ unit: z.enum(["bytes", "chars"]), max: z.number().int().min(1), tol: z.number().int().min(0).max(300).optional(), style: z.boolean().optional(), level: z.string().nullish() });
const setukGate = (d: { unit: "bytes" | "chars"; max: number; tol?: number }) => gateBand({ unit: d.unit, target: d.max, tol: d.tol, limit: neisMax("세특", d.unit) });
const toDraft = (r: { text: string; sample: boolean; notice?: string; gate?: GateResult }): AiDraftResult =>
  r.text ? { ok: true, text: r.text, sample: r.sample, notice: r.notice, gate: r.gate } : { ok: false, error: r.notice ?? "만들지 못했어요. 직접 고쳐 주세요" };

/** 확정 글 잠금: 이 학생 이 과목의 마지막 확정본 (서버가 다시 읽음) */
async function confirmedSetukRec(courseId: string, studentId: string): Promise<{ content: string; createdAt: string } | null> {
  const rs = (await repo.listSetukForStudent(studentId, [courseId])).filter((r) => r.courseId === courseId && r.status === "confirmed");
  return rs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}
async function confirmedSetuk(courseId: string, studentId: string): Promise<string | null> {
  return (await confirmedSetukRec(courseId, studentId))?.content ?? null;
}

/** 내 담당 과목·반 학생인지 서버에서 다시 확인 */
async function setukTarget(courseId: string, studentId: string) {
  const v = await requireCan("setuk.write");
  const [course, mine, student, roster] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getStudent(studentId), repo.getCourseRosters(v.accountId, courseId)]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment || !student || !studentsInCourse([student], course, assignment, roster).length) return null;
  return { v, course, student };
}

/** 합칠 조각: 이 과목에 남긴 관찰 메모 + 조각 칸 메모 (새 것부터) */
export async function listSetukPieces(input: { courseId: string; studentId: string }): Promise<MergePiece[]> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return [];
  return memoPieces(await listMemosWithPieces(`세특:${input.courseId}`, [input.studentId]), t.v.accountId);
}

/** 조각 칸 (Figma N19 · N32): 수업 중 본 것(메모) 또는 자료 요약을 한 조각으로 남긴다 (추가만, C4) */
export async function addSetukPiece(input: { courseId: string; studentId: string; text: string; activity: string; kind?: PieceKind }): Promise<{ error?: string }> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  // 보관함에서 넣은 조각(N35)은 활동명 없이 문장 그대로
  const lib = input.kind === "library";
  if (!lib && !cleanActivity(input.activity)) return { error: "활동명을 적어 주세요" };
  const text = lib ? scrubIdentity(String(input.text ?? ""), t.student).text : withActivity(input.activity, String(input.text ?? ""));
  if (text.length < PIECE_MIN || text.length > PIECE_MAX) return { error: `조각은 ${PIECE_MIN}~${PIECE_MAX.toLocaleString()}자로 써 주세요` };
  await repo.addRecordMemo({ scope: pieceScopeOf(`세특:${input.courseId}`, input.kind === "file" ? "file" : lib ? "library" : "memo"), studentId: t.student.id, authorId: t.v.accountId, content: text });
  await repo.audit(t.v.accountId, "record.piece", `세특 ${t.course.subject} ${t.student.pseudonymId}`);
  revalidatePath("/teacher/pieces");
  return {};
}

/**
 * 조각 모으기 (Figma N52 a): 고른 학생 모두에게 같은 조각을 남긴다 (추가만, C4).
 * 학생마다 따로 권한을 본다 — 내 과목·반이 아닌 학생이 섞이면 아무것도 남기지 않는다.
 */
export async function addSetukPieces(input: { courseId: string; studentIds: string[]; text: string; activity: string; kind?: "memo" | "file" }): Promise<{ added?: number; error?: string }> {
  const ids = [...new Set(input.studentIds ?? [])];
  if (!ids.length) return { error: "받는 학생을 골라 주세요" };
  if (ids.length > 60) return { error: "한 번에 60명까지 남길 수 있어요" };
  if (!cleanActivity(input.activity)) return { error: "활동명을 적어 주세요" };
  const targets = await Promise.all(ids.map((id) => setukTarget(input.courseId, id)));
  if (targets.some((t) => !t)) return { error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  let added = 0;
  for (const t of targets) {
    const text = withActivity(input.activity, scrubIdentity(String(input.text ?? ""), t!.student).text);
    if (text.length < PIECE_MIN || text.length > PIECE_MAX) return { error: `조각은 ${PIECE_MIN}~${PIECE_MAX.toLocaleString()}자로 써 주세요`, added };
    await repo.addRecordMemo({ scope: pieceScopeOf(`세특:${input.courseId}`, input.kind === "file" ? "file" : "memo"), studentId: t!.student.id, authorId: t!.v.accountId, content: text });
    added++;
  }
  await repo.audit(targets[0]!.v.accountId, "record.piece", `세특 ${targets[0]!.course.subject} ${added}명`);
  revalidatePath("/teacher/setuk/collect");
  return { added };
}

/** 조각 모으기 "AI 다듬기" (N52 a · N32): 메모 → 짧은 관찰 문장. 저장하지 않는다. 이 과목 학생 이름·학번은 가린 뒤 보낸다 */
export async function polishSetukMemo(input: { courseId: string; text: string }): Promise<{ ok: true; text: string; label: "AI" | "자동"; notice?: string } | { ok: false; error: string }> {
  const v = await requireCan("setuk.write");
  const text = String(input.text ?? "").trim();
  if (text.length < 2) return { ok: false, error: "메모를 먼저 적어 주세요" };
  if (text.length > 1000) return { ok: false, error: "1000자까지 다듬을 수 있어요" };
  const [course, mine, all, roster] = await Promise.all([repo.getCourse(input.courseId), repo.listTeacherCourses(v.accountId), repo.listStudents({ external: true }), repo.getCourseRosters(v.accountId, input.courseId)]);
  const assignment = mine.find((a) => a.courseId === input.courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 쓸 수 있어요" };
  const masked = maskIdentity(text, studentsInCourse(all, course, assignment, roster));
  const r = await polishLog(masked, `교과 세특 · ${course.subject}`);
  if (r.label === "AI") await repo.audit(v.accountId, "logs.ai.polish", "세특");
  if (!r.data) return { ok: false, error: "다듬을 내용을 찾지 못했어요. 직접 써 주세요" };
  return { ok: true, text: r.data, label: r.label, notice: r.error ? `AI 대신 규칙으로 다듬었어요 (${r.error})` : masked !== text ? "이름·학번은 가린 뒤 다듬었어요" : undefined };
}

export async function mergeSetuk(input: { courseId: string; studentId: string } & z.input<typeof MergeSchema>): Promise<AiDraftResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = MergeSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const range = fitRange(resolveLength("세특", { unit: p.data.unit, max: p.data.max }));
  // 확정 글 잠금: 지금 글이 확정본 + 더한 글이면 확정본은 그대로 두고(keep) 더한 글은 꼭 넣을 조각으로
  const body = p.data.pieces.find((x) => x.id === "body");
  const lock = body ? splitLocked(body.text, await confirmedSetuk(input.courseId, input.studentId)) : null;
  if (lock && !p.data.append) p.data.pieces = p.data.pieces.map((x) => (x.id === "body" ? { ...x, id: "body-tail", source: "메모" as const, weight: 3 as const, text: lock.tail } : x));
  const keep = lock && !p.data.append ? lock.keep : keepText(p.data);
  // 차시 메모(N43)가 있으면 그 차시 활동 내용을 배경으로 (학생 행동 아님)
  const lessonMemos = p.data.pieces.some((x) => x.source === "차시") ? await repo.listRecordMemos(lessonScope(`세특:${input.courseId}`), [t.student.id]) : [];
  const background = await lessonBackgroundFor(lessonMemos.map((m) => m.lessonItemId), p.data.pieces.filter((x) => x.source === "차시").map((x) => x.text), t.student);
  const r = await mergeRecord({ kind: "세특", context: t.course.subject, student: t.student, pieces: p.data.pieces, range, tone: (await toneFor(p.data.level)) + (p.data.style ? styleTone(await repo.getWritingStyle(t.v.accountId, "세특")) : ""), level: await levelFor(p.data.level), keepOrder: p.data.keepOrder, background, gate: setukGate(p.data), limit: neisMax("세특", p.data.unit), keep });
  await repo.audit(t.v.accountId, "setuk.ai_merge", `${t.course.subject} ${t.student.pseudonymId} ${p.data.pieces.length}조각`);
  if (!r.text) return toDraft(r);
  // AI 원안 (N38): 근거 표는 서버가 다시 읽은 조각으로 (지금 본문 조각은 교사 글)
  const pool = piecesPool(memoPieces(await listMemosWithPieces(`세특:${input.courseId}`, [t.student.id])), t.course.subject);
  const o = await saveOriginal({ kind: "setuk_merge", studentId: t.student.id, scope: t.course.id, text: r.text, aiSentences: r.sentences, pool, model: r.sample ? "sample" : "write", ownKeys: ["body"] });
  const d = toDraft(r);
  return d.ok && o ? { ...d, ...o } : d;
}

export async function fitSetuk(input: { courseId: string; studentId: string } & z.input<typeof FitSchema>): Promise<AiDraftResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = FitSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const range = fitRange(resolveLength("세특", { unit: p.data.unit, max: p.data.max }));
  const evidence = (await listSetukPieces(input)).map((x) => x.text);
  const lock = splitLocked(p.data.text, await confirmedSetuk(input.courseId, input.studentId));
  const r = await fitRecord({ kind: "세특", context: t.course.subject, student: t.student, text: lock ? lock.tail : p.data.text, keep: lock?.keep, range, gate: setukGate(p.data), limit: neisMax("세특", p.data.unit), evidence: [p.data.text, ...evidence] });
  await repo.audit(t.v.accountId, "setuk.ai_fit", `${t.course.subject} ${t.student.pseudonymId}`);
  return toDraft(r);
}

/** 수정 요청 (N49): AI 글을 교사 요청대로 다시 쓴 제안 → 분량 게이트 (저장하지 않음 — 교사가 "이걸로 바꾸기") */
export async function reviseSetuk(input: { courseId: string; studentId: string } & z.input<typeof ReviseSchema>): Promise<AiDraftResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = ReviseSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  const evidence = (await listSetukPieces(input)).map((x) => x.text);
  const lock = splitLocked(p.data.text, await confirmedSetuk(input.courseId, input.studentId));
  if (p.data.part) {
    const { start, end } = p.data.part;
    if (lock && start < p.data.text.indexOf(lock.keep) + lock.keep.length) return { ok: false, error: "확정한 앞부분은 AI가 고치지 않아요 · 뒤에 더한 글에서 골라 주세요" };
    const r = await revisePart({ kind: "세특", context: t.course.subject, student: t.student, before: p.data.text.slice(0, start), part: p.data.text.slice(start, end), after: p.data.text.slice(end), request: p.data.request, evidence });
    await repo.audit(t.v.accountId, "setuk.ai_revise_part", `${t.course.subject} ${t.student.pseudonymId}`);
    const text = r.text ? spliceRange(p.data.text, start, end, r.text) : null;
    return text ? { ok: true, text, sample: false } : { ok: false, error: r.notice ?? "고치지 못했어요 · 다시 골라 주세요" };
  }
  const r = await reviseRecord({ kind: "세특", context: t.course.subject, student: t.student, text: lock ? lock.tail : p.data.text, keep: lock?.keep, request: p.data.request, evidence, gate: setukGate(p.data), limit: neisMax("세특", p.data.unit) });
  // 감사 기록: 요청 글은 남기지 않는다 (이름이 들어 있을 수 있음)
  await repo.audit(t.v.accountId, "setuk.ai_revise", `${t.course.subject} ${t.student.pseudonymId}`);
  return toDraft(r);
}

// ---------- AI로 고치기 · 다른 버전 (Figma N34) ----------

const LenSchema = z.object({ text: z.string().min(1, "본문이 비어 있어요").max(6000), unit: z.enum(["bytes", "chars"]), max: z.number().int().min(1) });
/** N41: 화면 자동 검사와 같은 "근거보다 높은 평가" 행을 같이 고친다 (근거 글은 검사에만 — AI에는 걸린 말만 간다) */
const FixSchema = LenSchema.extend({ praise: z.object({ level: z.string().nullable(), evidence: z.string().max(40000) }).optional() });
const VarSchema = LenSchema.extend({ mode: z.enum(["keep", "fresh"]) });

/** AI로 고치기: 자동 검사에 걸린 곳만 고친 글 (저장하지 않음 — 교사가 "본문에 넣기") */
export async function aiFixSetuk(input: { courseId: string; studentId: string; batch?: boolean } & z.input<typeof FixSchema>): Promise<AiFixResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = FixSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  if (splitLocked(p.data.text, await confirmedSetuk(input.courseId, input.studentId))) return { ok: false, error: "확정한 글 뒤에 더한 글이 있어요 · 확정한 앞부분은 AI가 고치지 않아요. 맞추기나 수정 요청을 써 주세요" };
  const range = resolveLength("세특", { unit: p.data.unit, max: p.data.max });
  const praise = p.data.praise ? { level: isLevel(p.data.praise.level) ? p.data.praise.level : null, evidence: p.data.praise.evidence } : undefined;
  const r = await fixRecord({ kind: "세특", context: t.course.subject, student: t.student, text: p.data.text, range, praise });
  await repo.audit(t.v.accountId, "setuk.ai_fix", `${t.course.subject} ${t.student.pseudonymId}${input.batch ? " class" : ""}`);
  return { ok: true, text: r.text, changes: r.changes, label: r.label, bytes: measure(r.text, range.unit), notice: r.notice };
}

/** 다른 버전 3개 (저장하지 않음 — 교사가 "이걸로 바꾸기") */
export async function variantsSetuk(input: { courseId: string; studentId: string } & z.input<typeof VarSchema>): Promise<VariantsActionResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = VarSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  if (splitLocked(p.data.text, await confirmedSetuk(input.courseId, input.studentId))) return { ok: false, error: "확정한 글 뒤에 더한 글이 있어요 · 확정한 앞부분은 AI가 고치지 않아요. 맞추기나 수정 요청을 써 주세요" };
  const range = fitRange(resolveLength("세특", { unit: p.data.unit, max: p.data.max }));
  const r = await variantsRecord({ kind: "세특", context: t.course.subject, student: t.student, text: p.data.text, mode: p.data.mode, range });
  await repo.audit(t.v.accountId, "setuk.ai_variants", `${t.course.subject} ${t.student.pseudonymId} ${p.data.mode}`);
  if (!r.versions.length) return { ok: false, error: r.notice ?? "버전을 만들지 못했어요. 다시 만들어 주세요" };
  return { ok: true, ...r };
}

export async function tagSetuk(input: { courseId: string; studentId: string; text: string; force?: boolean }): Promise<{ tags: TaggedSentence[]; label: "AI" | "자동"; savedAt?: string; cached?: boolean } | { error: string }> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { error: "내 담당 과목·반 학생만 볼 수 있어요" };
  return tagCompetency(String(input.text ?? "").slice(0, 6000), t.student, { force: !!input.force });
}

// ---------- 반 전체 검사 · 성취수준 (Figma N35 ①·③) ----------

/** 반 전체 검사: 이 분반 학생들의 최신 세특을 규칙으로만 (AI 없음). 확정 학생은 locked — AI 고치기에서 뺀다 */
export async function classCheckSetuk(input: { courseId: string; section?: string | null }): Promise<ClassCheckView> {
  const v = await requireCan("setuk.write");
  const courseId = String(input?.courseId ?? "");
  const section = input?.section ? String(input.section) : null;
  const [course, mine, roster, all] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getCourseRosters(v.accountId, courseId), repo.listStudents({ external: true })]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 검사할 수 있어요" };
  const students = studentsInCourse(all, course, assignment, roster, section);
  const latest = latestByStudent(await repo.listSetuk(courseId));
  // N38: 근거 없는 문장 · 수정 비율 (AI 원안이 있는 학생만)
  const [originals, settings] = await Promise.all([repo.listAiOriginals([...latest.values()].map((r) => r.aiOriginalId ?? "").filter(Boolean)), repo.getProvenanceSettings()]);
  const origOf = new Map(originals.map((o) => [o.id, o]));
  // 공통 활동(N26) 글은 모두에게 같은 문장이 들어가는 게 정상 — 비슷한 문장에서 뺀다
  const scope = setukScope(courseId, section);
  const common = await repo.listCommonActivities(scope);
  const commonPieces = common.length ? await repo.listCommonActivityPieces(common.map((a) => a.id)) : [];
  const ignore = [...common.map((a) => a.description), ...commonPieces.map((p) => p.content)].filter((t) => t.trim());
  const sec = section ? `&section=${encodeURIComponent(section)}` : "";
  const view = buildClassView(students.map((s) => {
    const r = latest.get(s.id);
    const o = r?.aiOriginalId ? origOf.get(r.aiOriginalId) : undefined;
    const text = r?.content ?? "";
    return {
      id: s.id, student: s, text, context: course.subject, locked: r?.status === "confirmed",
      ...classProv(o, r, text, settings),
      range: resolveLength("세특", { unit: r?.unit ?? "bytes", max: r?.max }),
      href: `/teacher/setuk/compose?course=${course.id}${sec}&student=${s.id}&check=1`,
    };
  }), ignore);
  await repo.audit(v.accountId, "setuk.class_check", classAudit(`${course.subject}${section ? ` ${section}` : ""}`, view));
  return view;
}

const LevelSchema = z.object({
  courseId: z.string().min(1),
  items: z.array(z.object({ studentId: z.string().min(1), level: z.string().nullable() })).min(1).max(200),
});

/** 성취수준 정하기 (한 명 · 여러 명 · 되돌리기). 내 담당 과목·반 학생만. 감사 로그에는 학생 식별자 없이 명수·수준만 */
export async function setLevels(input: z.input<typeof LevelSchema>): Promise<{ ok: true; levels: Record<string, Level | null> } | { ok: false; error: string }> {
  const v = await requireCan("setuk.write");
  const p = LevelSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "학생과 수준을 골라 주세요" };
  const [course, mine, roster, all, scale] = await Promise.all([repo.getCourse(p.data.courseId), repo.listTeacherCourses(v.accountId), repo.getCourseRosters(v.accountId, p.data.courseId), repo.listStudents({ external: true }), repo.getAchievementScale()]);
  const assignment = mine.find((a) => a.courseId === p.data.courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 정할 수 있어요" };
  const allowed = new Set(studentsInCourse(all, course, assignment, roster).map((s) => s.id));
  if (p.data.items.some((x) => !allowed.has(x.studentId))) return { ok: false, error: "내 담당 과목·반 학생만 정할 수 있어요" };
  if (p.data.items.some((x) => x.level !== null && !levelIn(scale, x.level))) return { ok: false, error: "학교 설정에 없는 수준이에요" };
  const items = p.data.items.map((x) => ({ studentId: x.studentId, level: x.level as Level | null }));
  try {
    await repo.setLevels({ courseId: course.id, year: schoolYear(), semester: course.semester }, items, v.accountId);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "저장하지 못했어요" };
  }
  const lv = [...new Set(items.map((x) => x.level ?? "—"))].join("·");
  await repo.audit(v.accountId, "setuk.level", `${course.subject} ${items.length}명 ${lv}`);
  revalidatePath("/teacher/setuk");
  return { ok: true, levels: Object.fromEntries(items.map((x) => [x.studentId, x.level])) };
}

/** 성취수준 말투 한 줄 (학교 설정 단계에 있는 수준만) */
/** 고른 성취수준 (학교 설정 단계에 있는 것만, 없으면 null — N41 과장 막기) */
async function levelFor(level: unknown): Promise<Level | null> {
  if (!level) return null;
  const scale = await repo.getAchievementScale();
  return levelIn(scale, level) ? level : null;
}

async function toneFor(level: unknown): Promise<string> {
  if (!level) return "";
  const scale = await repo.getAchievementScale();
  return levelIn(scale, level) ? levelPrompt(level) : "";
}

// ---------- 반 전체 글 쓰기 (Figma N42 ①) ----------

const ClassWriteSchema = z.object({
  courseId: z.string().min(1),
  studentId: z.string().min(1),
  runId: z.string().uuid(),
  /** 목표 분량 (바이트) — 나이스 한도를 넘을 수 없다 */
  target: z.number().int().min(100).max(5000),
  rewrite: z.boolean(),
});

/**
 * 반 전체 글 쓰기: 학생 한 명 = 요청 하나 (화면이 3명씩 동시에 부른다 — /teacher/class-write).
 * N41 메모 모아 쓰기와 같은 길(메모 모두 · 보통 중요도 · 과장 막기 · 성취수준 말투)로 쓰고 임시 저장 + AI 원안. 확정하지 않는다.
 */
export async function classWriteSetuk(input: z.input<typeof ClassWriteSchema>): Promise<WriteOutcome> {
  const p = ClassWriteSchema.safeParse(input);
  if (!p.success) return { status: "failed", error: "입력을 확인해 주세요" };
  const { courseId, studentId, runId, target, rewrite } = p.data;
  const t = await setukTarget(courseId, studentId);
  if (!t) return { status: "failed", error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  return runClassWrite({
    lockScope: `setuk:${courseId}`, studentId, runId,
    write: async (): Promise<WriteOutcome> => {
      const cur = latestByStudent((await repo.listSetuk(courseId)).filter((r) => r.studentId === studentId)).get(studentId);
      if (cur?.status === "confirmed") return { status: "locked" };
      const scope = `세특:${courseId}`;
      const pieces = memoPieces(await listMemosWithPieces(scope, [studentId]));
      if (!pieces.length) return { status: "skipped", reason: "no_memo" };
      if (cur?.content.trim() && !rewrite) return { status: "skipped", reason: "has_text" };
      const levelMap = await repo.listLevels({ courseId, year: schoolYear(), semester: t.course.semester }, [studentId]).catch(() => ({} as Record<string, Level>));
      const level = await levelFor(levelMap[studentId] ?? null);
      const range = fitRange(resolveLength("세특", { unit: "bytes", max: target }));
      const r = await mergeRecord({ kind: "세특", context: t.course.subject, student: t.student, pieces, range, tone: await toneFor(level), level });
      await repo.audit(t.v.accountId, "setuk.ai_merge", `${t.course.subject} ${t.student.pseudonymId} ${pieces.length}조각 class`);
      const fail = aiFailed(r, aiEnabled());
      if (fail) return fail;
      const o = await saveOriginal({ kind: "setuk_merge", studentId, scope: courseId, text: r.text, aiSentences: r.sentences, pool: piecesPool(pieces, t.course.subject), model: r.sample ? "sample" : "write" });
      const pv = await provForSave({ aiOriginalId: o?.original.id ?? null, pins: [], content: r.text, studentId, confirm: false, reason: "" });
      const max = resolveLength("세특", { unit: "bytes" }).max;
      const rec = await repo.addSetuk({ courseId, studentId, authorId: t.v.accountId, content: r.text, unit: "bytes", max, status: "draft", ...pv.prov });
      await repo.audit(t.v.accountId, "setuk.save", `${t.course.subject} ${t.student.pseudonymId} class`);
      return { status: "done", bytes: measure(r.text, "bytes"), max, versionId: rec.id, sample: r.sample };
    },
  });
}

/** 발표 녹음 (N73): 이 기기에서 받아쓴 글 → 활동 요약 (이 과목 학생 이름 · 학번 가림, 저장 안 함) */
export async function readSetukTranscript(input: { courseId: string; text: string }): Promise<EvidenceResult> {
  const v = await requireCan("setuk.write");
  const courseId = String(input.courseId ?? "");
  const [course, mine, roster, all] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getCourseRosters(v.accountId, courseId), repo.listStudents({ external: true })]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 쓸 수 있어요" };
  const people = studentsInCourse(all, course, assignment, roster).map((s) => ({ name: s.name, studentNo: s.studentNo }));
  const r = await readTranscript(input.text, { kind: `${course.subject} 교과 세특`, people });
  await repo.audit(v.accountId, "setuk.ai_piece_voice", `${course.subject} 조각 모으기`);
  return r;
}

/** 발표 녹음 오타 고치기 (724:1882): 과목 · 활동명을 맥락으로 잘못 들은 낱말만 (이 과목 학생 이름 · 학번 가림, 저장 안 함) */
export async function fixSetukTranscript(input: { courseId: string; text: string; activity?: string }): Promise<FixResult> {
  const v = await requireCan("setuk.write");
  const courseId = String(input.courseId ?? "");
  const [course, mine, roster, all] = await Promise.all([repo.getCourse(courseId), repo.listTeacherCourses(v.accountId), repo.getCourseRosters(v.accountId, courseId), repo.listStudents({ external: true })]);
  const assignment = mine.find((a) => a.courseId === courseId);
  if (!course || !assignment) return { ok: false, error: "내 담당 과목만 쓸 수 있어요" };
  const people = studentsInCourse(all, course, assignment, roster).map((s) => ({ name: s.name, studentNo: s.studentNo }));
  const r = await fixTranscript(input.text, { kind: course.subject, activity: String(input.activity ?? ""), people });
  await repo.audit(v.accountId, "setuk.ai_voice_fix", `${course.subject} 조각 모으기`);
  return r;
}

// ---------- 조각마다 문장 → 합치기 (Figma N91) ----------

export type SentenceResult = { ok: true; sentence: PieceSentence | null; sample?: boolean; notice?: string } | { ok: false; error: string };

export async function listSetukSentences(input: { courseId: string; studentId: string }): Promise<PieceSentence[]> {
  if (!(await setukTarget(input.courseId, input.studentId))) return [];
  return repo.listPieceSentences(sentenceScope.setuk(input.courseId), input.studentId);
}

/** ① 조각 하나 → 문장 (AI) → 바로 남긴다. 조각 글은 서버가 다시 읽는다 */
export async function writeSetukSentence(input: { courseId: string; studentId: string; pieceKey: string; fit?: z.input<typeof PieceFitSchema> }): Promise<SentenceResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const f = input.fit ? PieceFitSchema.safeParse(input.fit) : null;
  if (f && !f.success) return { ok: false, error: f.error.issues[0]?.message ?? "분량을 확인해 주세요" };
  const piece = (await listSetukPieces(input)).find((p) => p.id === input.pieceKey);
  if (!piece) return { ok: false, error: "조각을 찾지 못했어요 · 새로 고침 해 주세요" };
  // 조각별 쓰기 (2026-12-10 사용자): 목표 분량 · 내 스타일을 정하면 한 번에 쓰기와 같은 방식(분량 게이트)으로 이 조각만 쓴다
  const r = f?.data
    ? await mergeRecord({ kind: "세특", context: t.course.subject, student: t.student, pieces: [piece], range: fitRange(resolveLength("세특", { unit: f.data.unit, max: f.data.max })), tone: (await toneFor(f.data.level)) + (f.data.style ? styleTone(await repo.getWritingStyle(t.v.accountId, "세특")) : ""), level: await levelFor(f.data.level), keepOrder: true, gate: setukGate(f.data), limit: neisMax("세특", f.data.unit) })
    : await pieceSentence({ kind: "세특", context: t.course.subject, student: t.student, piece });
  await repo.audit(t.v.accountId, "setuk.piece_sentence", `${t.course.subject} ${t.student.pseudonymId}`);
  if (!r.text) return { ok: false, error: r.notice ?? "문장을 쓰지 못했어요" };
  try {
    const sentence = await repo.setPieceSentence(sentenceScope.setuk(input.courseId), input.studentId, input.pieceKey, r.text.slice(0, SENTENCE_MAX), t.v.accountId);
    return { ok: true, sentence, sample: r.sample, notice: r.notice };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "남기지 못했어요" }; }
}

/** 교사가 고친 문장 (비우면 지움) */
export async function saveSetukSentence(input: { courseId: string; studentId: string; pieceKey: string; content: string }): Promise<SentenceResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  if (input.content.length > SENTENCE_MAX) return { ok: false, error: `문장은 ${SENTENCE_MAX.toLocaleString()}자까지예요` };
  if (findIdentity(input.content, t.student).length) return { ok: false, error: "학생 이름·학번이 들어 있어요 · 지우고 저장해 주세요" };
  try {
    const sentence = await repo.setPieceSentence(sentenceScope.setuk(input.courseId), input.studentId, input.pieceKey, input.content, t.v.accountId);
    return { ok: true, sentence };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "남기지 못했어요" }; }
}

/** ② 고른 조각 순서대로 문장 합치기 → 분량 게이트. 확정본이 있으면 그대로 두고 확정 뒤 문장만 잇는다 */
export async function joinSetukSentences(input: { courseId: string; studentId: string; keys: string[]; unit: "bytes" | "chars"; max: number; tol?: number }): Promise<AiDraftResult> {
  const t = await setukTarget(input.courseId, input.studentId);
  if (!t) return { ok: false, error: "내 담당 과목·반 학생만 쓸 수 있어요" };
  const p = FitSchema.omit({ text: true }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "입력을 확인해 주세요" };
  // 조각별 → 합치기 (2026-12-10 사용자): 조각 문장만으로 새 글 — 원래 쓴 글 · 확정본은 섞지 않는다(저장된 버전으로 따로 남음)
  const picked = sentencesToJoin(input.keys.slice(0, 200), await repo.listPieceSentences(sentenceScope.setuk(input.courseId), input.studentId));
  if (!picked.length) return { ok: false, error: "합칠 문장이 없어요 · 조각마다 문장을 먼저 써 주세요" };
  const r = await joinPieceSentences({ kind: "세특", context: t.course.subject, student: t.student, sentences: picked.map((x) => x.content), gate: setukGate(p.data), limit: neisMax("세특", p.data.unit) });
  await repo.audit(t.v.accountId, "setuk.join_sentences", `${t.course.subject} ${t.student.pseudonymId} ${picked.length}`);
  return toDraft(r);
}
