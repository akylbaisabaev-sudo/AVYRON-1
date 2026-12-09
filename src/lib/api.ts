import { isSupabaseConfigured, supabase } from "./supabase";
import { AdminReport, AdminStats, AdminUser, BlockedUser, Chat, DeviceRecord, ForwardedFrom, Game, GameKind, GameResultRow, GameStat, LeaderRow, Message, PremiumTier, Profile, ReportReason, ReportStatus, ReportTarget, Story, StoryMedia, TourneyBracket, TourneyGame, TourneyInfo, TourneyKind, TourneyPrizeNote, AdminTourneyOverview } from "../types";
import { BanStatus } from "./device";
import { DEMO_CONTACTS, DEMO_USER } from "./mockData";

// ───────────────────────── преобразование строк БД в типы приложения ────────

const titleFor = (row: any): string => {
  if (row.type === "saved") return "Избранное";
  if (row.title) return row.title;
  if (row.other_user?.display_name) return row.other_user.display_name;
  return "Чат";
};

export const rowToChat = (row: any): Chat => {
  const lm = row.last_message;
  return {
    id: row.id,
    type: row.type,
    title: titleFor(row),
    avatar_url: row.avatar_url || (row.type === "direct" ? row.other_user?.avatar_url : null),
    is_pinned: !!row.is_pinned,
    is_muted: !!row.is_muted,
    unread_count: Number(row.unread_count || 0),
    created_at: row.created_at,
    updated_at: lm?.created_at || row.updated_at || row.created_at,
    other_user: row.other_user || undefined,
    members: row.members || [],
    member_count: Number(row.member_count || 1),
    subscribers: row.type === "channel" ? Number(row.member_count || 1) : undefined,
    others_read_at: row.others_read_at || null,
    my_role: row.my_role === "owner" || row.my_role === "admin" ? row.my_role : "member",
    last_message: lm
      ? {
          id: lm.id,
          chat_id: row.id,
          sender_id: lm.sender_id,
          content: lm.content || "",
          attachments: lm.attachments || [],
          is_read: !!(row.others_read_at && lm.created_at <= row.others_read_at),
          created_at: lm.created_at,
          sender: lm.sender_name ? ({ display_name: lm.sender_name } as Profile) : undefined,
        }
      : undefined,
  };
};

export const rowToMessage = (row: any, reactions?: any[]): Message => {
  const grouped: Record<string, string[]> = {};
  (reactions || row.message_reactions || []).forEach((r: any) => {
    (grouped[r.emoji] = grouped[r.emoji] || []).push(r.user_id);
  });
  return {
    id: row.id,
    chat_id: row.chat_id,
    sender_id: row.sender_id,
    content: row.content || "",
    attachments: row.attachments || [],
    reply_to_id: row.reply_to_id || undefined,
    is_read: false,
    // «доставлено» и «прочитано» определяются позже — по подтверждениям получателя; сервер лишь принял сообщение
    status: "sent",
    created_at: row.created_at,
    edited_at: row.edited_at || null,
    forwarded_from: row.forwarded_from || null,
    sender: row.sender || undefined,
    reactions: Object.keys(grouped).length ? grouped : undefined,
    tags: Array.isArray(row.tags) && row.tags.length ? row.tags : undefined,
  };
};

// ───────────────────────────────── запросы ──────────────────────────────────

export const fetchMyChats = async (): Promise<Chat[]> => {
  const { data, error } = await supabase.rpc("get_my_chats");
  if (error) throw error;
  return ((data as any[]) || []).map(rowToChat);
};

export const fetchMessages = async (chatId: string, limit = 120): Promise<Message[]> => {
  const { data, error } = await supabase
    .from("messages")
    .select("*, sender:profiles!messages_sender_id_fkey(*), message_reactions(*)")
    .eq("chat_id", chatId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data as any[]) || []).map((r) => rowToMessage(r)).reverse();
};

export interface SharedRow {
  id: string;
  created_at: string;
  sender_id: string;
  content: string;
  attachments: any[];
}

/**
 * Всё общее в чате для профиля: сообщения с вложениями и сообщения со ссылками (последние 200 каждого вида).
 * Если один из запросов не удался, второй всё равно показываем; ошибка — только когда не удались оба.
 */
export const fetchChatShared = async (chatId: string): Promise<{ withFiles: SharedRow[]; withLinks: SharedRow[]; partial: boolean }> => {
  const base = () =>
    supabase
      .from("messages")
      .select("id, created_at, sender_id, content, attachments")
      .eq("chat_id", chatId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200);
  const [a, l] = await Promise.all([base().neq("attachments", "[]"), base().or("content.ilike.%http%,content.ilike.%www.%")]);
  if (a.error && l.error) throw a.error;
  return {
    withFiles: ((a.data as any[]) || []) as SharedRow[],
    withLinks: ((l.data as any[]) || []) as SharedRow[],
    partial: !!a.error || !!l.error,
  };
};

export const fetchMessageById = async (id: string): Promise<Message | null> => {
  const { data, error } = await supabase
    .from("messages")
    .select("*, sender:profiles!messages_sender_id_fkey(*), message_reactions(*)")
    .eq("id", id)
    .maybeSingle();
  if (error || !data || (data as any).deleted_at) return null;
  return rowToMessage(data);
};

