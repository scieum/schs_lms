// 조각마다 문장 → 합치기 (Figma N91): 화면 · 서버가 같이 쓰는 규칙.

export type PieceSentence = { pieceKey: string; content: string; updatedAt: string };

export const SENTENCE_MAX = 1500;
export const sentenceScope = {
  setuk: (courseId: string) => `setuk:${courseId}`,
  record: (area: string, clubId?: string | null) => `record:${area}:${clubId ?? ""}`,
};

/**
 * 합칠 문장: 화면에서 고른 조각 순서대로, 문장이 있는 것만.
 * 확정본이 있으면(confirmedAt) 확정 뒤에 쓰거나 고친 문장만 — 확정한 글은 AI가 다시 쓰지 않는다.
 */
export function sentencesToJoin(keys: string[], list: PieceSentence[], confirmedAt?: string | null): PieceSentence[] {
  const by = new Map(list.map((s) => [s.pieceKey, s]));
  return [...new Set(keys)].map((k) => by.get(k)).filter((s): s is PieceSentence => !!s && !!s.content.trim() && (!confirmedAt || s.updatedAt > confirmedAt));
}
