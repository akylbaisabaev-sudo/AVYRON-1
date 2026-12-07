import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { RealtimeChannel } from "@supabase/supabase-js";
import { Attachment, BlockedUser, CallLog, Chat, ChatFolder, ChatNotifyPref, FolderIcon, ForwardedFrom, hasPremium, Message, MessageStatus, NotifySound, Profile, Story, StoryMedia } from "../types";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import * as api from "../lib/api";
import { cleanupOldStoryFiles, isAbortError, uploadFile } from "../lib/upload";
import { beginUpload, endUpload, finishItem, reportProgress } from "../lib/uploadStore";
import { uuidv4 } from "../lib/uuid";
import { stickerPreview } from "../lib/stickers";
import { PendingAttachment } from "../lib/pickFiles";
import {
  AUTO_REPLIES,
  DEMO_CALLS,
  DEMO_CONTACTS,
  DEMO_STORIES,
  INITIAL_DEMO_CHATS,
  INITIAL_DEMO_MESSAGES,
} from "../lib/mockData";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";
import { appInFocus, playMessageSound, playNotifySound, setAppBadge, setTabTitle, showNotice } from "../lib/notify";
import { pushNewMessage } from "../lib/push";

/** @deprecated оставлено для совместимости; используйте PendingAttachment */
export interface PendingImage {
  uri: string;
  base64?: string | null;
  mimeType?: string | null;
}

export type { PendingAttachment } from "../lib/pickFiles";

export type ConnectionState = "online" | "connecting" | "offline";

/** Что нужно, чтобы повторить отправку сообщения. */
interface PendingSend {
  chatId: string;
  text: string;
  atts: PendingAttachment[];
  replyToId?: string;
  /** пересылка: автор оригинала и уже загруженные вложения */
  forwardedFrom?: ForwardedFrom;
  preAtts?: Attachment[];
  /** «паспорт» сообщения: повторная отправка с ним не создаёт дубль на сервере */
  clientId?: string;
  /** уже загруженные файлы (localId -> вложение): при повторе заливаем только недостающие */
  uploaded?: Record<string, Attachment>;
}

/** Подтверждения получателей: до какого момента сообщения получены и прочитаны. */
export interface ChatReceipt {
  delivered: string | null;
  read: string | null;
}

export interface SendOptions {
  forwardedFrom?: ForwardedFrom;
  /** уже загруженные вложения (при пересылке) */
  existingAttachments?: Attachment[];
}

export type PinResult = "pinned" | "unpinned" | "denied" | "unsupported" | "error";
export type EditResult = "ok" | "conflict" | "error";
export type DeleteScope = "all" | "me";

/** Короткая подпись вложения для списка чатов и уведомлений. */
export const attachmentLabel = (atts?: Attachment[] | null): string => {
  if (!atts || !atts.length) return "";
  const a = atts[0];
  const more = atts.length > 1 ? ` +${atts.length - 1}` : "";
  if (a.type === "image") return `📷 Фото${more}`;
  if (a.type === "video") return a.round ? `⭕ Видеосообщение${more}` : `🎬 Видео${more}`;
  if (a.type === "voice") return `🎤 Голосовое${more}`;
  if (a.type === "contact") return `👤 Контакт${more}`;
  if (a.type === "location") return `📍 Геопозиция${more}`;
  if (a.type === "game") return `🎮 ${a.name || "Игра"}${more}`;
  if (a.type === "watch") return `🎬 Смотрим вместе${more}`;
  return `📎 ${a.name || "Файл"}${more}`;
};

interface ChatContextType {
  chats: Chat[];
  activeChat: Chat | null;
  messagesByChat: Record<string, Message[]>;
  contacts: Profile[];
  calls: CallLog[];
  stories: Story[];
  typing: Record<string, string | undefined>;
  onlineIds: Set<string>;
  isLoadingChats: boolean;
  isLoadingMessages: boolean;
  lastError: string | null;
  /** состояние связи: в сети / подключение… / нет сети */
  connection: ConnectionState;
  /** открыть чат и прокрутить к конкретному сообщению (из поиска) */
  focusMessage: (chat: Chat, messageId: string) => void;
  /** какое сообщение нужно подсветить в активном чате (и сбросить после) */
  pendingFocus: { chatId: string; messageId: string } | null;
  clearFocus: () => void;
  setActiveChat: (chat: Chat | null) => void;
  openChatById: (chatId: string) => Promise<void>;
  sendMessage: (chatId: string, content: string, attachments?: PendingAttachment[] | null, replyToId?: string, opts?: SendOptions) => Promise<void>;
  /** изменить текст своего сообщения (без создания нового) */
  editMessage: (chatId: string, messageId: string, text: string) => Promise<EditResult>;
  /** переслать сообщения в другие чаты */
  forwardMessages: (chatIds: string[], messages: Message[]) => Promise<void>;
  /** закреплённые сообщения: id чата -> id сообщений */
  pinsByChat: Record<string, string[]>;
  togglePinMessage: (chatId: string, messageId: string) => Promise<PinResult>;
  /** до какого момента получатели получили и прочитали сообщения */
  receipts: Record<string, ChatReceipt>
  /** повторить отправку неотправленного сообщения */
  retryMessage: (chatId: string, messageId: string) => void;
  /** отменить отправку (файлы ещё грузятся или сообщение не ушло) */
  cancelSend: (chatId: string, messageId: string) => void;
  toggleReaction: (chatId: string, messageId: string, emoji: string) => void;
  /** теги сообщения в «Избранном» (AVYRON Premium) */
  setMessageTags: (chatId: string, messageId: string, tags: string[]) => Promise<void>;
  /** «all» — удалить у всех (только свои), «me» — скрыть только у себя */
  deleteMessage: (chatId: string, messageId: string, scope?: DeleteScope) => Promise<boolean>;
  createDirectChat: (targetUser: Profile) => Promise<Chat | null>;
  createGroup: (title: string, type: "group" | "channel", members: Profile[]) => Promise<Chat | null>;
  openSavedMessages: () => Promise<void>;
  leaveChat: (chatId: string) => Promise<void>;
  markChatAsRead: (chatId: string) => void;
  togglePin: (chatId: string) => void;
  toggleMute: (chatId: string) => void;
  notifyTyping: (chatId: string) => void;
  searchPeople: (q: string) => Promise<Profile[]>;
  /** сохранить человека в свои контакты */
  addContact: (p: Profile) => Promise<void>;
  /** убрать из контактов тех, кого добавили вручную (с кем есть переписка — остаются) */
  removeContact: (id: string) => Promise<void>;
  /** своё имя для человека, видно только мне; пустая строка — вернуть настоящее */
  renameContact: (p: Profile, name: string) => Promise<void>;
  publishStory: (text: string, emoji: string, gradient: [string, string], media?: StoryMedia) => Promise<void>;
  markStorySeen: (storyId: string) => void;
  /** обновить истории с сервера (нужно, чтобы автор видел свежий список просмотров) */
  refreshStories: () => Promise<Story[]>;
  refreshChats: () => Promise<void>;
  /** пер-чатовые настройки уведомлений */
  notifyPrefs: Record<string, ChatNotifyPref>;
  /** обновить настройку уведомлений для чата */
  updateNotifyPref: (chatId: string, patch: Partial<Omit<ChatNotifyPref, "chat_id">>) => Promise<void>;
  /** пользовательские папки с чатами */
  customFolders: ChatFolder[];
  createCustomFolder: (name: string, icon: FolderIcon, color: string) => Promise<string>;
  updateCustomFolder: (id: string, patch: Partial<Pick<ChatFolder, "name" | "icon" | "color">>) => Promise<void>;
  deleteCustomFolder: (id: string) => Promise<void>;
  setFolderChats: (folderId: string, chatIds: string[]) => Promise<void>;
  /** люди, которых я заблокировал */
  blockedUsers: BlockedUser[];
  blockedIds: Set<string>;
  /** заблокировать человека: он не сможет писать и звонить мне, а его сообщения в группах скрываются */
  blockUser: (p: Pick<Profile, "id" | "username" | "display_name" | "avatar_url">) => Promise<boolean>;
  unblockUser: (userId: string) => Promise<boolean>;
  /** пожаловаться на сообщение, человека или чат; true — жалоба принята сервером */
  reportContent: (input: api.ReportInput) => Promise<boolean>;
}