export const insertMessage = async (
  chatId: string,
  senderId: string,
  content: string,
  attachments: any[] = [],
  replyToId?: string,
  forwardedFrom?: ForwardedFrom | null,
  /** «паспорт» сообщения: повтор с тем же id не создаёт дубль, если прошлая попытка уже дошла до сервера */
  clientId?: string
) => {
  const base = {
    ...(clientId ? { id: clientId } : null),
    chat_id: chatId,
    sender_id: senderId,
    content,
    attachments,
    reply_to_id: replyToId && isUuid(replyToId) ? replyToId : null,
  };
  const run = (payload: object) =>
    supabase.from("messages").insert(payload).select("*, sender:profiles!messages_sender_id_fkey(*)").single();
  let res = await run(forwardedFrom ? { ...base, forwarded_from: forwardedFrom } : base);
  // на сервере ещё не выполнен supabase/chat_features.sql — отправляем без отметки «переслано»
  if (res.error && forwardedFrom && /forwarded_from/i.test(res.error.message || "")) res = await run(base);
  // сервер не принимает id от клиента — отправляем по-старому, без защиты от дубля
  if (res.error && clientId && /column .*\bid\b|non-DEFAULT|identity/i.test(res.error.message || "")) {
    const { id: _id, ...noId } = base as any;
    res = await run(forwardedFrom ? { ...noId, forwarded_from: forwardedFrom } : noId);
  }
  if (res.error) {
    // 23505: сообщение с этим id уже есть — прошлая попытка дошла, а ответ потерялся
    if (clientId && (res.error as any).code === "23505") {
      const existing = await fetchMessageById(clientId);
      if (existing) return existing;
    }
    throw res.error;
  }
  return rowToMessage(res.data);
};

/**
 * Изменить текст сообщения. Условие по прежнему edited_at защищает от гонки:
 * если сообщение уже изменили на другом устройстве или удалили, строк не затронуто → null.
 */
export const editMessageRemote = async (
  id: string,
  content: string,
  prevEditedAt: string | null | undefined
): Promise<{ content: string; edited_at: string } | null> => {
  let q = supabase.from("messages").update({ content, edited_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null);
  q = prevEditedAt ? q.eq("edited_at", prevEditedAt) : q.is("edited_at", null);
  const { data, error } = await q.select("content, edited_at");
  if (error) throw error;
  return ((data as any[]) || [])[0] || null;
};

/** Закреплённые сообщения во всех моих чатах: chat_id -> [message_id] (старые закрепы первыми). */
export const fetchPins = async (): Promise<Record<string, string[]>> => {
  const { data, error } = await supabase.from("chat_pins").select("chat_id, message_id, created_at").order("created_at", { ascending: true });
  if (error) throw error;
  const out: Record<string, string[]> = {};
  ((data as any[]) || []).forEach((r) => (out[r.chat_id] = [...(out[r.chat_id] || []), r.message_id]));
  return out;
};
export const pinMessageRemote = (chatId: string, messageId: string, userId: string) =>
  supabase.from("chat_pins").insert({ chat_id: chatId, message_id: messageId, pinned_by: userId });
export const unpinMessageRemote = (chatId: string, messageId: string) =>
  supabase.from("chat_pins").delete().eq("chat_id", chatId).eq("message_id", messageId);

/** «Удалить у меня»: скрыть чужое сообщение только для себя. */
export const hideMessageRemote = (messageId: string, userId: string) =>
  supabase.from("hidden_messages").insert({ message_id: messageId, user_id: userId });
export const fetchHiddenIds = async (): Promise<Set<string>> => {
  const { data, error } = await supabase.from("hidden_messages").select("message_id");
  if (error) throw error;
  return new Set(((data as any[]) || []).map((r) => r.message_id as string));
};

/** Подтверждения получателей по чатам: самое позднее время, до которого ВСЕ остальные участники получили/прочитали. */
export const fetchReceipts = async (chatIds: string[], myId: string): Promise<Record<string, { delivered: string | null; read: string | null }>> => {
  if (!chatIds.length) return {};
  const query = (cols: string) => supabase.from("chat_members").select(cols).in("chat_id", chatIds).neq("user_id", myId);
  let res: { data: any; error: any } = await query("chat_id, last_delivered_at, last_read_at");
  // столбца last_delivered_at ещё нет (не выполнен supabase/chat_features.sql) — берём только «прочитано»
  if (res.error) res = await query("chat_id, last_read_at");
  const { data, error } = res;
  if (error) throw error;
  const out: Record<string, { delivered: string | null; read: string | null }> = {};
  ((data as any[]) || []).forEach((r) => {
    const cur = out[r.chat_id];
    const d = r.last_delivered_at as string | null;
    const rd = r.last_read_at as string | null;
    if (!cur) out[r.chat_id] = { delivered: d, read: rd };
    else {
      if (!d || (cur.delivered && d < cur.delivered)) cur.delivered = d;
      if (!rd || (cur.read && rd < cur.read)) cur.read = rd;
    }
  });
  return out;
};
export const markChatDeliveredRemote = (chatId: string) => supabase.rpc("mark_chat_delivered", { _chat: chatId });

export const softDeleteMessage = (id: string) =>
  supabase.from("messages").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id");

export const toggleReactionRemote = (messageId: string, emoji: string) =>
  supabase.rpc("toggle_reaction", { _message: messageId, _emoji: emoji });

export const setMessageTagsRemote = (messageId: string, tags: string[]) =>
  supabase.rpc("set_message_tags", { _message: messageId, _tags: tags });

export const markChatReadRemote = (chatId: string) => supabase.rpc("mark_chat_read", { _chat: chatId });

export const setMemberFlag = (chatId: string, userId: string, patch: { is_pinned?: boolean; is_muted?: boolean }) =>
  supabase.from("chat_members").update(patch).eq("chat_id", chatId).eq("user_id", userId);

export const searchUsers = async (q: string): Promise<Profile[]> => {
  const { data, error } = await supabase.rpc("search_users", { _q: q });
  if (error) throw error;
  return (data as Profile[]) || [];
};

/** Мои сохранённые контакты (с именами, которые я им дал). */
export const fetchContacts = async (): Promise<{ profile: Profile; custom_name: string | null }[]> => {
  const { data, error } = await supabase
    .from("contacts")
    .select("custom_name, contact:profiles!contacts_contact_id_fkey(*)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data as any[]) || [])
    .filter((r) => r.contact)
    .map((r) => ({ profile: r.contact as Profile, custom_name: (r.custom_name as string) || null }));
};

export const addContactRemote = (ownerId: string, contactId: string) =>
  supabase
    .from("contacts")
    .upsert({ owner_id: ownerId, contact_id: contactId }, { onConflict: "owner_id,contact_id", ignoreDuplicates: true });

export const renameContactRemote = (ownerId: string, contactId: string, customName: string | null) =>
  supabase
    .from("contacts")
    .upsert({ owner_id: ownerId, contact_id: contactId, custom_name: customName }, { onConflict: "owner_id,contact_id" });

export const removeContactRemote = (ownerId: string, contactId: string) =>
  supabase.from("contacts").delete().eq("owner_id", ownerId).eq("contact_id", contactId);

export type SearchKind = "all" | "text" | "media" | "file" | "link";

/** Поиск по всем сообщениям во всех чатах пользователя + фильтр по типу. */
export const searchMessages = async (q: string, kind: SearchKind = "all"): Promise<Message[]> => {
  const { data, error } = await supabase.rpc("search_messages", { _q: q, _kind: kind, _limit: 60 });
  if (error) throw error;
  return ((data as any[]) || []).map((r) => rowToMessage(r));
};

/** Код ответа «нужен Premium» — по нему интерфейс понимает, что надо показать подписку. */
export class PremiumRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PremiumRequiredError";
  }
}

