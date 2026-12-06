-- ═══════════════════════════════════════════════════════════════════════════
-- NOVA Messenger — пер-чатовые настройки уведомлений + премиум-звуки
-- Выполнить в Supabase → SQL Editor одним запросом.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Таблица настроек уведомлений для каждого чата
create table if not exists chat_notify_prefs (
  user_id  uuid not null references auth.users(id) on delete cascade,
  chat_id  uuid not null,
  muted    boolean not null default false,
  sound    text not null default 'default',
  show_preview boolean not null default true,
  mentions text not null default 'always'
    check (mentions in ('always', 'mentioned_only', 'never')),
  updated_at timestamptz not null default now(),
  primary key (user_id, chat_id)
);

-- 2. RLS — каждый видит/меняет только свои записи
alter table chat_notify_prefs enable row level security;

drop policy if exists "Users manage own prefs" on chat_notify_prefs;
create policy "Users manage own prefs" on chat_notify_prefs
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Функция upsert: вызывается с фронта, чтобы сохранить настройки
create or replace function upsert_chat_notify(
  _chat_id uuid,
  _muted boolean default null,
  _sound text default null,
  _show_preview boolean default null,
  _mentions text default null
)
returns void
language plpgsql security definer
as $$
begin
  insert into chat_notify_prefs (user_id, chat_id, muted, sound, show_preview, mentions)
  values (
    auth.uid(),
    _chat_id,
    coalesce(_muted, false),
    coalesce(_sound, 'default'),
    coalesce(_show_preview, true),
    coalesce(_mentions, 'always')
  )
  on conflict (user_id, chat_id) do update set
    muted        = coalesce(_muted, chat_notify_prefs.muted),
    sound        = coalesce(_sound, chat_notify_prefs.sound),
    show_preview = coalesce(_show_preview, chat_notify_prefs.show_preview),
    mentions     = coalesce(_mentions, chat_notify_prefs.mentions),
    updated_at   = now();
end;
$$;

-- 4. Функция чтения — получить настройки всех чатов юзера одним запросом
create or replace function get_my_notify_prefs()
returns setof chat_notify_prefs
language sql security definer stable
as $$
  select * from chat_notify_prefs where user_id = auth.uid();
$$;

-- 5. Безопасность: только авторизованные вызывают функции
revoke execute on function upsert_chat_notify from anon;
grant  execute on function upsert_chat_notify to authenticated;

revoke execute on function get_my_notify_prefs from anon;
grant  execute on function get_my_notify_prefs to authenticated;
