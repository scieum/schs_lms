// 확정 글 잠금 (2026-12-10 사용자: "지금 글에 더하기에서는 이미 확정한 거는 절대 AI가 추가 수정을 못하도록"):
// 지금 글이 확정본으로 시작하고 뒤에 더한 글이 있으면, AI(맞추기 · 수정 요청 · 넣어서 다시 맞추기)는 뒤에 더한 글만 고친다.
// 확정본은 서버가 DB에서 다시 읽는다 (화면이 보낸 값을 믿지 않음).

/** 확정본 · 뒤에 더한 글로 나누기 (확정본으로 시작하지 않거나 더한 글이 없으면 null) */
export function splitLocked(text: string, confirmed: string | null | undefined): { keep: string; tail: string } | null {
  const c = confirmed?.trim() ?? "";
  const t = text.trim();
  if (!c || t.length <= c.length || !t.startsWith(c)) return null;
  const tail = t.slice(c.length).trim();
  return tail ? { keep: c, tail } : null;
}

/** 고른 부분만 바꾸기: [start, end) 를 새 글로 (범위가 글 밖이면 null) */
export function spliceRange(text: string, start: number, end: number, next: string): string | null {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end) return null;
  return text.slice(0, start) + next + text.slice(end);
}