/** «Голос в текст» (Premium): расшифровка голосового сообщения на сервере. Повторный запрос отдаёт сохранённый текст. */
// Адрес функции в Supabase. Редактор панели даёт функции случайный адрес (имя в списке — «transcribe»,
// а в ссылке — dynamic-endpoint), поэтому зовём по адресу, а не по имени.
const TRANSCRIBE_FN = "dynamic-endpoint";

export const transcribeVoice = async (messageId: string, attId: string): Promise<string> => {
  const { data, error } = await supabase.functions.invoke(TRANSCRIBE_FN, { body: { messageId, attId } });
  if (error) {
    // у ответа с ошибкой текст причины лежит в теле
    let msg = "";
    let code = "";
    try {
      const j = await (error as any).context?.json?.();
      msg = j?.error || "";
      code = j?.code || "";
    } catch {
      /* тела нет — например, нет сети */
    }
    if (code === "premium") throw new PremiumRequiredError(msg || "Голос в текст доступен с AVYRON Premium");
    throw new Error(msg || ((error as any).name === "FunctionsFetchError" ? "Нет связи с сервером" : "Не удалось расшифровать голосовое"));
  }
  const text = String((data as any)?.text || "").trim();
  if (!text) throw new Error((data as any)?.error || "Речь не распознана");
  return text;
};

/** «Перевод сообщения» (Premium): сервер переводит текст языковой моделью и запоминает результат. */
export const translateMessage = async (messageId: string, lang: string): Promise<{ text: string; same: boolean }> => {
  const { data, error } = await supabase.functions.invoke(TRANSCRIBE_FN, { body: { action: "translate", messageId, lang } });
  if (error) {
    let msg = "";
    let code = "";
    try {
      const j = await (error as any).context?.json?.();
      msg = j?.error || "";
      code = j?.code || "";
    } catch {
      /* тела нет — например, нет сети */
    }
    if (code === "premium") throw new PremiumRequiredError(msg || "Перевод сообщений доступен с AVYRON Premium");
    throw new Error(msg || ((error as any).name === "FunctionsFetchError" ? "Нет связи с сервером" : "Не удалось перевести сообщение"));
  }
  const text = String((data as any)?.text || "").trim();
  if (!text) throw new Error((data as any)?.error || "Не удалось перевести сообщение");
  return { text, same: !!(data as any)?.same };
};

