import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_SCALES, countLevels, guideLine, isLevel, levelIn, levelPrompt, scaleOf, toneLine } from "./achievement";

describe("성취수준 (N35 ③)", () => {
  it("단계: 기본 A~E, 학교 설정이면 상·중·하", () => {
    expect(scaleOf(undefined)).toBe("A-E");
    expect(scaleOf("상중하")).toBe("상중하");
    expect(ACHIEVEMENT_SCALES["A-E"].map((x) => x.level)).toEqual(["A", "B", "C", "D", "E"]);
    expect(ACHIEVEMENT_SCALES["상중하"].map((x) => x.level)).toEqual(["상", "중", "하"]);
    expect(levelIn("A-E", "B")).toBe(true);
    expect(levelIn("A-E", "상")).toBe(false);
    expect(levelIn("상중하", "중")).toBe(true);
    expect(isLevel("F")).toBe(false);
  });

  it("말투 한 줄: 상 = A, 중 = C, 하 = D", () => {
    expect(toneLine("B")).toBe("개념을 정확히 설명하고 성실하게 해냄");
    expect(toneLine("상")).toBe(toneLine("A"));
    expect(toneLine("중")).toBe(toneLine("C"));
    expect(toneLine("하")).toBe(toneLine("D"));
  });

  it("안내 줄 · 프롬프트", () => {
    expect(guideLine("B")).toBe("B · ‘개념을 정확히 설명하고 성실하게 해냄’ 쪽 말투로 써요 · 예: 정확하게 설명함 · 꼼꼼히 정리함");
    // A · B · 상은 '이해함' 절대 금지, 그 아래는 되도록 (2026-12-31)
    for (const l of ["A", "B", "상"] as const) expect(levelPrompt(l)).toContain("'이해함.'으로 끝나는 문장은 절대 쓰지 않는다");
    for (const l of ["C", "D", "E", "중", "하"] as const) expect(levelPrompt(l)).toContain("'이해함.'은 되도록 쓰지 않는다");
    for (const l of ["A", "B", "C", "상", "중"] as const) expect(toneLine(l)).not.toContain("이해");
    expect(guideLine(null)).toBe("안 고르면 사실 그대로 써요 · 메모에 없는 높은 평가는 하지 않아요");
    const p = levelPrompt("D");
    expect(p).toContain("성취수준 말투: 기본 개념을 익히려 꾸준히 노력함");
    expect(p).toContain("수준 글자(A~E/상중하)를 쓰지 않는다");
    expect(p).toContain("부정적인 말을 쓰지 않는다");
    expect(p).not.toMatch(/학생|가명/);
    expect(levelPrompt(null)).toBe("");
  });

  it("정한 학생 수", () => {
    expect(countLevels({ a: "B", b: null, c: "A" }, ["a", "b", "c", "d"])).toBe(2);
  });
});
