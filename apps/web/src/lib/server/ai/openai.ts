import "server-only";
import type Anthropic from "@anthropic-ai/sdk";

// ChatGPT(OpenAI) 호출 — 관리자가 등록한 학교 OpenAI 키로. claude.ts 가 부른다. SDK 없이 Responses API 를 fetch 로.
// 모델은 GPT-6.2 Sol 하나 (2026-12-31 사용자: Opus 5.5 · Sonnet 5.5 · Sol 6.2 만). 이름이 바뀌면 OPENAI_MODEL 로 바꾼다.
export const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-6.2-sol";

type Part = { type: "input_text"; text: string } | { type: "input_image"; image_url: string } | { type: "input_file"; filename: string; file_data: string };

/** Claude 입력 블록(글 · 이미지 · PDF)을 OpenAI 입력으로 */
export function toParts(content: string | Anthropic.ContentBlockParam[]): Part[] {
  if (typeof content === "string") return [{ type: "input_text", text: content }];
  return content.flatMap((b): Part[] => {
    if (b.type === "text") return [{ type: "input_text", text: b.text }];
    if (b.type === "image" && b.source.type === "base64") return [{ type: "input_image", image_url: `data:${b.source.media_type};base64,${b.source.data}` }];
    if (b.type === "document" && b.source.type === "base64") return [{ type: "input_file", filename: "file.pdf", file_data: `data:application/pdf;base64,${b.source.data}` }];
    return [];
  });
}

export type OpenAiOut = { ok: true; text: string; cut: boolean } | { ok: false; status: number; message: string };

export async function openaiCall(apiKey: string, body: {
  model: string; system: string; messages: { role: "user" | "assistant"; content: string | Anthropic.ContentBlockParam[] }[]; maxTokens: number; schema?: Record<string, unknown>;
}): Promise<OpenAiOut> {
  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: body.model,
        instructions: body.system,
        // 지난 AI 답은 output_text 로 넣어야 한다
        input: body.messages.map((m) => m.role === "assistant"
          ? { role: "assistant", content: [{ type: "output_text", text: typeof m.content === "string" ? m.content : "" }] }
          : { role: "user", content: toParts(m.content) }),
        max_output_tokens: body.maxTokens,
        store: false,
        ...(body.schema ? { text: { format: { type: "json_schema", name: "answer", schema: body.schema, strict: false } } } : {}),
      }),
      signal: AbortSignal.timeout(5 * 60 * 1000),
    });
    const j = await res.json().catch(() => ({})) as {
      error?: { message?: string }; status?: string; incomplete_details?: { reason?: string };
      output?: { type: string; content?: { type: string; text?: string }[] }[];
    };
    if (!res.ok) return { ok: false, status: res.status, message: j.error?.message ?? "" };
    const parts = (j.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
    if (parts.some((p) => p.type === "refusal")) return { ok: false, status: 0, message: "refusal" };
    const text = parts.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join("").trim();
    return { ok: true, text, cut: j.status === "incomplete" && j.incomplete_details?.reason === "max_output_tokens" };
  } catch {
    return { ok: false, status: -1, message: "연결" };
  }
}