/** «Сводка чата» (Premium): краткий пересказ последних сообщений на выбранном языке. */
export const summarizeChat = async (chatId: string, lang: string): Promise<{ text: string; count: number }> => {
  const { data, error } = await supabase.functions.invoke(TRANSCRIBE_FN, { body: { action: "summarize", chatId, lang, limit: 150 } });
  if (error) {
    let msg = "";
    let code = "";
    try {
      const j = await (error as any).context?.json?.();
      msg = j?.error || "";
      code = j?.code || "";
    } catch {
      /* тела нет — например, нет сети */
    }
    if (code === "premium") throw new PremiumRequiredError(msg || "Сводка чата доступна с AVYRON Premium");
    throw new Error(msg || ((error as any).name === "FunctionsFetchError" ? "Нет связи с сервером" : "Не удалось составить сводку"));
  }
  const text = String((data as any)?.text || "").trim();
  if (!text) throw new Error((data as any)?.error || "Не удалось составить сводку");
  return { text, count: Number((data as any)?.count) || 0 };
};

// ───────────────────── публичные каналы и глобальный поиск ──────────────────

export interface PublicChannel {
  id: string;
  title: string;
  avatar_url?: string | null;
  member_count: number;
  is_member: boolean;
}
export interface PublicPost {
  id: string;
  chat_id: string;
  chat_title: string;
  chat_avatar?: string | null;
  content: string;
  created_at: string;
  is_member: boolean;
}

export const searchPublicChannels = async (q: string): Promise<PublicChannel[]> => {
  const { data, error } = await supabase.rpc("search_public_channels", { _q: q, _limit: 20 });
  if (error) throw error;
  return ((data as any[]) || []).map((r) => ({ ...r, member_count: Number(r.member_count) || 0 }));
};

export const searchPublicPosts = async (q: string): Promise<PublicPost[]> => {
  const { data, error } = await supabase.rpc("search_public_posts", { _q: q, _limit: 30 });
  if (error) throw error;
  return (data as PublicPost[]) || [];
};

export const joinPublicChannel = async (chatId: string): Promise<string> => {
  const { data, error } = await supabase.rpc("join_public_channel", { _chat: chatId });
  if (error) throw error;
  return data as string;
};

export const getChannelSettings = async (chatId: string): Promise<{ is_public: boolean; is_owner: boolean } | null> => {
  const { data, error } = await supabase.rpc("channel_settings", { _chat: chatId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? { is_public: !!row.is_public, is_owner: !!row.is_owner } : null;
};

export const setChannelPublicRemote = async (chatId: string, value: boolean) => {
  const { error } = await supabase.rpc("set_channel_public", { _chat: chatId, _public: value });
  if (error) throw error;
};

export const startDirectChat = async (otherId: string): Promise<string> => {
  const { data, error } = await supabase.rpc("start_direct_chat", { _other: otherId });
  if (error) throw error;
  return data as string;
};

export const createGroupChat = async (title: string, type: "group" | "channel", memberIds: string[]): Promise<string> => {
  const { data, error } = await supabase.rpc("create_group_chat", { _title: title, _type: type, _members: memberIds });
  if (error) throw error;
  return data as string;
};

export const getSavedChat = async (): Promise<string> => {
  const { data, error } = await supabase.rpc("get_saved_chat");
  if (error) throw error;
  return data as string;
};

export const leaveChat = (chatId: string, userId: string) =>
  supabase.from("chat_members").delete().eq("chat_id", chatId).eq("user_id", userId);

export const touchLastSeen = (userId: string) =>
  supabase.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", userId);

// ─────────────────────────────── истории ────────────────────────────────────

export const fetchStories = async (myId: string): Promise<Story[]> => {
  const { data, error } = await supabase
    .from("stories")
    .select("*, user:profiles!stories_user_id_fkey(*), story_views(user_id)")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data as any[]) || [];
  // кто посмотрел мои истории (себя не считаем)
  const viewerIds = Array.from(
    new Set(rows.filter((s) => s.user_id === myId).flatMap((s) => (s.story_views || []).map((v: any) => v.user_id as string)))
  ).filter((id) => id !== myId);
  let viewerMap: Record<string, { id: string; display_name: string; avatar_url?: string | null }> = {};
  if (viewerIds.length) {
    const { data: vp } = await supabase.from("profiles").select("id, display_name, avatar_url").in("id", viewerIds);
    viewerMap = Object.fromEntries(((vp as any[]) || []).map((p) => [p.id, p]));
  }
  return rows.map((s) => ({
    id: s.id,
    user: s.user,
    text: s.text,
    emoji: s.emoji,
    gradient: [s.gradient?.[0] || "#22D3EE", s.gradient?.[1] || "#3B82F6"] as [string, string],
    created_at: s.created_at,
    seen: (s.story_views || []).some((v: any) => v.user_id === myId),
    isMine: s.user_id === myId,
    media_url: s.media_url || null,
    media_type: s.media_type || null,
    duration: s.duration ?? null,
    viewers:
      s.user_id === myId
        ? (s.story_views || []).map((v: any) => viewerMap[v.user_id]).filter(Boolean)
        : undefined,
  }));
};

export const createStory = (userId: string, text: string, emoji: string, gradient: [string, string], media?: StoryMedia) =>
  supabase.from("stories").insert({
    user_id: userId,
    text,
    emoji,
    gradient,
    // поля медиа добавляем только когда они есть — текстовые истории работают и без обновления базы
    ...(media ? { media_url: media.url, media_type: media.type, duration: media.duration ?? null } : {}),
  });

export const markStorySeenRemote = (storyId: string, userId: string) =>
  supabase.from("story_views").upsert({ story_id: storyId, user_id: userId });

// ───────────────────────────────── утилиты ──────────────────────────────────

export const isUuid = (v?: string) =>
  !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ─────────────────────── панель владельца и подписки ────────────────────────

/** В демо-режиме (без ключей Supabase) админка работает на локальном списке. */
let demoUsers: AdminUser[] | null = null;
const getDemoUsers = (): AdminUser[] => {
  if (!demoUsers) {
    demoUsers = [DEMO_USER, ...DEMO_CONTACTS].map((p) => ({
      ...p,
      email: `${p.username}@example.com`,
      created_at: p.created_at || new Date().toISOString(),
    }));
  }
  return demoUsers;
};

export const adminListUsers = async (q = ""): Promise<AdminUser[]> => {
  if (!isSupabaseConfigured) {
    const query = q.trim().toLowerCase();
    return getDemoUsers().filter(
      (u) =>
        !query ||
        u.display_name.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query)
    );
  }
  const { data, error } = await supabase.rpc("admin_list_users", { _q: q.trim() });
  if (error) throw error;
  return (data as AdminUser[]) || [];
};

