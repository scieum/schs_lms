import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 모든 화면이 로그인한 사람마다 달라서 미리 만들 화면이 거의 없다 → 일반 동적 렌더링
  cacheComponents: false,
  poweredByHeader: false,
  serverExternalPackages: ["exceljs", "bcryptjs"],
  // 계획서·제출 서류·합본 PDF·성적표 사진을 서버 액션으로 올린다 (기본 1MB → 25MB)
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
    // 모바일에서 탭을 오갈 때 30초 안에 본 화면은 바로 보여 준다 (저장·수정은 revalidatePath 로 새로 받는다)
    staleTimes: { dynamic: 30 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // 사용 매뉴얼은 public/manual/index.html (로그인 없이 열림)
  async redirects() {
    return [{ source: "/manual", destination: "/manual/index.html", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      // 공통 활동 원본 보기 (N92): 앱 안 창(iframe)에만 띄운다 — 다른 사이트는 여전히 못 띄움 (뒤 규칙이 이긴다)
      { source: "/teacher/common-file/:id", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;
