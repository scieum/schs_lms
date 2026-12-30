import { describe, expect, it } from "vitest";
import { aiPlan, isAiChoice, seoulDay } from "./ai-quota";

describe("ai-quota", () => {
  it("한국 날짜", () => {
    expect(seoulDay(new Date(Date.parse("2026-12-30T15:30:00Z")))).toBe("2026-12-31");
    expect(seoulDay(new Date(Date.parse("2026-12-30T14:59:00Z")))).toBe("2026-12-30");
  });
  it("고른 모델 → 부를 순서 (Opus · Sonnet · Sol 만)", () => {
    expect(aiPlan("opus", "record")).toEqual([{ provider: "claude", model: "opus" }, { provider: "openai", model: "sol" }]);
    expect(aiPlan("opus", "fast")).toEqual([{ provider: "claude", model: "sonnet" }, { provider: "openai", model: "sol" }]);
    expect(aiPlan("sonnet", "record")[0]).toEqual({ provider: "claude", model: "sonnet" });
    expect(aiPlan("sol", "record")).toEqual([{ provider: "openai", model: "sol" }, { provider: "claude", model: "opus" }]);
  });
  it("모델 이름 검사", () => {
    expect(isAiChoice("sol")).toBe(true);
    expect(isAiChoice("haiku")).toBe(false);
  });
});