export const adminSetVerified = async (userId: string, value: boolean) => {
  if (!isSupabaseConfigured) {
    getDemoUsers().forEach((u) => {
      if (u.id === userId) u.is_verified = value;
    });
    return;
  }
  const { error } = await supabase.rpc("admin_set_verified", { _user: userId, _value: value });
  if (error) throw error;
};

export const adminSetPremium = async (userId: string, days: number, tier: PremiumTier = "premium") => {
  if (!isSupabaseConfigured) {
    const until = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    getDemoUsers().forEach((u) => {
      if (u.id === userId) {
        u.premium_until = until;
        u.premium_tier = until ? tier : null;
      }
    });
    return until;
  }
  const { data, error } = await supabase.rpc("admin_set_premium", { _user: userId, _days: days, _tier: tier });
  if (error) throw error;
  return data as string | null;
};

export const adminSetRole = async (userId: string, role: "user" | "admin") => {
  if (!isSupabaseConfigured) {
    getDemoUsers().forEach((u) => {
      if (u.id === userId) u.role = role;
    });
    return;
  }
  const { error } = await supabase.rpc("admin_set_role", { _user: userId, _role: role });
  if (error) throw error;
};

export const adminGetStats = async (): Promise<AdminStats> => {
  if (!isSupabaseConfigured) {
    const list = getDemoUsers();
    return {
      users: list.length,
      verified: list.filter((u) => u.is_verified).length,
      premium: list.filter((u) => u.premium_until && new Date(u.premium_until) > new Date()).length,
      admins: list.filter((u) => u.role === "admin" || u.role === "owner").length,
      banned: list.filter((u) => u.banned).length,
      chats: 7,
      messages: 18,
      today: 6,
    };
  }
  const { data, error } = await supabase.rpc("admin_stats");
  if (error) throw error;
  return data as AdminStats;
};

// ─────────────────────────── блокировки ─────────────────────────────────────

export const registerDevice = async (deviceId: string, fingerprint: string, ua: string): Promise<BanStatus> => {
  const { data, error } = await supabase.rpc("register_device", {
    _device: deviceId,
    _fingerprint: fingerprint,
    _ua: ua,
  });
  if (error) throw error;
  return (data as BanStatus) || { blocked: false };
};

export const fetchMyBanStatus = async (): Promise<BanStatus> => {
  const { data, error } = await supabase.rpc("my_ban_status");
  if (error) throw error;
  return (data as BanStatus) || { blocked: false };
};

export const adminBanUser = async (
  userId: string,
  minutes: number | null,
  reason: string,
  byDevice: boolean,
  byIp: boolean
) => {
  if (!isSupabaseConfigured) {
    const until = minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    getDemoUsers().forEach((u) => {
      if (u.id === userId) {
        u.banned = true;
        u.ban_reason = reason;
        u.ban_until = until;
      }
    });
    return { until, devices: byDevice ? 2 : 0, ips: byIp ? 1 : 0 };
  }
  const { data, error } = await supabase.rpc("admin_ban_user", {
    _user: userId,
    _minutes: minutes,
    _reason: reason,
    _by_device: byDevice,
    _by_ip: byIp,
  });
  if (error) throw error;
  return data as { until: string | null; devices: number; ips: number };
};

export const adminUnbanUser = async (userId: string) => {
  if (!isSupabaseConfigured) {
    getDemoUsers().forEach((u) => {
      if (u.id === userId) {
        u.banned = false;
        u.ban_reason = null;
        u.ban_until = null;
      }
    });
    return;
  }
  const { error } = await supabase.rpc("admin_unban_user", { _user: userId });
  if (error) throw error;
};

