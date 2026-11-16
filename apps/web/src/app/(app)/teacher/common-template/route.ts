import { parseScope } from "@/lib/domain/common-activity";
import { can } from "@/lib/domain/policy";
import { resolveScope } from "@/lib/server/common-activity";
import { templateResponse } from "@/lib/server/excel";
import { repo } from "@/lib/server/repo";
import { getViewer } from "@/lib/server/viewer";

// 공통 활동 · 엑셀로 (N87): 그 활동 학생(학번 · 이름)이 채워진 누가기록_양식.xlsx. ?a=<활동 id> (주소에 학번 · 이름 없음, C3)
export async function GET(req: Request) {
  const v = await getViewer();
  const a = await repo.getCommonActivity(new URL(req.url).searchParams.get("a") ?? "");
  const ref = a ? parseScope(a.scope) : null;
  const ok = v && !v.mustChangePassword && a && ref && can(v, ref.kind === "세특" ? "setuk.write" : "record.write");
  const r = ok ? await resolveScope(v, a.scope) : null;
  if (!a || !r) return new Response("권한이 없어요", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const name = `누가기록_${r.label}_${a.name}.xlsx`.replace(/[\\/:*?"<>|\s]+/g, "_");
  return templateResponse("common", { rows: r.students.map((s) => [s.studentNo, s.name, ""]), file: name });
}
