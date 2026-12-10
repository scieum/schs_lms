-- 조각마다 생기부 문장 (Figma N91, 2026-12-10): 글 짓기 ① 조각마다 문장 → ② 합치기.
-- 조각 하나로 쓴 문장을 남겨 두고, 새 조각이 와도 이미 쓴 문장은 그대로 둔다. 0041 다음에 실행.
-- scope: 'setuk:<과목 id>' · 'record:<영역>:<동아리 id>' · piece_key: 글 짓기 조각 id (memo-… · log-… 등)
create table if not exists piece_sentences (
  scope text not null,
  student_id uuid not null references students(id),
  piece_key text not null,
  content text not null check (char_length(content) between 1 and 1500),
  author_id uuid references accounts(id),
  updated_at timestamptz not null default now(),
  primary key (scope, student_id, piece_key)
);

alter table piece_sentences enable row level security;
grant select, insert, update, delete on piece_sentences to service_role;
