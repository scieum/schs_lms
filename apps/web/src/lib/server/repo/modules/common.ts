import "server-only";
import type { CommonActivity, CommonActivityPiece, CommonFile } from "@/lib/domain/common-activity";
import { check, db, isUuid } from "../supabase";

// 공통 활동 (Figma N26): 활동 등록 + 학생마다 만든 조각 기록.
// 표는 0019_common_activities.sql. 적용 전 DB면 읽기는 빈 목록, 저장은 안내 문구로 실패한다.

export type NewCommonActivity = Omit<CommonActivity, "id" | "createdAt">;
export type NewCommonActivityPiece = Omit<CommonActivityPiece, "id" | "createdAt">;

export interface CommonRepo {
  /** 이 범위의 공통 활동 (새 것부터) */
  listCommonActivities(scope: string): Promise<CommonActivity[]>;
  getCommonActivity(id: string): Promise<CommonActivity | null>;
  addCommonActivity(a: NewCommonActivity): Promise<CommonActivity>;
  /** 이 활동들에서 만든 조각 기록 (오래된 것부터) */
  listCommonActivityPieces(activityIds: string[]): Promise<CommonActivityPiece[]>;
  addCommonActivityPiece(p: NewCommonActivityPiece): Promise<CommonActivityPiece>;
  /** 원본 (N92, 0043): 이 활동들 원본 목록 · 없으면 전체(자료 보존용) */
  listCommonFiles(activityIds?: string[]): Promise<CommonFile[]>;
  getCommonFile(id: string): Promise<CommonFile | null>;
  addCommonFile(f: NewCommonFile, bytes: Uint8Array): Promise<CommonFile>;
  getCommonFileBytes(f: CommonFile): Promise<Uint8Array | null>;
  /** 원본만 지우고 줄은 남긴다 (purged_at). 지운 개수 */
  purgeCommonFiles(ids: string[]): Promise<number>;
}

export type NewCommonFile = Omit<CommonFile, "id" | "createdAt" | "filePath" | "purgedAt">;

const g = globalThis as unknown as { __schscommon?: { activities: CommonActivity[]; pieces: CommonActivityPiece[] }; __schscommonfiles?: { rows: CommonFile[]; bytes: Map<string, Uint8Array> } };
const cf = () => (g.__schscommonfiles ??= { rows: [] as CommonFile[], bytes: new Map<string, Uint8Array>() });
// 데모: 이서연 선생님 물리학 1분반 수행평가, 박지훈 선생님 2학년 3반 학급 자치
// 공유용 깨끗한 데모 (2026-10-22): 공통 활동 없이 시작
const cs = () => (g.__schscommon ??= { activities: [], pieces: [] });

