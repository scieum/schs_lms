-- 공통 활동 원본 보기 (Figma N92, 2026-12-10): 학생 자료(PDF·이미지 등)를 AI가 읽을 때 원본도 남겨 옆에 띄운다. 0042 다음에 실행.
-- 원본은 자료 보존 설정(원본 파일)에 따라 자동 파기 — file_path 를 비우고 purged_at 을 남긴다.
create table if not exists common_activity_files (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references common_activities(id),
  student_id uuid not null references students(id),
  file_name text not null,
  mime text not null,
  size integer not null,
  file_path text,
  uploader_id uuid references accounts(id),
  created_at timestamptz not null default now(),
  purged_at timestamptz
);
create index if not exists common_activity_files_activity on common_activity_files (activity_id);

alter table common_activity_files enable row level security;
grant select, insert, update on common_activity_files to service_role;
revoke all on common_activity_files from anon, authenticated;

insert into storage.buckets (id, name, public) values ('common-docs', 'common-docs', false)
on conflict (id) do nothing;