export const adminDeleteUser = async (userId: string) => {
  if (!isSupabaseConfigured) {
    demoUsers = getDemoUsers().filter((u) => u.id !== userId);
    return;
  }
  const { error } = await supabase.rpc("admin_delete_user", { _user: userId });
  if (error) throw error;
};

export const adminUserDevices = async (userId: string): Promise<DeviceRecord[]> => {
  if (!isSupabaseConfigured) {
    return [
      { device_id: "demo-1", ip: "213.145.22.10", user_agent: "Mozilla/5.0 (Windows NT 10.0) Chrome", last_seen: new Date().toISOString() },
      { device_id: "demo-2", ip: "95.188.4.77", user_agent: "Mozilla/5.0 (Linux; Android 14) Chrome", last_seen: new Date(Date.now() - 86400000).toISOString() },
    ];
  }
  const { data, error } = await supabase.rpc("admin_user_devices", { _user: userId });
  if (error) throw error;
  return (data as DeviceRecord[]) || [];
};

export const adminDeleteMessage = async (messageId: string) => {
  const { error } = await supabase.rpc("admin_delete_message", { _message: messageId });
  if (error) throw error;
};

// ────────────── пер-чатовые настройки уведомлений ──────────────────────────

import { ChatNotifyPref, NotifySound } from "../types";

/** Загрузить настройки уведомлений для всех чатов текущего юзера. */
export const fetchNotifyPrefs = async (): Promise<ChatNotifyPref[]> => {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc("get_my_notify_prefs");
  if (error) throw error;
  return ((data as any[]) || []).map((r) => ({
    chat_id: r.chat_id,
    muted: !!r.muted,
    sound: (r.sound || "default") as NotifySound,
    show_preview: r.show_preview !== false,
    mentions: r.mentions || "always",
  }));
};

/** Обновить настройку уведомлений для конкретного чата. */
export const upsertNotifyPref = async (
  chatId: string,
  patch: Partial<Omit<ChatNotifyPref, "chat_id">>
): Promise<void> => {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.rpc("upsert_chat_notify", {
    _chat_id: chatId,
    _muted: patch.muted ?? null,
    _sound: patch.sound ?? null,
    _show_preview: patch.show_preview ?? null,
    _mentions: patch.mentions ?? null,
  });
  if (error) throw error;
};


// ───────────────── блокировка людей, жалобы, удаление аккаунта ──────────────

let demoBlocks: BlockedUser[] = [];

export const fetchMyBlocks = async (): Promise<BlockedUser[]> => {
  if (!isSupabaseConfigured) return demoBlocks;
  const { data, error } = await supabase.rpc("get_my_blocks");
  if (error) throw error;
  return (data as BlockedUser[]) || [];
};

export const blockUserRemote = async (user: Pick<Profile, "id" | "username" | "display_name" | "avatar_url">) => {
  if (!isSupabaseConfigured) {
    if (!demoBlocks.some((b) => b.id === user.id)) {
      demoBlocks = [{ id: user.id, username: user.username, display_name: user.display_name, avatar_url: user.avatar_url, blocked_at: new Date().toISOString() }, ...demoBlocks];
    }
    return;
  }
  const { error } = await supabase.rpc("block_user", { _user: user.id });
  if (error) throw error;
};

export const unblockUserRemote = async (userId: string) => {
  if (!isSupabaseConfigured) {
    demoBlocks = demoBlocks.filter((b) => b.id !== userId);
    return;
  }
  const { error } = await supabase.rpc("unblock_user", { _user: userId });
  if (error) throw error;
};

export interface ReportInput {
  target: ReportTarget;
  reason: ReportReason;
  details?: string;
  /** заодно заблокировать автора (для жалоб на сообщение и на человека) */
  block?: boolean;
}

export const reportContentRemote = async ({ target, reason, details, block }: ReportInput) => {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.rpc("report_content", {
    _kind: target.kind,
    _reason: reason,
    _message: target.messageId ?? null,
    _user: target.userId ?? null,
    _chat: target.chatId ?? null,
    _details: details?.trim() || null,
    _block: !!block,
  });
  if (error) throw error;
};

export const adminListReports = async (status: ReportStatus | "all" = "open"): Promise<AdminReport[]> => {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc("admin_list_reports", { _status: status, _limit: 100 });
  if (error) throw error;
  return (data as AdminReport[]) || [];
};

export const adminResolveReport = async (id: string, status: ReportStatus, note?: string) => {
  const { error } = await supabase.rpc("admin_resolve_report", { _id: id, _status: status, _note: note?.trim() || null });
  if (error) throw error;
};

export const adminOpenReportsCount = async (): Promise<number> => {
  if (!isSupabaseConfigured) return 0;
  const { data, error } = await supabase.rpc("admin_open_reports_count");
  if (error) throw error;
  return Number(data || 0);
};

/**
 * Файлы человека в хранилище. Удалять их нужно ДО удаления аккаунта: правила Storage пускают только
 * вошедшего владельца папки. Ошибки не страшны: аккаунт всё равно удалится, а потерянный файл
 * остаётся без ссылки на него.
 */
