import "server-only";
import { DEFAULT_AI_CHOICE, isAiChoice, type AiChoice, type AiProvider } from "@/lib/domain/ai-quota";
import { check, db, isUuid } from "../supabase";

// AI 하루 사용량 · 고른 모델 (Figma N97). 표는 0044_ai_usage.sql.
// 0044 전 DB: 세기는 0(한도 없음)으로 넘어가고 모델은 기본(Opus), 모델 저장은 안내 문구로 실패한다.

export interface AiUsageRepo {
  /** 오늘 횟수에 delta 를 더한다. 한도를 넘으면 null (안 셈) */
  takeAiUse(accountId: string, day: string, limit: number, delta: 1 | -1): Promise<number | null>;
  getAiUse(accountId: string, day: string): Promise<number>;
  getAiModel(accountId: string): Promise<AiChoice>;
  setAiModel(accountId: string, model: AiChoice): Promise<void>;
  /** 학교 키가 이번 달 사용량을 다 쓴 회사 (app_state ai_out_<회사> = "2027-01") */
  listAiOut(month: string): Promise<AiProvider[]>;
  setAiOut(provider: AiProvider, month: string | null): Promise<void>;
}

const g = globalThis as unknown as { __schsaiuse?: Map<string, number>; __schsaimodel?: Map<string, AiChoice>; __schsaiout?: Map<AiProvider, string> };
const outs = () => (g.__schsaiout ??= new Map());
const PROVIDERS: AiProvider[] = ["claude", "openai"];
const uses = () => (g.__schsaiuse ??= new Map());
const models = () => (g.__schsaimodel ??= new Map());

export const demoAiUsage: AiUsageRepo = {
  async takeAiUse(id, day, limit, delta) {
    const k = `${id}|${day}`, n = uses().get(k) ?? 0;
    if (delta > 0 && n + delta > limit) return null;
    uses().set(k, Math.max(0, n + delta));
    return uses().get(k)!;
  },
  async getAiUse(id, day) {
    return uses().get(`${id}|${day}`) ?? 0;
  },
  async getAiModel(id) {
    return models().get(id) ?? DEFAULT_AI_CHOICE;
  },
  async setAiModel(id, model) {
    models().set(id, model);
  },
  async listAiOut(month) {
    return PROVIDERS.filter((p) => outs().get(p) === month);
  },
  async setAiOut(provider, month) {
    if (month) outs().set(provider, month); else outs().delete(provider);
  },
};

const NEED44 = "모델을 저장하려면 DB 업데이트(0044)가 필요해요. 관리자에게 알려 주세요";
const missing = (e: { message: string } | null) => !!e && /ai_usage|ai_take|ai_model/.test(e.message);

export const supabaseAiUsage: AiUsageRepo = {
  async takeAiUse(id, day, limit, delta) {
    if (!isUuid(id)) return 0;
    const res = await db().rpc("ai_take", { p_account: id, p_day: day, p_limit: limit, p_delta: delta });
    // shortcut: 0044 전 DB는 한도 없이 돈다 — 관리 현황 "DB 업데이트 확인"이 알려 주고, 서버 기록에도 남긴다
    if (missing(res.error)) { console.warn("[ai_take] DB 업데이트 0044 전이라 AI 횟수를 세지 않아요:", res.error?.message); return 0; }
    return check(res) as number | null;
  },
  async getAiUse(id, day) {
    if (!isUuid(id)) return 0;
    const res = await db().from("ai_usage").select("count").eq("account_id", id).eq("day", day).maybeSingle();
    if (missing(res.error)) return 0;
    return (check(res) as { count: number } | null)?.count ?? 0;
  },
  async getAiModel(id) {
    if (!isUuid(id)) return DEFAULT_AI_CHOICE;
    const res = await db().from("account_prefs").select("ai_model").eq("account_id", id).maybeSingle();
    if (res.error) return DEFAULT_AI_CHOICE;
    const v = (res.data as { ai_model: string | null } | null)?.ai_model;
    return isAiChoice(v) ? v : DEFAULT_AI_CHOICE;
  },
  async setAiModel(id, model) {
    const res = await db().from("account_prefs").upsert({ account_id: id, ai_model: model, updated_at: new Date().toISOString() }, { onConflict: "account_id" });
    if (missing(res.error)) throw new Error(NEED44);
    check(res);
  },
  async listAiOut(month) {
    const r = await db().from("app_state").select("key, value").in("key", PROVIDERS.map((p) => `ai_out_${p}`));
    if (r.error) return [];
    return ((r.data ?? []) as { key: string; value: unknown }[]).filter((x) => x.value === month).map((x) => x.key.slice(7) as AiProvider);
  },
  async setAiOut(provider, month) {
    check(await db().from("app_state").upsert({ key: `ai_out_${provider}`, value: month ?? "", updated_at: new Date().toISOString() }));
  },
};
