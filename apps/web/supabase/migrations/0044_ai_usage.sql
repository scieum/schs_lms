-- AI 모델 고르기 · 하루 사용량 (Figma N97, 2026-12-31). 0043 다음에 실행.
-- 학교 키(Claude · ChatGPT)는 1인당 하루 한도(앱의 AI_DAILY_LIMIT, 지금 300회). 하루 = 한국 날짜.
create table if not exists ai_usage (
  account_id uuid not null references accounts(id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (account_id, day)
);
alter table ai_usage enable row level security;
grant select, insert, update, delete on ai_usage to service_role;

-- 내가 고른 AI 모델: opus · sonnet · sol (비면 opus)
alter table account_prefs add column if not exists ai_model text check (ai_model in ('opus', 'sonnet', 'sol'));

-- 한 번에 세고 한도를 넘기지 않는다 (동시에 여러 번 눌러도). 한도를 넘으면 null. p_delta = -1 은 실패한 호출 돌려주기
create or replace function ai_take(p_account uuid, p_day date, p_limit int, p_delta int)
returns int language sql as $$
  insert into ai_usage as u (account_id, day, count)
  values (p_account, p_day, greatest(p_delta, 0))
  on conflict (account_id, day) do update set count = greatest(u.count + p_delta, 0)
    where p_delta < 0 or u.count + p_delta <= p_limit
  returning count;
$$;
revoke all on function ai_take(uuid, date, int, int) from public, anon, authenticated;
grant execute on function ai_take(uuid, date, int, int) to service_role;