const purgeMyFiles = async (userId: string): Promise<void> => {
  for (const bucket of ["avatars", "chat-media"] as const) {
    const files: string[] = [];
    const walk = async (dir: string, depth: number) => {
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await supabase.storage.from(bucket).list(dir, { limit: 100, offset });
        if (error || !data?.length) return;
        for (const entry of data) {
          const path = `${dir}/${entry.name}`;
          if (entry.id) files.push(path); // у папок id пустой
          else if (depth < 3) await walk(path, depth + 1);
        }
        if (data.length < 100) return;
      }
    };
    try {
      await walk(userId, 0);
      for (let i = 0; i < files.length; i += 100) await supabase.storage.from(bucket).remove(files.slice(i, i + 100));
    } catch {
      /* не страшно */
    }
  }
};

/**
 * Удаляет аккаунт целиком. Сначала сервер проверяет, что это возможно (владельца и заблокированных
 * удалить нельзя), потом чистятся файлы, и только потом удаляется сам аккаунт.
 * `beforeDelete` — то, что нужно сделать, пока человек ещё вошёл (например, отписаться от уведомлений).
 */
export const deleteMyAccount = async (userId: string, beforeDelete?: () => Promise<void>): Promise<void> => {
  if (!isSupabaseConfigured) return;
  const check = await supabase.rpc("delete_my_account", { _check_only: true });
  if (check.error) throw check.error;
  await purgeMyFiles(userId);
  try {
    await beforeDelete?.();
  } catch {
    /* не страшно */
  }
  const { error } = await supabase.rpc("delete_my_account", { _check_only: false });
  if (error) throw error;
};

// ───────────── Игры в чате ─────────────
// Все изменения идут через функции сервера: он сам проверяет очередь хода и правила (см. supabase/games.sql).

export const gameCreate = async (chatId: string, kind: GameKind): Promise<string> => {
  if (!isSupabaseConfigured) throw new Error("Игры работают только при подключении к серверу");
  const { data, error } = await supabase.rpc("game_create", { _chat: chatId, _kind: kind });
  if (error) throw error;
  return data as string;
};

export const gameGet = async (id: string): Promise<Game | null> => {
  const { data, error } = await supabase.from("games").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Game | null) || null;
};

const gameRpc = async (fn: string, args: Record<string, unknown>): Promise<Game> => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as Game;
};

export const gameJoin = (id: string) => gameRpc("game_join", { _id: id });
/** Морской бой: сохранить свою расстановку (клетки каждого корабля). Сервер проверяет правила. */
export const gamePlace = (id: string, ships: number[][]) => gameRpc("game_place", { _id: id, _ships: ships });
/** Моя расстановка кораблей: сервер отдаёт только мою, чужой не видно никому. */
export const gameMyFleet = async (id: string): Promise<number[][] | null> => {
  const { data, error } = await supabase.from("game_secrets").select("ships").eq("game_id", id).maybeSingle();
  if (error) throw error;
  return ((data as any)?.ships as number[][]) || null;
};
export const gameMove = (id: string, move: Record<string, unknown>) => gameRpc("game_move", { _id: id, _move: move });
export const gameResign = (id: string) => gameRpc("game_resign", { _id: id });
export const gameCancel = (id: string) => gameRpc("game_cancel", { _id: id });
/** Шахматы: ничья по согласию. offer — предложить, accept — принять, decline — отклонить, cancel — забрать своё предложение. */
export const gameDraw = (id: string, action: "offer" | "accept" | "decline" | "cancel") => gameRpc("game_draw", { _id: id, _action: action });

