import { describe, expect, it } from "vitest";
import { sentencesToJoin } from "./piece-sentence";

const s = (pieceKey: string, updatedAt: string, content = `${pieceKey} 문장`) => ({ pieceKey, content, updatedAt });

describe("sentencesToJoin", () => {
  const list = [s("a", "2026-12-01T00:00:00Z"), s("b", "2026-12-05T00:00:00Z"), s("c", "2026-12-09T00:00:00Z", " ")];
  it("고른 순서대로, 문장이 있는 것만", () => {
    expect(sentencesToJoin(["b", "a", "c", "z", "b"], list).map((x) => x.pieceKey)).toEqual(["b", "a"]);
  });
  it("확정 뒤에 쓴 문장만 (확정 글 잠금)", () => {
    expect(sentencesToJoin(["a", "b"], list, "2026-12-03T00:00:00Z").map((x) => x.pieceKey)).toEqual(["b"]);
  });
});
