import { parseScope } from "@/lib/domain/common-activity";
import { can } from "@/lib/domain/policy";
import { resolveScope } from "@/lib/server/common-activity";
import { repo } from "@/lib/server/repo";
import { getViewer } from "@/lib/server/viewer";

const text = (msg: string, status: number) => new Response(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

// 공통 활동 원본 보기 (Figma N92): 그 활동 범위(과목 · 반 · 동아리)를 쓸 수 있는 교사가, 범위 안 학생 파일만
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v || v.kind !== "teacher" || v.mustChangePassword) return text("권한이 없어요", 403);
  const { id } = await ctx.params;
  const f = await repo.getCommonFile(id);
  const a = f ? await repo.getCommonActivity(f.activityId) : null;
  const ref = a ? parseScope(a.scope) : null;
  if (!f || !a || !ref) return text("파일을 찾지 못했어요", 404);
  if (!can(v, ref.kind === "세특" ? "setuk.write" : "record.write")) return text("권한이 없어요", 403);
  const r = await resolveScope(v, a.scope);
  if (!r?.students.some((s) => s.id === f.studentId)) return text("권한이 없어요", 403);
  if (!f.filePath) return text("자료 보존 기간이 지나 원본을 지웠어요", 410);

  const bytes = await repo.getCommonFileBytes(f);
  if (!bytes) return text("파일을 찾지 못했어요", 404);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `inline; filename="file"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
