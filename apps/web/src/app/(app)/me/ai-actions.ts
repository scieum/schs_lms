"use server";
import { revalidatePath } from "next/cache";
import { AI_DAILY_LIMIT, isAiChoice, reopenLabel, seoulDay, seoulMonth, type AiChoice, type AiProvider } from "@/lib/domain/ai-quota";
import { repo } from "@/lib/server/repo";
import { requireViewer } from "@/lib/server/viewer";

// AI 모델 고르기 (Figma N97): 관리자가 등록한 학교 키 중 Claude Opus 5.5 · Sonnet 5.5 · ChatGPT Sol 6.2 를 고른다.
// 내 정보 카드와 글 짓기 도구 줄이 같은 값을 쓴다.

/** out: 학교 키가 이번 달 사용량을 다 쓴 회사 · reopen: 다시 열리는 날 ("2월 1일") */
export type AiModelState = { model: AiChoice; used: number; limit: number; out: AiProvider[]; reopen: string };

export async function getAiModelAction(): Promise<AiModelState> {
  const v = await requireViewer();
  const month = seoulMonth();
  const [model, used, out] = await Promise.all([repo.getAiModel(v.accountId), repo.getAiUse(v.accountId, seoulDay()).catch(() => 0), repo.listAiOut(month).catch(() => [])]);
  return { model, used, limit: AI_DAILY_LIMIT, out, reopen: reopenLabel(month) };
}

export async function setAiModelAction(model: AiChoice): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = await requireViewer();
  if (!isAiChoice(model)) return { ok: false, error: "고를 수 없는 모델이에요" };
  try {
    await repo.setAiModel(v.accountId, model);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "저장하지 못했어요" };
  }
  revalidatePath("/me");
  return { ok: true };
}