const ChatContext = createContext<ChatContextType>({} as ChatContextType);

/** Сохранённый контакт: настоящий профиль + имя, которое дал сам пользователь. */
interface SavedContact {
  profile: Profile;
  custom_name: string | null;
}

const demoSaved = (): Record<string, SavedContact> => {
  const m: Record<string, SavedContact> = {};
  DEMO_CONTACTS.forEach((p) => {
    m[p.id] = { profile: p, custom_name: null };
  });
  return m;
};

const sortChats = (list: Chat[]) =>
  [...list].sort((a, b) => {
    if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1;
    const ta = new Date(a.last_message?.created_at || a.updated_at).getTime();
    const tb = new Date(b.last_message?.created_at || b.updated_at).getTime();
    return tb - ta;
  });

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isDemoMode } = useAuth();
  const { showToast } = useToast();
  const live = isSupabaseConfigured && !isDemoMode && !!user;

  // Демо-данные (Анна, Мама…) — только в демо-сборке без Supabase. В реальном режиме до прихода
  // данных с сервера списки пустые: иначе при запуске на долю секунды мелькают выдуманные люди.
  const demoBuild = !isSupabaseConfigured;
  const [chatsRaw, setChats] = useState<Chat[]>(demoBuild ? INITIAL_DEMO_CHATS : []);
  const [messagesByChat, setMessagesByChat] = useState<Record<string, Message[]>>(demoBuild ? INITIAL_DEMO_MESSAGES : {});
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [savedContacts, setSavedContacts] = useState<Record<string, SavedContact>>(() => (demoBuild ? demoSaved() : {}));
  const [stories, setStories] = useState<Story[]>(demoBuild ? DEMO_STORIES : []);
  const [typing, setTyping] = useState<Record<string, string | undefined>>({});
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  // Режим невидимки: скрыл свой статус без Premium — не видишь и чужой (как в Telegram).
  // С Premium скрытый статус не мешает видеть других.
  const statusBlind = user?.show_last_seen === false && !hasPremium(user);
  const visibleOnline = useMemo(() => (statusBlind ? new Set<string>() : onlineIds), [statusBlind, onlineIds]);
  const presenceRef = useRef<RealtimeChannel | null>(null);
  const showSeenRef = useRef(true);
  showSeenRef.current = user?.show_last_seen !== false;
  useEffect(() => {
    const ch = presenceRef.current;
    if (!ch) return;
    if (user?.show_last_seen === false) ch.untrack();
    else ch.track({ at: Date.now() });
  }, [user?.show_last_seen]);
  // пока идёт вход и первая загрузка, показываем «загрузку», а не пустой список
  const [isLoadingChats, setIsLoadingChats] = useState(isSupabaseConfigured);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("online");
  const [pendingFocus, setPendingFocus] = useState<{ chatId: string; messageId: string } | null>(null);
  const [notifyPrefs, setNotifyPrefs] = useState<Record<string, ChatNotifyPref>>({});
  // Подписка на новые сообщения создаётся один раз при входе и «застывает» с тогдашними значениями,
  // поэтому свежие настройки уведомлений и список чатов она берёт из ref.
  const notifyPrefsRef = useRef(notifyPrefs);
  notifyPrefsRef.current = notifyPrefs;
  const chatsRawRef = useRef(chatsRaw);
  chatsRawRef.current = chatsRaw;
  const [customFolders, setCustomFolders] = useState<ChatFolder[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const blockedIds = useMemo(() => new Set(blockedUsers.map((b) => b.id)), [blockedUsers]);
  const blockedIdsRef = useRef(blockedIds);
  blockedIdsRef.current = blockedIds;
  const [pinsByChat, setPinsByChat] = useState<Record<string, string[]>>({});
  const [receipts, setReceipts] = useState<Record<string, ChatReceipt>>({});
  /** сообщения, которые я скрыл только у себя */
  const hiddenIds = useRef<Set<string>>(new Set());
  const deliveredMarked = useRef<Record<string, number>>({});
  const deliveredUnsupported = useRef(false);
  const refreshReceiptsRef = useRef<(list: Chat[]) => void>(() => {});
  const pinsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hiddenReady = useRef<Promise<void>>(Promise.resolve());
  const pinsUnsupported = useRef(false);

  /** застрявшие сообщения: tempId -> что отправляли */
  const pendingSends = useRef<Record<string, PendingSend>>({});
  /** отправки, которые идут прямо сейчас (защита от двойного запуска) и способ их прервать */
  const inFlight = useRef(new Set<string>());
  const abortCtl = useRef<Record<string, AbortController>>({});
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeChatId;
  const liveRef = useRef(live);
  liveRef.current = live;
  const loadedChats = useRef<Set<string>>(new Set());
  const profileCache = useRef<Record<string, Profile>>({});
  const chatChannel = useRef<RealtimeChannel | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ───────────────────────── производные данные ─────────────────────────────

  /** id человека -> имя, которое дал ему сам пользователь */
  const nameMap = useMemo(() => {
    const m: Record<string, string> = {};
    Object.values(savedContacts).forEach(({ profile, custom_name }) => {
      if (custom_name) m[profile.id] = custom_name;
    });
    return m;
  }, [savedContacts]);
  const nameMapRef = useRef(nameMap);
  nameMapRef.current = nameMap;

  /** подставляет своё имя для знакомого (если задано) */
  const named = useCallback(
    (p: Profile): Profile => {
      const mine = nameMap[p.id];
      return mine ? { ...p, display_name: mine, original_name: p.original_name ?? p.display_name } : p;
    },
    [nameMap]
  );

  const chats = useMemo(() => {
    const prepared = chatsRaw.map((c) => {
      let next = c;
      if (c.other_user) {
        const other = named({
          ...c.other_user,
          is_online: visibleOnline.has(c.other_user.id),
          last_seen: statusBlind ? undefined : c.other_user.last_seen,
        });
        next = { ...next, other_user: other };
        if (c.type === "direct" && nameMap[other.id]) next = { ...next, title: nameMap[other.id] };
      }
      if (c.members && c.members.length) next = { ...next, members: c.members.map(named) };
      const lm = c.last_message;
      if (lm && nameMap[lm.sender_id]) {
        next = {
          ...next,
          last_message: { ...lm, sender: { ...(lm.sender || {}), display_name: nameMap[lm.sender_id] } as Profile },
        };
      }
      // галочки у последнего своего сообщения — только по подтверждениям от получателей
      const mine = next.last_message;
      if (mine && user && mine.sender_id === user.id && mine.status !== "sending" && mine.status !== "failed") {
        const rc = receipts[c.id];
        const t = new Date(mine.created_at).getTime();
        const readAt = rc?.read ?? c.others_read_at;
        const st: MessageStatus = readAt && t <= new Date(readAt).getTime() ? "read" : rc?.delivered && t <= new Date(rc.delivered).getTime() ? "delivered" : "sent";
        if (mine.status !== st) next = { ...next, last_message: { ...mine, status: st, is_read: st === "read" } };
      }
      return next;
    });
    return sortChats(prepared);
  }, [chatsRaw, visibleOnline, statusBlind, named, nameMap, receipts, user?.id]);

  /** сообщения с именами отправителей так, как их видит сам пользователь */
  const messagesNamed = useMemo(() => {
    const hasNames = Object.keys(nameMap).length > 0;
    if (!hasNames && !blockedIds.size) return messagesByChat;
    const direct = new Set(chatsRaw.filter((c) => c.type === "direct").map((c) => c.id));
    const out: Record<string, Message[]> = {};
    Object.entries(messagesByChat).forEach(([chatId, list]) => {
      // В группах и каналах сообщения заблокированных скрываем. В личном чате история остаётся: она ваша общая.
      const visible = blockedIds.size && !direct.has(chatId) ? list.filter((m) => !blockedIds.has(m.sender_id)) : list;
      out[chatId] = hasNames
        ? visible.map((m) => (m.sender && nameMap[m.sender_id] ? { ...m, sender: { ...m.sender, display_name: nameMap[m.sender_id] } } : m))
        : visible;
    });
    return out;
  }, [messagesByChat, nameMap, blockedIds, chatsRaw]);

  const storiesNamed = useMemo(
    () => stories.map((st) => (st.user && nameMap[st.user.id] ? { ...st, user: named(st.user) } : st)),
    [stories, nameMap, named]
  );

  const activeChat = useMemo(() => chats.find((c) => c.id === activeChatId) || null, [chats, activeChatId]);

  /**
   * Контакты = люди, с которыми есть личная переписка (хоть одно сообщение),
   * плюс те, кого пользователь добавил или переименовал вручную.
   */
  const contactsWithPresence = useMemo(() => {
    const map = new Map<string, Profile>();
    Object.values(savedContacts).forEach(({ profile, custom_name }) => {
      map.set(profile.id, {
        ...profile,
        display_name: custom_name || profile.display_name,
        original_name: custom_name ? profile.display_name : undefined,
        is_contact: true,
      });
    });
    chatsRaw.forEach((c) => {
      const o = c.other_user;
      if (c.type === "direct" && o && c.last_message && !map.has(o.id)) map.set(o.id, { ...named(o), is_contact: true });
    });
    return Array.from(map.values()).map((p) => ({ ...p, is_online: visibleOnline.has(p.id) }));
  }, [savedContacts, chatsRaw, visibleOnline, named]);

  // ─────────────────────────── вспомогательное ──────────────────────────────

  const updateChat = useCallback(
    (chatId: string, patch: (c: Chat) => Chat) => setChats((prev) => prev.map((c) => (c.id === chatId ? patch(c) : c))),
    []
  );

  const appendMessage = useCallback((chatId: string, m: Message) => {
    setMessagesByChat((prev) => {
      const list = prev[chatId] || [];
      if (list.some((x) => x.id === m.id)) return prev;
      return { ...prev, [chatId]: [...list, m] };
    });
  }, []);

  const cacheProfiles = (list: (Profile | undefined)[]) => {
    list.forEach((p) => {
      if (p?.id) profileCache.current[p.id] = p;
    });
  };

  const getProfile = async (id: string): Promise<Profile | undefined> => {
    if (profileCache.current[id]) return profileCache.current[id];
    const { data } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
    if (data) profileCache.current[id] = data as Profile;
    return (data as Profile) || undefined;
  };

  /** Сообщаем серверу, что это устройство получило сообщения чата (не чаще раза в 2 секунды на чат). */
  const markDelivered = (chatId: string) => {
    if (!liveRef.current || deliveredUnsupported.current) return;
    const now = Date.now();
    if (now - (deliveredMarked.current[chatId] || 0) < 2000) return;
    deliveredMarked.current[chatId] = now;
    Promise.resolve(api.markChatDeliveredRemote(chatId))
      .then(({ error }) => {
        // функции ещё нет на сервере (не выполнен supabase/chat_features.sql) — больше не пытаемся
        if (error) deliveredUnsupported.current = true;
      })
      .catch(() => {});
  };

  refreshReceiptsRef.current = (list: Chat[]) => {
    if (!liveRef.current || !user) return;
    const ids = list
      .filter((c) => (c.last_message?.sender_id === user.id && c.type !== "channel") || c.id === activeIdRef.current)
      .map((c) => c.id)
      .slice(0, 60);
    if (!ids.length) return;
    api
      .fetchReceipts(ids, user.id)
      .then((r) => setReceipts((prev) => ({ ...prev, ...r })))
      .catch(() => {});
  };

  const refreshChats = useCallback(async () => {
    if (!liveRef.current) return;
    try {
      const list = await api.fetchMyChats();
      setChats(list);
      list.forEach((c) => cacheProfiles([c.other_user, ...(c.members || [])]));
      refreshReceiptsRef.current(list);
      // устройство получателя подтверждает получение: сообщения, пришедшие пока приложение было закрыто
      list.forEach((c) => {
        if (c.unread_count > 0) markDelivered(c.id);
      });
      setLastError(null);
    } catch (err: any) {
      console.warn("Не удалось загрузить чаты:", err?.message || err);
      setLastError(err?.message || "Не удалось загрузить чаты");
    } finally {
      setIsLoadingChats(false);
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => refreshChats(), 350);
  }, [refreshChats]);

  /** Закреплённые сообщения всех чатов. Без таблицы chat_pins (SQL не выполнен) закрепа просто нет. */
  const reloadPins = useCallback(async () => {
    if (!liveRef.current) return;
    try {
      setPinsByChat(await api.fetchPins());
      pinsUnsupported.current = false;
    } catch (err: any) {
      pinsUnsupported.current = true;
      console.warn("Закрепы недоступны:", err?.message || err);
    }
  }, []);

  const schedulePins = useCallback(() => {
    if (pinsTimer.current) clearTimeout(pinsTimer.current);
    pinsTimer.current = setTimeout(() => reloadPins(), 250);
  }, [reloadPins]);

  /** Загрузить пользовательские папки с сервера (RPC get_my_folders). */
  const reloadFolders = useCallback(async () => {
    if (!liveRef.current || !user) {
      setCustomFolders([]);
      return;
    }
    try {
      const { data, error } = await supabase.rpc("get_my_folders");
      if (error) throw error;
      setCustomFolders(
        (data || []).map((f: any) => ({
          id: f.id,
          name: f.name,
          icon: (f.icon || "folder") as FolderIcon,
          color: f.color || "#3B82F6",
          position: f.position ?? 0,
          chat_ids: (f.chat_ids || []).filter(Boolean),
        }))
      );
    } catch (err) {
      console.warn("Не удалось загрузить папки:", err);
    }
  }, [user?.id]);

  // ─────────────────── первичная загрузка и realtime-подписки ───────────────

  useEffect(() => {
    if (!live || !user) {
      if (!isSupabaseConfigured || isDemoMode) {
        // демо-режим: показываем заготовки
        setChats(INITIAL_DEMO_CHATS);
        setMessagesByChat(INITIAL_DEMO_MESSAGES);
        setSavedContacts(demoSaved());
        setStories(DEMO_STORIES);
        setIsLoadingChats(false);
      } else {
        // не вошли (или вышли): чужих данных не оставляем
        setChats([]);
        setMessagesByChat({});
        setSavedContacts({});
        setStories([]);
        setBlockedUsers([]);
        setIsLoadingChats(true);
      }
      return;
    }

    setIsLoadingChats(true);
    refreshChats();
    setSavedContacts({});
    api
      .fetchContacts()
      .then((rows) => {
        const m: Record<string, SavedContact> = {};
        rows.forEach((r) => {
          m[r.profile.id] = r;
          cacheProfiles([r.profile]);
        });
        setSavedContacts(m);
      })
      .catch((e) => console.warn("Не удалось загрузить контакты:", e?.message || e));
    api.fetchStories(user.id).then(setStories).catch(() => {});
    api.fetchMyBlocks().then(setBlockedUsers).catch(() => {});
    hiddenReady.current = api
      .fetchHiddenIds()
      .then((s) => {
        hiddenIds.current = s;
      })
      .catch(() => {});
    reloadPins();
    // Загружаем пер-чатовые настройки уведомлений
    api.fetchNotifyPrefs().then((prefs) => {
      const map: Record<string, ChatNotifyPref> = {};
      prefs.forEach((p) => { map[p.chat_id] = p; });
      setNotifyPrefs(map);
    }).catch(() => {});
    // Загружаем пользовательские папки
    reloadFolders();

    // Живые сообщения и реакции. RLS сам отдаёт только наши чаты.
    const dataChannel = supabase
      .channel("nova-db")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (payload) => {
        const row: any = payload.new;
        scheduleRefresh();

        const mine = row.sender_id === user.id;
        const sender = row.sender_id ? await getProfile(row.sender_id) : undefined;

        // Чат уже открывали — дорисовываем сообщение сразу.
        if (loadedChats.current.has(row.chat_id)) {
          appendMessage(row.chat_id, api.rowToMessage({ ...row, sender }));
        }

        if (mine) return;
        markDelivered(row.chat_id);

        // заблокированный человек в группе: ни звука, ни уведомления
        if (row.sender_id && blockedIdsRef.current.has(row.sender_id)) return;

        // Человек смотрит именно в этот чат — просто отмечаем прочитанным.
        if (activeIdRef.current === row.chat_id && appInFocus()) {
          api.markChatReadRemote(row.chat_id).then(() => {});
          return;
        }

        // Пер-чатовые настройки уведомлений. Заглушить чат можно двумя способами — «Без звука» в меню чата
        // и переключателем в настройках уведомлений чата; действуют оба.
        const chatPref = notifyPrefsRef.current[row.chat_id];
        const isMuted = !!chatPref?.muted || !!chatsRawRef.current.find((c) => c.id === row.chat_id)?.is_muted;

        if (isMuted) return; // чат заглушён — ни звука, ни уведомления

        // Звук: берём из пер-чатовой настройки, иначе стандартный
        const soundKey = chatPref?.sound || "default";
        playNotifySound(soundKey as any);

        if (!appInFocus()) {
          const name = (sender?.id && nameMapRef.current[sender.id]) || sender?.display_name || "Новое сообщение";
          const showPreview = chatPref?.show_preview !== false;
          const text = showPreview
            ? (stickerPreview(row.content?.trim()) || attachmentLabel(row.attachments))
            : "Новое сообщение";
          showNotice({ title: name, body: text.slice(0, 140), tag: `nova-msg-${row.chat_id}` });
        }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, (payload) => {
        const row: any = payload.new;
        if (row.deleted_at) {
          setMessagesByChat((prev) => ({
            ...prev,
            [row.chat_id]: (prev[row.chat_id] || []).filter((m) => m.id !== row.id),
          }));
          scheduleRefresh();
        } else {
          // изменили текст или теги (в том числе на другом устройстве)
          setMessagesByChat((prev) => {
            const list = prev[row.chat_id];
            if (!list) return prev;
            return {
              ...prev,
              [row.chat_id]: list.map((m) =>
                m.id !== row.id
                  ? m
                  : {
                      ...m,
                      content: typeof row.content === "string" ? row.content : m.content,
                      edited_at: row.edited_at ?? m.edited_at ?? null,
                      tags: Array.isArray(row.tags) ? (row.tags.length ? row.tags : undefined) : m.tags,
                    }
              ),
            };
          });
          if (typeof row.content === "string") {
            updateChat(row.chat_id, (c) => (c.last_message && c.last_message.id === row.id ? { ...c, last_message: { ...c.last_message, content: row.content } } : c));
          }
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_pins" }, () => schedulePins())
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, async (payload) => {
        const id = (payload.new as any)?.message_id || (payload.old as any)?.message_id;
        if (!id) return;
        const fresh = await api.fetchMessageById(id);
        if (!fresh) return;
        setMessagesByChat((prev) => ({
          ...prev,
          [fresh.chat_id]: (prev[fresh.chat_id] || []).map((m) => (m.id === fresh.id ? { ...m, reactions: fresh.reactions } : m)),
        }));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_members" }, () => scheduleRefresh())
      .subscribe((status) => {
        // Состояние связи берём из статуса канала реального времени.
        const nav: any = (globalThis as any).navigator;
        const browserOffline = nav && typeof nav.onLine === "boolean" && !nav.onLine;
        if (status === "SUBSCRIBED") {
          setConnection("online");
          // связь вернулась — досылаем застрявшие сообщения и освежаем чаты
          flushPendingSends();
          refreshChats();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnection(browserOffline ? "offline" : "connecting");
        }
      });

    // Кто сейчас в сети
    const presence = supabase.channel("nova-presence", { config: { presence: { key: user.id } } });
    presenceRef.current = presence;
    presence
      .on("presence", { event: "sync" }, () => setOnlineIds(new Set(Object.keys(presence.presenceState()))))
      .subscribe(async (status) => {
        // скрыл статус — других видим, но сами в списке «в сети» не появляемся
        if (status === "SUBSCRIBED" && showSeenRef.current) await presence.track({ at: Date.now() });
      });

    // Быстрая реакция на сеть браузера (не ждём таймаутов канала).
    const g: any = globalThis as any;
    const goOffline = () => setConnection("offline");
    const goOnline = () => {
      setConnection("connecting");
      flushPendingSends();
      refreshChats();
    };
    g.addEventListener?.("offline", goOffline);
    g.addEventListener?.("online", goOnline);
    if (g.navigator && g.navigator.onLine === false) setConnection("offline");

    return () => {
      supabase.removeChannel(dataChannel);
      supabase.removeChannel(presence);
      presenceRef.current = null;
      g.removeEventListener?.("offline", goOffline);
      g.removeEventListener?.("online", goOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, user?.id]);

  // Канал активного чата: «печатает…»
  useEffect(() => {
    if (chatChannel.current) {
      supabase.removeChannel(chatChannel.current);
      chatChannel.current = null;
    }
    if (!live || !activeChatId || !user) return;

    const ch = supabase.channel(`nova-chat-${activeChatId}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      const { user_id, name } = payload as { user_id: string; name: string };
      if (user_id === user.id) return;
      setTyping((t) => ({ ...t, [activeChatId]: name }));
      if (typingTimers.current[activeChatId]) clearTimeout(typingTimers.current[activeChatId]);
      typingTimers.current[activeChatId] = setTimeout(
        () => setTyping((t) => ({ ...t, [activeChatId]: undefined })),
        3500
      );
    }).subscribe();
    chatChannel.current = ch;

    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, activeChatId, user?.id]);

  // ──────────────────────────── действия ────────────────────────────────────

  const loadMessages = useCallback(
    async (chatId: string, silent = false) => {
      if (!liveRef.current) return;
      // Тихое обновление (чат уже открыт из кэша) не показывает спиннер.
      if (!silent) setIsLoadingMessages(true);
      try {
        await hiddenReady.current;
        const list = (await api.fetchMessages(chatId)).filter((m) => !hiddenIds.current.has(m.id));
        cacheProfiles(list.map((m) => m.sender));
        loadedChats.current.add(chatId);
        setMessagesByChat((prev) => {
          // Не теряем застрявшие (неотправленные) сообщения при обновлении.
          const pending = (prev[chatId] || []).filter((m) => m.status === "failed" || m.status === "sending");
          const ids = new Set(list.map((m) => m.id));
          const keep = pending.filter((m) => !ids.has(m.id));
          return { ...prev, [chatId]: [...list, ...keep] };
        });
      } catch (err: any) {
        console.warn("Не удалось загрузить сообщения:", err?.message || err);
        if (!silent) setLastError(err?.message || "Не удалось загрузить сообщения");
      } finally {
        if (!silent) setIsLoadingMessages(false);
      }
    },
    []
  );

  // Непрочитанные — числом на иконке и в заголовке вкладки.
  useEffect(() => {
    const total = chatsRaw.reduce((sum, c) => sum + (c.unread_count || 0), 0);
    setAppBadge(total);
    setTabTitle(total);
  }, [chatsRaw]);

  const setActiveChat = useCallback(
    (chat: Chat | null) => {
      if (chat) {
        setChats((prev) => (prev.some((c) => c.id === chat.id) ? prev : [chat, ...prev]));
        setActiveChatId(chat.id);
        if (liveRef.current) {
          if (!loadedChats.current.has(chat.id)) {
            loadMessages(chat.id); // первый раз — со спиннером
          } else {
            loadMessages(chat.id, true); // уже открывали — показываем кэш сразу, обновляем в фоне
          }
          api.markChatReadRemote(chat.id).then(() => {});
          updateChat(chat.id, (c) => ({ ...c, unread_count: 0 }));
        }
      } else {
        setActiveChatId(null);
      }
    },
    [loadMessages, updateChat]
  );

  const openChatById = useCallback(
    async (chatId: string) => {
      const existing = chatsRaw.find((c) => c.id === chatId);
      if (existing) {
        setActiveChat(existing);
        return;
      }
      await refreshChats();
      const list = await api.fetchMyChats().catch(() => [] as Chat[]);
      const found = list.find((c) => c.id === chatId);
      setChats(list);
      if (found) setActiveChat(found);
    },
    [chatsRaw, refreshChats, setActiveChat]
  );

  const focusMessage = useCallback(
    (chat: Chat, messageId: string) => {
      setActiveChat(chat);
      setPendingFocus({ chatId: chat.id, messageId });
    },
    [setActiveChat]
  );

  const clearFocus = useCallback(() => setPendingFocus(null), []);

  // Открыли приложение по ссылке на сообщение (?chat=…&msg=…): переходим к нему, если мы участник чата.
  const deepLinkDone = useRef(false);
  useEffect(() => {
    if (deepLinkDone.current || !live || isLoadingChats || typeof window === "undefined" || !window.location) return;
    let chatId: string | null = null;
    let msgId: string | null = null;
    try {
      const q = new URLSearchParams(window.location.search);
      chatId = q.get("chat");
      msgId = q.get("msg");
    } catch {
      deepLinkDone.current = true;
      return;
    }
    deepLinkDone.current = true;
    if (!chatId) return;
    try {
      window.history.replaceState(null, "", window.location.pathname);
    } catch {}
    const found = chatsRaw.find((c) => c.id === chatId);
    if (!found) {
      showToast("Эта переписка недоступна: вы не её участник", "lock-closed");
      return;
    }
    if (msgId) focusMessage(found, msgId);
    else setActiveChat(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, isLoadingChats, chatsRaw]);

  // Открыли чат — узнаём, что получили и прочитали собеседники (для галочек).
  useEffect(() => {
    if (!activeChatId) return;
    const c = chatsRaw.find((x) => x.id === activeChatId);
    if (c) refreshReceiptsRef.current([c]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatId]);

  const sendMessage = async (chatId: string, content: string, pending?: PendingAttachment[] | null, replyToId?: string, opts?: SendOptions) => {
    const text = content.trim();
    const atts = pending || [];
    const preAtts = opts?.existingAttachments || [];
    if (!user || (!text && atts.length === 0 && preAtts.length === 0)) return;
    const chat = chatsRaw.find((c) => c.id === chatId);
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const createdAt = new Date().toISOString();

    // Пока файлы грузятся, показываем их сразу по локальной ссылке.
    const localAttachments: Attachment[] = atts.map((a) => ({
      id: a.localId,
      type: a.kind,
      url: a.uri,
      name: a.name,
      size: a.size,
      mime: a.mime,
      width: a.width,
      height: a.height,
      duration: a.duration,
      waveform: a.waveform,
      round: a.round,
    }));
    const optimistic: Message = {
      id: tempId,
      chat_id: chatId,
      sender_id: user.id,
      content: text,
      attachments: [...preAtts, ...localAttachments],
      reply_to_id: replyToId,
      forwarded_from: opts?.forwardedFrom || null,
      is_read: false,
      status: "sending",
      created_at: createdAt,
      sender: user,
    };
    appendMessage(chatId, optimistic);
    updateChat(chatId, (c) => ({ ...c, last_message: optimistic, updated_at: createdAt }));

    if (!liveRef.current) {
      // Демо-режим: подтверждение отправки и ответ собеседника
      setTimeout(() => {
        setMessagesByChat((prev) => ({
          ...prev,
          [chatId]: (prev[chatId] || []).map((m) => (m.id === tempId ? { ...m, status: "delivered" } : m)),
        }));
      }, 500);
      if (chat && chat.type !== "saved" && chat.type !== "channel") simulateDemoReply(chat);
      return;
    }

    await deliverMessage(tempId, { chatId, text, atts, replyToId, forwardedFrom: opts?.forwardedFrom, preAtts, clientId: uuidv4(), uploaded: {} });
  };

  /**
   * Доставка сообщения на сервер. При ошибке сообщение НЕ удаляется —
   * остаётся в ленте как «не отправлено» и кладётся в очередь на повтор.
   */
  const deliverMessage = async (tempId: string, p: PendingSend) => {
    if (!user) return;
    // уже отправляется — второй запуск (двойной клик, автоповтор) только создал бы дубль
    if (inFlight.current.has(tempId)) return;
    inFlight.current.add(tempId);
    const ctl = new AbortController();
    abortCtl.current[tempId] = ctl;
    const chat = chatsRaw.find((c) => c.id === p.chatId);
    const uploaded = (p.uploaded = p.uploaded || {});
    try {
      // при повторе грузим только то, что не успело загрузиться
      const todo = p.atts.filter((a) => !uploaded[a.localId]);
      if (todo.length) beginUpload(tempId, todo.map((a) => ({ id: a.localId, total: a.size || (a.file as any)?.size || 1 })));
      for (const a of todo) {
        const url = await uploadFile({
          bucket: "chat-media",
          userId: user.id,
          uri: a.uri,
          base64: a.base64,
          mimeType: a.mime,
          file: a.file,
          name: a.name,
          folder: a.kind === "voice" ? "voice" : a.round ? "notes" : undefined,
          onProgress: (loaded, total) => reportProgress(tempId, a.localId, loaded, total || undefined),
          signal: ctl.signal,
        });
        uploaded[a.localId] = {
          id: a.localId,
          type: a.kind,
          url,
          name: a.name,
          size: a.size,
          mime: a.mime,
          width: a.width,
          height: a.height,
          duration: a.duration,
          waveform: a.waveform,
          round: a.round,
        };
        finishItem(tempId, a.localId);
      }
      const attachments: Attachment[] = [...(p.preAtts || []), ...p.atts.map((a) => uploaded[a.localId])];
      const saved = await api.insertMessage(p.chatId, user.id, p.text, attachments, p.replyToId, p.forwardedFrom, p.clientId);
      setMessagesByChat((prev) => ({
        ...prev,
        [p.chatId]: (prev[p.chatId] || []).map((m) => (m.id === tempId ? saved : m)),
      }));
      delete pendingSends.current[tempId];
      setLastError(null);
      scheduleRefresh();

      pushNewMessage(p.chatId, p.text || attachmentLabel(attachments), chat?.title);
    } catch (err: any) {
      // человек сам отменил отправку: сообщение уже убрано из ленты
      if (isAbortError(err)) return;
      console.warn("Сообщение не отправилось:", err?.message || err);
      if (String(err?.message || "").includes("принимает сообщения только от контактов")) {
        // человек запретил писать тем, кого нет в его контактах — повторять бессмысленно
        delete pendingSends.current[tempId];
        setMessagesByChat((prev) => ({
          ...prev,
          [p.chatId]: (prev[p.chatId] || []).filter((m) => m.id !== tempId),
        }));
        showToast("Этот человек принимает сообщения только от контактов", "lock-closed");
        return;
      }
      // сервер запретил писать в этот чат (канал только для администраторов, доступ закрыт) — повторять бессмысленно
      if (err?.code === "42501") {
        delete pendingSends.current[tempId];
        setMessagesByChat((prev) => ({
          ...prev,
          [p.chatId]: (prev[p.chatId] || []).filter((m) => m.id !== tempId),
        }));
        showToast("Здесь нельзя писать: у вас нет прав на отправку", "lock-closed");
        scheduleRefresh();
        return;
      }
      // запоминаем, чтобы можно было повторить вручную или автоматически
      pendingSends.current[tempId] = p;
      setMessagesByChat((prev) => ({
        ...prev,
        [p.chatId]: (prev[p.chatId] || []).map((m) => (m.id === tempId ? { ...m, status: "failed" } : m)),
      }));
      // файлы — отдельное уведомление с причиной: «слишком большой», «нет прав», «нет связи»
      if (p.atts.length) showToast(String(err?.message || "Не удалось отправить файл"), "alert-circle");
    } finally {
      inFlight.current.delete(tempId);
      delete abortCtl.current[tempId];
      endUpload(tempId);
    }
  };

  /** Повторная отправка: вручную (кнопкой) или автоматически при возврате сети. */
  const retryMessage = useCallback(
    (chatId: string, messageId: string) => {
      const p = pendingSends.current[messageId];
      if (!p) return;
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).map((m) => (m.id === messageId ? { ...m, status: "sending" } : m)),
      }));
      deliverMessage(messageId, p);
    },
    // deliverMessage читает свежие значения через ref/замыкание провайдера
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Обновить пер-чатовую настройку уведомлений. */
  const updateNotifyPref = useCallback(
    async (chatId: string, patch: Partial<Omit<ChatNotifyPref, "chat_id">>) => {
      // Оптимистично обновляем локальное состояние
      setNotifyPrefs((prev) => {
        const current = prev[chatId] || { chat_id: chatId, muted: false, sound: "default" as NotifySound, show_preview: true, mentions: "always" as const };
        return { ...prev, [chatId]: { ...current, ...patch } };
      });
      try {
        await api.upsertNotifyPref(chatId, patch);
      } catch (err) {
        console.warn("Не удалось сохранить настройки уведомлений:", err);
      }
    },
    []
  );

  /** Создать папку. Возвращает id новой папки. */
  const createCustomFolder = useCallback(
    async (name: string, icon: FolderIcon, color: string): Promise<string> => {
      if (!liveRef.current || !user) {
        const id = `folder-${Date.now()}`;
        setCustomFolders((prev) => [...prev, { id, name, icon, color, position: prev.length, chat_ids: [] }]);
        return id;
      }
      const { data, error } = await supabase.rpc("create_chat_folder", { _name: name, _icon: icon, _color: color });
      if (error) throw error;
      const id = data as string;
      setCustomFolders((prev) => [...prev, { id, name, icon, color, position: prev.length, chat_ids: [] }]);
      return id;
    },
    [user?.id]
  );

  /** Изменить имя/иконку/цвет папки. */
  const updateCustomFolder = useCallback(
    async (id: string, patch: Partial<Pick<ChatFolder, "name" | "icon" | "color">>) => {
      setCustomFolders((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
      if (!liveRef.current || !user) return;
      const { error } = await supabase.rpc("update_chat_folder", {
        _folder_id: id,
        _name: patch.name ?? null,
        _icon: patch.icon ?? null,
        _color: patch.color ?? null,
      });
      if (error) throw error;
    },
    [user?.id]
  );

  /** Удалить папку. */
  const deleteCustomFolder = useCallback(
    async (id: string) => {
      setCustomFolders((prev) => prev.filter((f) => f.id !== id));
      if (!liveRef.current || !user) return;
      const { error } = await supabase.rpc("delete_chat_folder", { _folder_id: id });
      if (error) throw error;
    },
    [user?.id]
  );

  /** Заменить состав чатов в папке целиком. */
  const setFolderChats = useCallback(
    async (folderId: string, chatIds: string[]) => {
      setCustomFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, chat_ids: chatIds } : f)));
      if (!liveRef.current || !user) return;
      const { error } = await supabase.rpc("set_folder_chats", { _folder_id: folderId, _chat_ids: chatIds });
      if (error) throw error;
    },
    [user?.id]
  );

  /** Досылаем все застрявшие сообщения (при возврате связи). */
  const flushPendingSends = useCallback(() => {
    const ids = Object.keys(pendingSends.current);
    ids.forEach((tempId) => {
      const p = pendingSends.current[tempId];
      if (p) retryMessage(p.chatId, tempId);
    });
  }, [retryMessage]);

  const simulateDemoReply = (chat: Chat) => {
    const responder = chat.type === "group" ? chat.members?.[Math.floor(Math.random() * (chat.members?.length || 1))] : chat.other_user;
    if (!responder) return;
    setTimeout(() => setTyping((t) => ({ ...t, [chat.id]: responder.display_name.split(" ")[0] })), 900);
    setTimeout(() => {
      setTyping((t) => ({ ...t, [chat.id]: undefined }));
      const reply: Message = {
        id: `reply-${Date.now()}`,
        chat_id: chat.id,
        sender_id: responder.id,
        content: AUTO_REPLIES[Math.floor(Math.random() * AUTO_REPLIES.length)],
        is_read: false,
        status: "delivered",
        created_at: new Date().toISOString(),
        sender: responder,
      };
      appendMessage(chat.id, reply);
      updateChat(chat.id, (c) => ({
        ...c,
        last_message: reply,
        updated_at: reply.created_at,
        unread_count: activeIdRef.current === c.id ? 0 : c.unread_count + 1,
      }));
    }, 2800);
  };

  const setMessageTags = async (chatId: string, messageId: string, tags: string[]) => {
    const apply = (list: string[] | undefined) =>
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).map((m) => (m.id === messageId ? { ...m, tags: list && list.length ? list : undefined } : m)),
      }));
    const before = (messagesByChat[chatId] || []).find((m) => m.id === messageId)?.tags;
    apply(tags);
    if (!liveRef.current || !api.isUuid(messageId)) return;
    const { error } = await api.setMessageTagsRemote(messageId, tags);
    if (error) {
      apply(before);
      throw error;
    }
  };

  const toggleReaction = (chatId: string, messageId: string, emoji: string) => {
    if (!user) return;
    // мгновенно показываем результат, сервер подтвердит через realtime
    setMessagesByChat((prev) => ({
      ...prev,
      [chatId]: (prev[chatId] || []).map((m) => {
        if (m.id !== messageId) return m;
        const limit = hasPremium(user) ? 3 : 1;
        const entries = Object.entries(m.reactions || {});
        const mine = entries.filter(([, users]) => users.includes(user.id)).map(([e]) => e);
        const hadSame = mine.includes(emoji);
        // нет места — убираем самые давние свои реакции (как на сервере)
        const drop = hadSame ? [emoji] : mine.slice(0, Math.max(0, mine.length - limit + 1));
        const next: Record<string, string[]> = {};
        entries.forEach(([e, users]) => {
          const rest = drop.includes(e) ? users.filter((u) => u !== user.id) : users;
          if (rest.length) next[e] = rest;
        });
        if (!hadSame) next[emoji] = [...(next[emoji] || []), user.id];
        return { ...m, reactions: next };
      }),
    }));
    if (liveRef.current && api.isUuid(messageId)) api.toggleReactionRemote(messageId, emoji).then(() => {});
  };

  /**
   * Удаление. «all» — у всех участников (только свои сообщения), «me» — скрыть только у себя.
   * Возвращает false, если сервер отказал: тогда лента перечитывается и сообщение возвращается.
   */
  const deleteMessage = async (chatId: string, messageId: string, scope: DeleteScope = "all"): Promise<boolean> => {
    const list = messagesByChat[chatId] || [];
    const rest = list.filter((m) => m.id !== messageId);
    setMessagesByChat((prev) => ({ ...prev, [chatId]: (prev[chatId] || []).filter((m) => m.id !== messageId) }));
    updateChat(chatId, (c) => (c.last_message?.id === messageId ? { ...c, last_message: rest[rest.length - 1] } : c));
    // сообщение, которое так и не дошло до сервера, просто убираем
    if (!api.isUuid(messageId)) {
      abortCtl.current[messageId]?.abort();
      delete pendingSends.current[messageId];
      endUpload(messageId);
      return true;
    }
    if (!liveRef.current || !user) return true;
    const wasPinned = (pinsByChat[chatId] || []).includes(messageId);
    if (wasPinned) setPinsByChat((prev) => ({ ...prev, [chatId]: (prev[chatId] || []).filter((id) => id !== messageId) }));
    try {
      if (scope === "me") {
        hiddenIds.current.add(messageId);
        const { error } = await api.hideMessageRemote(messageId, user.id);
        // 23505 — уже скрыто раньше: цель достигнута
        if (error && (error as any).code !== "23505") {
          hiddenIds.current.delete(messageId);
          throw error;
        }
      } else {
        const { error } = await api.softDeleteMessage(messageId);
        if (error) throw error;
        if (wasPinned) Promise.resolve(api.unpinMessageRemote(chatId, messageId)).catch(() => {});
      }
      scheduleRefresh();
      return true;
    } catch (err: any) {
      console.warn("Не удалось удалить сообщение:", err?.message || err);
      loadMessages(chatId, true);
      scheduleRefresh();
      return false;
    }
  };

  /** Отменить отправку: загрузка файлов прерывается, сообщение исчезает из ленты. */
  const cancelSend = (chatId: string, messageId: string) => {
    void deleteMessage(chatId, messageId);
  };

  /**
   * Изменить своё сообщение. Если за это время его уже изменили на другом устройстве или удалили,
   * правка не затирает чужую: показываем актуальную версию и возвращаем «conflict».
   */
  const editMessage = async (chatId: string, messageId: string, text: string): Promise<EditResult> => {
    const t = text.trim();
    const msg = (messagesByChat[chatId] || []).find((m) => m.id === messageId);
    if (!msg || !user || msg.sender_id !== user.id) return "error";
    if (!t && !msg.attachments?.length) return "error";
    if (t === msg.content) return "ok";
    const prevEdited = msg.edited_at ?? null;
    const apply = (content: string, editedAt: string | null) => {
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).map((m) => (m.id === messageId ? { ...m, content, edited_at: editedAt } : m)),
      }));
      updateChat(chatId, (c) => (c.last_message?.id === messageId ? { ...c, last_message: { ...c.last_message, content } } : c));
    };
    apply(t, new Date().toISOString());
    if (!liveRef.current || !api.isUuid(messageId)) return "ok";
    try {
      const res = await api.editMessageRemote(messageId, t, prevEdited);
      if (res) {
        apply(res.content, res.edited_at);
        scheduleRefresh();
        return "ok";
      }
      // конфликт: кто-то успел раньше — берём то, что сейчас на сервере
      const fresh = await api.fetchMessageById(messageId);
      if (!fresh) {
        setMessagesByChat((prev) => ({ ...prev, [chatId]: (prev[chatId] || []).filter((m) => m.id !== messageId) }));
      } else {
        apply(fresh.content, fresh.edited_at ?? null);
      }
      return "conflict";
    } catch (err: any) {
      console.warn("Не удалось изменить сообщение:", err?.message || err);
      apply(msg.content, prevEdited);
      return "error";
    }
  };

  /** Переслать сообщения в выбранные чаты: текст и уже загруженные вложения, с пометкой об авторе оригинала. */
  const forwardMessages = async (chatIds: string[], msgs: Message[]) => {
    if (!user) return;
    const sorted = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const chatId of chatIds) {
      for (const m of sorted) {
        const from: ForwardedFrom = m.forwarded_from || {
          name: m.sender_id === user.id ? user.display_name : m.sender?.display_name || "Неизвестный",
          user_id: m.sender_id,
        };
        // eslint-disable-next-line no-await-in-loop
        await sendMessage(chatId, m.content, null, undefined, { forwardedFrom: from, existingAttachments: m.attachments });
      }
    }
  };

  /** Закрепить или открепить сообщение. «unsupported» — на сервере нет таблицы закрепов. */
  const togglePinMessage = async (chatId: string, messageId: string): Promise<PinResult> => {
    if (!user) return "error";
    const cur = pinsByChat[chatId] || [];
    const isPinned = cur.includes(messageId);
    const set = (ids: string[]) => setPinsByChat((prev) => ({ ...prev, [chatId]: ids }));
    if (!liveRef.current) {
      set(isPinned ? cur.filter((id) => id !== messageId) : [...cur, messageId]);
      return isPinned ? "unpinned" : "pinned";
    }
    if (!api.isUuid(messageId)) return "error";
    set(isPinned ? cur.filter((id) => id !== messageId) : [...cur, messageId]);
    const { error } = isPinned ? await api.unpinMessageRemote(chatId, messageId) : await api.pinMessageRemote(chatId, messageId, user.id);
    if (!error) return isPinned ? "unpinned" : "pinned";
    set(cur);
    const code = (error as any).code as string | undefined;
    const msg = String(error.message || "");
    if (code === "23505") {
      set(cur.includes(messageId) ? cur : [...cur, messageId]);
      return "pinned";
    }
    if (code === "42P01" || code === "PGRST205" || (/chat_pins/i.test(msg) && /(exist|schema cache)/i.test(msg))) return "unsupported";
    if (code === "42501" || /row-level security/i.test(msg)) return "denied";
    return "error";
  };

  const createDirectChat = async (target: Profile): Promise<Chat | null> => {
    if (!liveRef.current) {
      const existing = chatsRaw.find((c) => c.type === "direct" && c.other_user?.id === target.id);
      if (existing) {
        setActiveChat(existing);
        return existing;
      }
      const now = new Date().toISOString();
      const chat: Chat = {
        id: `chat-${Date.now()}`,
        type: "direct",
        title: rawProfile(target).display_name,
        avatar_url: target.avatar_url,
        unread_count: 0,
        updated_at: now,
        created_at: now,
        other_user: rawProfile(target),
      };
      setChats((prev) => [chat, ...prev]);
      setActiveChatId(chat.id);
      return chat;
    }
    try {
      const chatId = await api.startDirectChat(target.id);
      const list = await api.fetchMyChats();
      setChats(list);
      const chat = list.find((c) => c.id === chatId) || null;
      if (chat) setActiveChat(chat);
      return chat;
    } catch (err: any) {
      setLastError(err?.message || "Не удалось открыть чат");
      return null;
    }
  };

  const createGroup = async (title: string, type: "group" | "channel", members: Profile[]): Promise<Chat | null> => {
    if (!liveRef.current) {
      const now = new Date().toISOString();
      const chat: Chat = {
        id: `chat-${Date.now()}`,
        type,
        title,
        unread_count: 0,
        updated_at: now,
        created_at: now,
        members,
        member_count: members.length + 1,
        subscribers: type === "channel" ? members.length + 1 : undefined,
        my_role: "owner",
      };
      setChats((prev) => [chat, ...prev]);
      setActiveChatId(chat.id);
      return chat;
    }
    try {
      const chatId = await api.createGroupChat(title, type, members.map((m) => m.id));
      const list = await api.fetchMyChats();
      setChats(list);
      const chat = list.find((c) => c.id === chatId) || null;
      if (chat) setActiveChat(chat);
      return chat;
    } catch (err: any) {
      setLastError(err?.message || "Не удалось создать чат");
      return null;
    }
  };

  const openSavedMessages = async () => {
    const existing = chatsRaw.find((c) => c.type === "saved");
    if (existing) {
      setActiveChat(existing);
      return;
    }
    if (!liveRef.current) return;
    try {
      const id = await api.getSavedChat();
      await openChatById(id);
    } catch (err: any) {
      setLastError(err?.message || "Не удалось открыть «Избранное»");
    }
  };

  const leaveChatAction = async (chatId: string) => {
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeIdRef.current === chatId) setActiveChatId(null);
    if (liveRef.current && user) {
      const { error } = await api.leaveChat(chatId, user.id);
      if (error) {
        showToast("Не удалось выйти из чата. Попробуйте ещё раз", "alert-circle");
        refreshChats(); // чат на самом деле остался — возвращаем его в список
      }
    }
  };

  const markChatAsRead = (chatId: string) => {
    updateChat(chatId, (c) => ({ ...c, unread_count: 0 }));
    if (liveRef.current) api.markChatReadRemote(chatId).then(() => {});
  };

  /** Сохраняет «закреплён» / «без звука» на сервере; не вышло — возвращает прежнее значение и сообщает об этом. */
  const saveMemberFlag = (chatId: string, patch: { is_pinned?: boolean; is_muted?: boolean }, undo: Partial<Chat>) => {
    if (!liveRef.current || !user) return;
    Promise.resolve(api.setMemberFlag(chatId, user.id, patch))
      .then(({ error }) => {
        if (error) throw error;
      })
      .catch((err) => {
        console.warn("Не удалось сохранить настройку чата:", err?.message || err);
        updateChat(chatId, (c) => ({ ...c, ...undo }));
        showToast("Не удалось сохранить. Проверьте соединение", "alert-circle");
      });
  };

  const togglePin = (chatId: string) => {
    const chat = chatsRaw.find((c) => c.id === chatId);
    const next = !chat?.is_pinned;
    updateChat(chatId, (c) => ({ ...c, is_pinned: next }));
    saveMemberFlag(chatId, { is_pinned: next }, { is_pinned: !next });
  };

  const toggleMute = (chatId: string) => {
    const chat = chatsRaw.find((c) => c.id === chatId);
    const next = !chat?.is_muted;
    updateChat(chatId, (c) => ({ ...c, is_muted: next }));
    saveMemberFlag(chatId, { is_muted: next }, { is_muted: !next });
  };

  // ───────────────────────── блокировки и жалобы ────────────────────────────

  const blockUser = async (p: Pick<Profile, "id" | "username" | "display_name" | "avatar_url">): Promise<boolean> => {
    if (!user || p.id === user.id) return false;
    const entry: BlockedUser = { id: p.id, username: p.username, display_name: p.display_name, avatar_url: p.avatar_url, blocked_at: new Date().toISOString() };
    setBlockedUsers((prev) => (prev.some((b) => b.id === p.id) ? prev : [entry, ...prev]));
    try {
      await api.blockUserRemote(p);
      showToast(`${p.display_name} заблокирован(а)`, "hand-left");
      return true;
    } catch (err: any) {
      setBlockedUsers((prev) => prev.filter((b) => b.id !== p.id));
      showToast(err?.message || "Не удалось заблокировать. Проверьте соединение", "alert-circle");
      return false;
    }
  };

  const unblockUser = async (userId: string): Promise<boolean> => {
    const before = blockedUsers;
    setBlockedUsers((prev) => prev.filter((b) => b.id !== userId));
    try {
      await api.unblockUserRemote(userId);
      showToast("Человек разблокирован", "checkmark-circle");
      return true;
    } catch (err: any) {
      setBlockedUsers(before);
      showToast(err?.message || "Не удалось разблокировать. Проверьте соединение", "alert-circle");
      return false;
    }
  };

  const reportContent = async (input: api.ReportInput): Promise<boolean> => {
    try {
      await api.reportContentRemote(input);
      // сервер мог заблокировать автора вместе с жалобой — подтягиваем свежий список
      if (input.block) api.fetchMyBlocks().then(setBlockedUsers).catch(() => {});
      showToast("Жалоба отправлена. Спасибо, мы проверим", "shield-checkmark");
      return true;
    } catch (err: any) {
      showToast(err?.message || "Не удалось отправить жалобу. Проверьте соединение", "alert-circle");
      return false;
    }
  };

  const notifyTyping = (chatId: string) => {
    if (!liveRef.current || !user || !chatChannel.current || activeIdRef.current !== chatId) return;
    chatChannel.current.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: user.id, name: user.display_name.split(" ")[0] },
    });
  };

  /**
   * Пустой запрос — только мои контакты. Запрос от 2 символов — мои контакты, которые подходят,
   * а ниже все остальные люди из AVYRON (их можно добавить в контакты).
   */
  const searchPeople = async (q: string): Promise<Profile[]> => {
    const term = q.trim().replace(/^@/, "");
    const low = term.toLowerCase();
    const matches = (p: Profile) =>
      p.display_name.toLowerCase().includes(low) ||
      (p.original_name || "").toLowerCase().includes(low) ||
      p.username.toLowerCase().includes(low);
    const saved = contactsWithPresence.filter((p) => !low || matches(p));
    if (term.length < 2) return saved;
    const known = new Set(contactsWithPresence.map((p) => p.id));
    if (!liveRef.current) {
      const others = DEMO_CONTACTS.filter((p) => !known.has(p.id) && matches(p)).map((p) => ({ ...p, is_contact: false }));
      return [...saved, ...others];
    }
    try {
      const list = await api.searchUsers(term);
      cacheProfiles(list);
      const others = list
        .filter((p) => !known.has(p.id))
        .map((p) => ({ ...p, is_contact: false, is_online: visibleOnline.has(p.id) }));
      return [...saved, ...others];
    } catch {
      return saved;
    }
  };

  // ───────────────────────── мои контакты и имена ───────────────────────────

  const contactError = (err: any): Error => {
    const msg = String(err?.message || err || "");
    return new Error(
      /contacts|relation|schema cache|does not exist/i.test(msg)
        ? "База не обновлена: выполните файл supabase/contacts.sql в Supabase → SQL Editor"
        : msg || "Не получилось. Попробуйте ещё раз."
    );
  };

  /** профиль с настоящим именем (без нашей подмены) */
  const rawProfile = (p: Profile): Profile => {
    const { original_name, is_contact, ...rest } = p;
    return { ...rest, display_name: original_name ?? p.display_name };
  };

  const addContact = async (p: Profile) => {
    if (!user || p.id === user.id || contactsWithPresence.some((x) => x.id === p.id)) return;
    if (liveRef.current) {
      const { error } = await api.addContactRemote(user.id, p.id);
      if (error) throw contactError(error);
    }
    setSavedContacts((prev) => ({ ...prev, [p.id]: { profile: rawProfile(p), custom_name: null } }));
  };

  const removeContact = async (id: string) => {
    if (!user) return;
    if (liveRef.current) {
      const { error } = await api.removeContactRemote(user.id, id);
      if (error) throw contactError(error);
    }
    setSavedContacts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const renameContact = async (p: Profile, name: string) => {
    if (!user || p.id === user.id) return;
    const real = rawProfile(p);
    const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
    const custom = clean && clean !== real.display_name ? clean : null;
    if (liveRef.current) {
      const { error } = await api.renameContactRemote(user.id, p.id, custom);
      if (error) throw contactError(error);
    }
    setSavedContacts((prev) => ({ ...prev, [p.id]: { profile: prev[p.id]?.profile ?? real, custom_name: custom } }));
  };

  const publishStory = async (text: string, emoji: string, gradient: [string, string], media?: StoryMedia) => {
    if (!user) return;
    if (!liveRef.current) {
      setStories((prev) => [
        {
          id: `story-${Date.now()}`,
          user,
          text,
          emoji,
          gradient,
          created_at: new Date().toISOString(),
          seen: false,
          isMine: true,
          media_url: media?.url ?? null,
          media_type: media?.type ?? null,
          duration: media?.duration ?? null,
        },
        ...prev,
      ]);
      return;
    }
    const { error } = await api.createStory(user.id, text, emoji, gradient, media);
    if (error) {
      throw new Error(
        media && /media_|duration|column/i.test(error.message)
          ? "База не обновлена: выполните файл supabase/stories_media.sql в Supabase → SQL Editor"
          : error.message
      );
    }
    const fresh = await api.fetchStories(user.id);
    setStories(fresh);
    if (media) cleanupOldStoryFiles(user.id);
  };

  const refreshStories = async (): Promise<Story[]> => {
    if (!liveRef.current || !user) return stories;
    const fresh = await api.fetchStories(user.id);
    setStories(fresh);
    return fresh;
  };

  const markStorySeen = (storyId: string) => {
    setStories((prev) => prev.map((s) => (s.id === storyId ? { ...s, seen: true } : s)));
    if (liveRef.current && user && api.isUuid(storyId)) api.markStorySeenRemote(storyId, user.id).then(() => {});
  };

  return (
    <ChatContext.Provider
      value={{
        chats,
        activeChat,
        messagesByChat: messagesNamed,
        contacts: contactsWithPresence,
        calls: live ? [] : DEMO_CALLS,
        stories: storiesNamed,
        typing,
        onlineIds: visibleOnline,
        isLoadingChats,
        isLoadingMessages,
        lastError,
        connection,
        focusMessage,
        pendingFocus,
        clearFocus,
        setActiveChat,
        openChatById,
        sendMessage,
        editMessage,
        forwardMessages,
        pinsByChat,
        togglePinMessage,
        receipts,
        retryMessage,
        cancelSend,
        toggleReaction,
        setMessageTags,
        deleteMessage,
        createDirectChat,
        createGroup,
        openSavedMessages,
        leaveChat: leaveChatAction,
        markChatAsRead,
        togglePin,
        toggleMute,
        notifyTyping,
        searchPeople,
        addContact,
        removeContact,
        renameContact,
        publishStory,
        markStorySeen,
        refreshStories,
        refreshChats,
        notifyPrefs,
        updateNotifyPref,
        customFolders,
        createCustomFolder,
        updateCustomFolder,
        deleteCustomFolder,
        setFolderChats,
        blockedUsers,
        blockedIds,
        blockUser,
        unblockUser,
        reportContent,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => useContext(ChatContext);
