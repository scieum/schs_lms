// AI 모델 고르기 · 하루 사용량 (Figma N97, 2026-12-31).
// 관리자가 등록한 학교 키(Claude · ChatGPT)만 쓴다. 쓸 수 있는 모델은 Opus 5.5 · Sonnet 5.5 · Sol 6.2 셋뿐.
// 1인당 하루 300회(2026-12-31 100 → 300), 하루는 한국 시간 자정에 바뀐다.

export const AI_DAILY_LIMIT = 300;
export type AiProvider = "claude" | "openai";
export type AiChoice = "opus" | "sonnet" | "sol";
/** short = 회사별로 묶은 메뉴 안 이름 (Figma N97b · c) */
export const AI_CHOICES: { id: AiChoice; provider: AiProvider; name: string; short: string; note: string }[] = [
  { id: "opus", provider: "claude", name: "Claude Opus 5.5", short: "Opus 5.5", note: "생기부 글 기본 · 가장 꼼꼼해요" },
  { id: "sonnet", provider: "claude", name: "Claude Sonnet 5.5", short: "Sonnet 5.5", note: "더 빨라요" },
  { id: "sol", provider: "openai", name: "ChatGPT Sol 6.2", short: "Sol 6.2", note: "OpenAI" },
];
export const DEFAULT_AI_CHOICE: AiChoice = "opus";
export const isAiChoice = (v: unknown): v is AiChoice => AI_CHOICES.some((c) => c.id === v);

export const seoulDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);

/** 고른 모델 + 작업 무게 → 이번에 부를 순서. 고른 쪽이 한도·장애로 막히면 다른 회사로 넘어간다.
 * Claude: 생기부 글(record)만 Opus 를 고른 사람에게 Opus, 나머지는 Sonnet. ChatGPT: 언제나 Sol 6.2 */
export function aiPlan(choice: AiChoice, tier: "fast" | "write" | "record"): { provider: AiProvider; model: "opus" | "sonnet" | "sol" }[] {
  const claude = { provider: "claude" as const, model: tier === "record" && choice !== "sonnet" ? ("opus" as const) : ("sonnet" as const) };
  const openai = { provider: "openai" as const, model: "sol" as const };
  return choice === "sol" ? [openai, claude] : [claude, openai];
}
