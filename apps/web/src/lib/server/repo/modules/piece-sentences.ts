import "server-only";
import { db, isUuid } from "../supabase";

// 조각마다 생기부 문장 (Figma N91): 글 짓기 ① 조각마다 문장 → ② 합치기. 표는 0042_piece_sentences.sql.
// 적용 전 DB면 읽기는 빈 목록, 저장은 안내 문구로 실패한다.

import type { PieceSentence } from "@/lib/domain/piece-sentence";
export type { PieceSentence };

export interface PieceSentencesRepo {
  listPieceSentences(scope: string, studentId: string): Promise<PieceSentence[]>;
  /** content 가 비면 지운다 */
  setPieceSentence(scope: string, studentId: string, pieceKey: string, content: string, authorId: string): Promise<PieceSentence | null>;
}

export const NEED42 = "조각마다 문장을 남기려면 DB 업데이트(0042)가 필요해요. 관리자에게 알려 주세요";
const missing = (e: { message: string } | null) => !!e && /piece_sentences/.test(e.message);

// ---------- 데모 ----------

const g = globalThis as unknown as { __schspiecesent?: Map<string, PieceSentence> };
const store = () => (g.__schspiecesent ??= new Map());
const k = (scope: string, sid: string, key: string) => `${scope}|${sid}|${key}`;

export const demoPieceSentences: PieceSentencesRepo = {
  async listPieceSentences(scope, sid) {
    const pre = `${scope}|${sid}|`;
    return [...store().entries()].filter(([key]) => key.startsWith(pre)).map(([, v]) => ({ ...v }));
  },
  async setPieceSentence(scope, sid, pieceKey, content) {
    if (!content.trim()) { store().delete(k(scope, sid, pieceKey)); return null; }
    const v = { pieceKey, content: content.trim(), updatedAt: new Date().toISOString() };
    store().set(k(scope, sid, pieceKey), v);
    return { ...v };
  },
};

// ---------- Supabase ----------

export const supabasePieceSentences: PieceSentencesRepo = {
  async listPieceSentences(scope, sid) {
    if (!isUuid(sid)) return [];
    const { data, error } = await db().from("piece_sentences").select("piece_key, content, updated_at").eq("scope", scope).eq("student_id", sid);
    if (missing(error)) return [];
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({ pieceKey: r.piece_key as string, content: r.content as string, updatedAt: r.updated_at as string }));
  },
  async setPieceSentence(scope, sid, pieceKey, content, authorId) {
    if (!isUuid(sid)) throw new Error("학생을 찾지 못했어요");
    if (!content.trim()) {
      const { error } = await db().from("piece_sentences").delete().eq("scope", scope).eq("student_id", sid).eq("piece_key", pieceKey);
      if (missing(error)) throw new Error(NEED42);
      if (error) throw new Error(error.message);
      return null;
    }
    const updatedAt = new Date().toISOString();
    const { error } = await db().from("piece_sentences").upsert({ scope, student_id: sid, piece_key: pieceKey, content: content.trim(), author_id: isUuid(authorId) ? authorId : null, updated_at: updatedAt });
    if (missing(error)) throw new Error(NEED42);
    if (error) throw new Error(error.message);
    return { pieceKey, content: content.trim(), updatedAt };
  },
};