export const demoCommon: CommonRepo = {
  async listCommonActivities(scope) {
    return cs().activities.filter((a) => a.scope === scope).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((a) => ({ ...a }));
  },
  async getCommonActivity(id) {
    const a = cs().activities.find((x) => x.id === id);
    return a ? { ...a } : null;
  },
  async addCommonActivity(a) {
    const row: CommonActivity = { ...a, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    cs().activities.push(row);
    return { ...row };
  },
  async listCommonActivityPieces(ids) {
    const set = new Set(ids);
    return cs().pieces.filter((p) => set.has(p.activityId)).map((p) => ({ ...p }));
  },
  async addCommonActivityPiece(p) {
    const row: CommonActivityPiece = { ...p, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    cs().pieces.push(row);
    return { ...row };
  },
  async listCommonFiles(ids) {
    const set = ids && new Set(ids);
    return cf().rows.filter((f) => !set || set.has(f.activityId)).map((f) => ({ ...f }));
  },
  async getCommonFile(id) {
    const f = cf().rows.find((x) => x.id === id);
    return f ? { ...f } : null;
  },
  async addCommonFile(f, bytes) {
    const row: CommonFile = { ...f, id: crypto.randomUUID(), createdAt: new Date().toISOString(), filePath: "", purgedAt: null };
    row.filePath = row.id;
    cf().rows.push(row);
    cf().bytes.set(row.id, bytes);
    return { ...row };
  },
  async getCommonFileBytes(f) {
    return f.filePath ? cf().bytes.get(f.filePath) ?? null : null;
  },
  async purgeCommonFiles(ids) {
    let n = 0;
    for (const f of cf().rows) {
      if (!ids.includes(f.id) || !f.filePath) continue;
      cf().bytes.delete(f.filePath);
      f.filePath = null;
      f.purgedAt = new Date().toISOString();
      n++;
    }
    return n;
  },
};

const NEED19 = "공통 활동을 쓰려면 DB 업데이트(0019)가 필요해요. 관리자에게 알려 주세요";
const missingTable = (e: { message: string } | null) => !!e && /common_activit/.test(e.message);
type ActRow = { id: string; scope: string; name: string; date: string | null; description: string | null; author_id: string; created_at: string; lesson_item_id?: string | null };
type PieceRow = { id: string; activity_id: string; student_id: string; author_id: string; content: string; file_count: number; created_at: string };
const toAct = (r: ActRow): CommonActivity => ({ id: r.id, scope: r.scope, name: r.name, date: r.date, description: r.description ?? "", authorId: r.author_id, createdAt: r.created_at, lessonItemId: r.lesson_item_id ?? null });
type FileRow = { id: string; activity_id: string; student_id: string; file_name: string; mime: string; size: number; file_path: string | null; uploader_id: string; created_at: string; purged_at: string | null };
const toFile = (r: FileRow): CommonFile => ({ id: r.id, activityId: r.activity_id, studentId: r.student_id, fileName: r.file_name, mime: r.mime, size: r.size, filePath: r.file_path, uploaderId: r.uploader_id, createdAt: r.created_at, purgedAt: r.purged_at });
const BUCKET = "common-docs";
const NEED43 = "원본을 남기려면 DB 업데이트(0043)가 필요해요. 관리자에게 알려 주세요";
const noFiles = (e: { message: string } | null) => !!e && /common_activity_files/.test(e.message);
const toPiece = (r: PieceRow): CommonActivityPiece => ({ id: r.id, activityId: r.activity_id, studentId: r.student_id, authorId: r.author_id, content: r.content, fileCount: r.file_count, createdAt: r.created_at });

export const supabaseCommon: CommonRepo = {
  async listCommonActivities(scope) {
    const res = await db().from("common_activities").select("*").eq("scope", scope).order("created_at", { ascending: false });
    if (missingTable(res.error)) return [];
    return (check(res) as ActRow[]).map(toAct);
  },
  async getCommonActivity(id) {
    if (!isUuid(id)) return null;
    const res = await db().from("common_activities").select("*").eq("id", id).maybeSingle();
    if (missingTable(res.error)) return null;
    const r = check(res) as ActRow | null;
    return r ? toAct(r) : null;
  },
  async addCommonActivity(a) {
    const res = await db().from("common_activities").insert({ scope: a.scope, name: a.name, date: a.date, description: a.description, author_id: a.authorId, ...(a.lessonItemId ? { lesson_item_id: a.lessonItemId } : {}) }).select("*").single();
    if (missingTable(res.error)) throw new Error(NEED19);
    return toAct(check(res) as ActRow);
  },
  async listCommonActivityPieces(ids) {
    const list = ids.filter(isUuid);
    if (!list.length) return [];
    const res = await db().from("common_activity_pieces").select("*").in("activity_id", list).order("created_at");
    if (missingTable(res.error)) return [];
    return (check(res) as PieceRow[]).map(toPiece);
  },
  async addCommonActivityPiece(p) {
    const res = await db().from("common_activity_pieces")
      .insert({ activity_id: p.activityId, student_id: p.studentId, author_id: p.authorId, content: p.content, file_count: p.fileCount }).select("*").single();
    if (missingTable(res.error)) throw new Error(NEED19);
    return toPiece(check(res) as PieceRow);
  },
  async listCommonFiles(ids) {
    const list = ids?.filter(isUuid);
    if (list && !list.length) return [];
    let q = db().from("common_activity_files").select("*").order("created_at");
    if (list) q = q.in("activity_id", list);
    const res = await q;
    if (noFiles(res.error)) return [];
    return (check(res) as FileRow[]).map(toFile);
  },
  async getCommonFile(id) {
    if (!isUuid(id)) return null;
    const res = await db().from("common_activity_files").select("*").eq("id", id).maybeSingle();
    if (noFiles(res.error)) return null;
    const r = check(res) as FileRow | null;
    return r ? toFile(r) : null;
  },
  async addCommonFile(f, bytes) {
    const id = crypto.randomUUID();
    const filePath = `${f.activityId}/${id}`;
    const up = await db().storage.from(BUCKET).upload(filePath, bytes, { contentType: f.mime, upsert: false });
    if (up.error) throw new Error(`원본을 저장하지 못했어요 (${up.error.message})`);
    const res = await db().from("common_activity_files").insert({
      id, activity_id: f.activityId, student_id: f.studentId, file_name: f.fileName, mime: f.mime, size: f.size, file_path: filePath, uploader_id: f.uploaderId,
    }).select("*").single();
    if (res.error) {
      await db().storage.from(BUCKET).remove([filePath]);
      throw new Error(noFiles(res.error) ? NEED43 : res.error.message);
    }
    return toFile(res.data as FileRow);
  },
  async getCommonFileBytes(f) {
    if (!f.filePath) return null;
    const r = await db().storage.from(BUCKET).download(f.filePath);
    if (r.error || !r.data) return null;
    return new Uint8Array(await r.data.arrayBuffer());
  },
  async purgeCommonFiles(ids) {
    const list = ids.filter(isUuid);
    let n = 0;
    for (let i = 0; i < list.length; i += 100) {
      const rows = check(await db().from("common_activity_files").select("id, file_path").in("id", list.slice(i, i + 100)).is("purged_at", null)) as { id: string; file_path: string | null }[];
      const paths = rows.map((r) => r.file_path).filter((x): x is string => !!x);
      if (paths.length) {
        const rm = await db().storage.from(BUCKET).remove(paths);
        if (rm.error) throw new Error(`원본 파일을 지우지 못했어요 (${rm.error.message})`);
      }
      if (rows.length) check(await db().from("common_activity_files").update({ file_path: null, purged_at: new Date().toISOString() }).in("id", rows.map((r) => r.id)));
      n += paths.length;
    }
    return n;
  },
};
