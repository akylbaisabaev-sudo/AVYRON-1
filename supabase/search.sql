-- ════════════════════════════════════════════════════════════════════════════
--  NOVA — поиск по всем сообщениям и медиа
--
--  Выполните этот файл в Supabase → SQL Editor один раз.
--  Запускать можно повторно — ничего не сломается.
-- ════════════════════════════════════════════════════════════════════════════

-- Ищем по всем чатам, где человек состоит. Права проверяются внутри:
-- отдаём только сообщения из его чатов.
--
--  _q    — текст запроса (по содержимому и по именам файлов)
--  _kind — фильтр: 'all' | 'text' | 'media' | 'file' | 'link'
--          media = фото и видео, file = документы, link = сообщения со ссылкой
--  При пустом _q и _kind='media'/'file'/'link' просто показываем всё
--  такое из чатов (как вкладки «Медиа»/«Файлы» в Telegram).

create or replace function public.search_messages(
  _q text default '',
  _kind text default 'all',
  _limit int default 60
)
returns table (
  id uuid,
  chat_id uuid,
  sender_id uuid,
  content text,
  attachments jsonb,
  reply_to_id uuid,
  created_at timestamptz,
  sender jsonb
)
language sql security definer stable set search_path = public as $$
  with mine as (
    select m.chat_id from public.chat_members m where m.user_id = auth.uid()
  ),
  q as (select btrim(coalesce(_q, '')) as t)
  select
    msg.id, msg.chat_id, msg.sender_id, msg.content, msg.attachments,
    msg.reply_to_id, msg.created_at,
    to_jsonb(p) as sender
  from public.messages msg
  join mine on mine.chat_id = msg.chat_id
  left join public.profiles p on p.id = msg.sender_id
  cross join q
  where msg.deleted_at is null
    -- совпадение по тексту или по имени файла (если запрос задан)
    and (
      q.t = ''
      or msg.content ilike '%' || q.t || '%'
      or exists (
        select 1 from jsonb_array_elements(coalesce(msg.attachments, '[]'::jsonb)) a
        where a->>'name' ilike '%' || q.t || '%'
      )
    )
    -- фильтр по типу
    and (
      case _kind
        when 'media' then exists (
          select 1 from jsonb_array_elements(coalesce(msg.attachments, '[]'::jsonb)) a
          where a->>'type' in ('image', 'video')
        )
        when 'file' then exists (
          select 1 from jsonb_array_elements(coalesce(msg.attachments, '[]'::jsonb)) a
          where a->>'type' in ('file', 'voice')
        )
        when 'link' then msg.content ~* '(https?://|www\.)'
        when 'text' then coalesce(jsonb_array_length(coalesce(msg.attachments, '[]'::jsonb)), 0) = 0
                        and coalesce(msg.content, '') <> ''
        else true
      end
    )
  order by msg.created_at desc
  limit greatest(1, least(_limit, 200));
$$;

revoke execute on function public.search_messages(text, text, int) from anon;
grant  execute on function public.search_messages(text, text, int) to authenticated;

-- ───────────────────────────── ГОТОВО ───────────────────────────────────────
