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
export function aiPlan(choice: AiChoice, tier: "fast" | "write" | "record", out: AiProvider[] = []): { provider: AiProvider; model: "opus" | "sonnet" | "sol" }[] {
  const claude = { provider: "claude" as const, model: tier === "record" && choice !== "sonnet" ? ("opus" as const) : ("sonnet" as const) };
  const openai = { provider: "openai" as const, model: "sol" as const };
  const plan = choice === "sol" ? [openai, claude] : [claude, openai];
  // 이번 달 다 쓴 회사는 뺀다. 둘 다 다 썼으면 그래도 순서대로 시도한다 (그사이 충전했을 수 있다)
  const open = plan.filter((p) => !out.includes(p.provider));
  return open.length ? open : plan;
}

// ---------- 회사별 이번 달 사용량 다 씀 (2026-01-01 사용자: "그 달 동안 사용 불가, 다른 키만 쓰게") ----------

export const seoulMonth = (d = new Date()) => seoulDay(d).slice(0, 7);
/** "2027-01" → "2월 1일" (다시 열리는 날) */
export const reopenLabel = (month: string) => `${(Number(month.slice(5, 7)) % 12) + 1}월 1일`;

/** 잔액 · 월 한도 · 결제 문제로 막힌 실패인지 (잠깐 몰린 분당 한도는 아니다).
 * Claude: "credit balance is too low", "reached your specified API usage limits" · OpenAI: 429 insufficient_quota "exceeded your current quota" */
export function isMonthlyOut(message: string): boolean {
  return /credit balance|usage limits?|spend(ing)? limit|billing|quota|hard limit/i.test(message) && !/per[- ]minute|rate limit/i.test(message);
}

/** 고른 모델이 이번 달 못 쓰는 회사면 다른 회사 모델로 (화면에 실제로 쓰는 모델을 보여 준다) */
export function effectiveChoice(choice: AiChoice, out: AiProvider[]): AiChoice {
  const prov = AI_CHOICES.find((c) => c.id === choice)!.provider;
  if (!out.includes(prov)) return choice;
  if (prov === "claude" && !out.includes("openai")) return "sol";
  if (prov === "openai" && !out.includes("claude")) return DEFAULT_AI_CHOICE;
  return choice;
}