// Рейтинг и достижения (supabase/game_stats.sql). Если файл ещё не выполнен на сервере, вместо ошибки получаем пустой ответ.
export const gameStatsOf = async (userIds: string[]): Promise<GameStat[]> => {
  if (!isSupabaseConfigured || userIds.length === 0) return [];
  const { data, error } = await supabase.from("game_stats").select("*").in("user_id", userIds);
  if (error) return [];
  return (data as GameStat[]) || [];
};
export const gameAchievementsOf = async (userId: string): Promise<string[]> => {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.from("game_achievements").select("code").eq("user_id", userId);
  if (error) return [];
  return ((data as { code: string }[]) || []).map((r) => r.code);
};
export const gameResultOf = async (gameId: string, userId: string): Promise<GameResultRow | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.from("game_results").select("*").eq("game_id", gameId).eq("user_id", userId).maybeSingle();
  if (error) return null;
  return (data as GameResultRow | null) || null;
};
/** Таблица лидеров: вид игры или null («все игры»: по числу побед). */
export const gameLeaderboard = async (kind: GameKind | null, limit = 30): Promise<LeaderRow[]> => {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc("game_leaderboard", { _kind: kind, _limit: limit });
  if (error) return [];
  return (data as LeaderRow[]) || [];
};
// Соревнования-турниры (supabase/tournaments.sql) и Avix (supabase/avix.sql). Если файл ещё не выполнен на сервере, вместо ошибки получаем пустой ответ.
/** Состояние соревнования. Заодно двигает сроки на сервере: закрывает запись, запускает матчи, засчитывает неявки. */
export const tourneyCurrent = async (): Promise<TourneyInfo | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc("tourney_current");
  if (error || !data) return null;
  return data as TourneyInfo;
};
/** Записаться на соревнование в выбранной игре (или перейти в другую). Возвращает свежее состояние. */
export const tourneyJoin = async (game: TourneyGame): Promise<TourneyInfo> => {
  const { data, error } = await supabase.rpc("tourney_join", { _game: game });
  if (error) throw new Error(error.message || "Не удалось записаться");
  return data as TourneyInfo;
};
export const tourneyLeave = async (): Promise<TourneyInfo> => {
  const { data, error } = await supabase.rpc("tourney_leave");
  if (error) throw new Error(error.message || "Не получилось отказаться");
  return data as TourneyInfo;
};
export const tourneyBracket = async (game: TourneyGame, tourneyId?: number | null): Promise<TourneyBracket | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc("tourney_bracket", { _game: game, _tid: tourneyId ?? null });
  if (error || !data) return null;
  return data as TourneyBracket;
};
/** Просит сервер разослать накопившиеся уведомления турнира (Edge Function notify, тип «tournament»). */
export const tourneyPush = async (): Promise<void> => {
  if (!isSupabaseConfigured) return;
  try {
    await supabase.functions.invoke("notify", { body: { type: "tournament" } });
  } catch {
    /* уведомление — приятное дополнение, ошибки молча пропускаем */
  }
};
export const tourneyPrizesUnseen = async (): Promise<TourneyPrizeNote[]> => {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase.rpc("tourney_prizes_unseen");
  if (error) return [];
  return (data as TourneyPrizeNote[]) || [];
};
export const tourneyPrizesSeen = async (): Promise<void> => {
  if (!isSupabaseConfigured) return;
  await supabase.rpc("tourney_prizes_seen");
};
/** Панель владельца: запуск и отмена соревнований (supabase/tournaments.sql, раздел 7). */
export const adminTourneyOverview = async (): Promise<AdminTourneyOverview> => {
  const { data, error } = await supabase.rpc("admin_tourney_overview");
  if (error) throw new Error(error.message || "Не удалось загрузить соревнования");
  return data as AdminTourneyOverview;
};
export const adminTourneyStart = async (kind: TourneyKind): Promise<void> => {
  const { error } = await supabase.rpc("admin_tourney_start", { _kind: kind });
  if (error) throw new Error(error.message || "Не удалось запустить соревнование");
};
export const adminTourneyCancel = async (): Promise<void> => {
  const { error } = await supabase.rpc("admin_tourney_cancel");
  if (error) throw new Error(error.message || "Не удалось отменить соревнование");
};
export const avixBalance = async (): Promise<number | null> => {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc("avix_balance");
  if (error) return null;
  return Number(data) || 0;
};
/** Обмен Avix на Pro. Цену проверяет сервер. Возвращает новый баланс или текст ошибки. */
export const avixBuyPro = async (days: number): Promise<{ balance?: number; error?: string }> => {
  if (!isSupabaseConfigured) return { error: "Нет связи с сервером" };
  const { data, error } = await supabase.rpc("avix_buy_pro", { _days: days });
  if (error) return { error: error.message || "Не получилось обменять" };
  return { balance: Number((data as { balance: number }).balance) };
};
/** Игры для компании: создатель начинает игру, когда все собрались. */
export const partyStart = (id: string) => gameRpc("party_start", { _id: id });
/** Исключить игрока, который долго не ходит (сервер сам проверяет, что прошло полторы минуты). */
export const partyKick = (id: string) => gameRpc("party_kick", { _id: id });
/** Что знает про мафию именно этот игрок: роль, напарники по мафии, результаты проверок шерифа. Чужое сервер не отдаёт. */
export interface MafiaMe {
  role: string;
  mates: string[];
  /** выбор напарников этой ночью: кто → кого */
  mp: Record<string, string>;
  /** проверки шерифа: кого проверил → мафия ли он */
  checks: Record<string, boolean>;
  /** кого лечил доктор прошлой ночью */
  last: string | null;
  /** в каком круге я уже сделал ночной выбор */
  act: number;
  pick: string | null;
}
export const partyMyRole = async (id: string): Promise<MafiaMe | null> => {
  const { data, error } = await supabase.from("game_private").select("data").eq("game_id", id).maybeSingle();
  if (error) throw error;
  const d: any = (data as any)?.data;
  if (!d || typeof d.role !== "string") return null;
  return {
    role: d.role,
    mates: Array.isArray(d.mates) ? d.mates.filter((x: any) => typeof x === "string") : [],
    mp: d.mp && typeof d.mp === "object" ? d.mp : {},
    checks: d.checks && typeof d.checks === "object" ? d.checks : {},
    last: typeof d.last === "string" ? d.last : null,
    act: Number(d.act) || 0,
    pick: typeof d.pick === "string" ? d.pick : null,
  };
};
/** Мои карты: сервер отдаёт только мои, чужие не видны никому. */
export const partyMyHand = async (id: string): Promise<{ hand: string[]; drew: string | null } | null> => {
  const { data, error } = await supabase.from("game_private").select("data").eq("game_id", id).maybeSingle();
  if (error) throw error;
  const d: any = (data as any)?.data;
  if (!d) return null;
  return { hand: Array.isArray(d.hand) ? d.hand.filter((x: any) => typeof x === "string") : [], drew: typeof d.drew === "string" ? d.drew : null };
};
