import { describe, expect, it } from "vitest";
import { aiPlan, effectiveChoice, isAiChoice, isMonthlyOut, reopenLabel, seoulDay, seoulMonth } from "./ai-quota";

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
  it("이번 달 다 쓴 회사는 빼고, 둘 다면 그대로", () => {
    expect(aiPlan("opus", "record", ["claude"])).toEqual([{ provider: "openai", model: "sol" }]);
    expect(aiPlan("sol", "write", ["openai"])).toEqual([{ provider: "claude", model: "sonnet" }]);
    expect(aiPlan("opus", "record", ["claude", "openai"])).toHaveLength(2);
  });
  it("다 씀 알아보기 · 분당 한도는 아님", () => {
    expect(isMonthlyOut("Your credit balance is too low to access the Anthropic API.")).toBe(true);
    expect(isMonthlyOut("You have reached your specified API usage limits. You will regain access on 2027-02-01")).toBe(true);
    expect(isMonthlyOut("You exceeded your current quota, please check your plan and billing details.")).toBe(true);
    expect(isMonthlyOut("Number of request tokens has exceeded your per-minute rate limit")).toBe(false);
    expect(isMonthlyOut("Rate limit reached for gpt-6.2-sol on tokens per min")).toBe(false);
    expect(isMonthlyOut("Overloaded")).toBe(false);
  });
  it("대신 쓸 모델 · 다시 여는 날", () => {
    expect(effectiveChoice("opus", ["claude"])).toBe("sol");
    expect(effectiveChoice("sol", ["openai"])).toBe("opus");
    expect(effectiveChoice("sonnet", [])).toBe("sonnet");
    expect(effectiveChoice("opus", ["claude", "openai"])).toBe("opus");
    expect(seoulMonth(new Date(Date.parse("2027-01-31T15:30:00Z")))).toBe("2027-02");
    expect(reopenLabel("2027-01")).toBe("2월 1일");
    expect(reopenLabel("2027-12")).toBe("1월 1일");
  });
});
