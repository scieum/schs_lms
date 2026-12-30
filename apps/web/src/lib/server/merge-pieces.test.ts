// 조각 지우기 (2026-12-31 "조각이 안 지워져요"): 같은 글 사본은 한 번만 보이고, 가린 사본 id 를 same 에 모아 같이 지운다.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./repo", () => ({ repo: {} }));

const { memoPieces } = await import("./merge-pieces");
const memo = (id: string, content: string, createdAt: string, authorId = "t1") => ({ id, scope: "세특:c1#piece", studentId: "s1", authorId, content, createdAt });

describe("memoPieces", () => {
  it("같은 글은 새 것 하나만 · 가린 사본은 same 에", () => {
    const out = memoPieces([memo("a", "실험 보고서", "2026-12-01"), memo("b", "실험 보고서 ", "2026-12-03"), memo("c", "토론", "2026-12-02"), memo("d", "실험 보고서", "2026-12-02")], "t1");
    expect(out.map((p) => p.id)).toEqual(["memo-b", "memo-c"]);
    expect(out[0].same).toEqual(["d", "a"]);
    expect(out[0].mine).toBe(true);
    expect(out[1].same).toBeUndefined();
  });
  it("빈 글은 빼고, 남이 쓴 조각은 mine 없음", () => {
    const out = memoPieces([memo("a", "  ", "2026-12-01"), memo("b", "관찰", "2026-12-01", "t2")], "t1");
    expect(out).toHaveLength(1);
    expect(out[0].mine).toBeUndefined();
  });
});
