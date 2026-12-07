import React, { useEffect, useMemo, useRef, useState } from "react";
import { parseSticker, stickerPreview } from "../lib/stickers";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { attachmentLabel, DeleteScope, PendingAttachment, useChat } from "../context/ChatContext";
import * as api from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useSettings } from "../context/SettingsContext";
import { ChatHeader } from "../components/ChatHeader";
import { MessageBubble } from "../components/MessageBubble";
import { MessageInput, MessageInputHandle } from "../components/MessageInput";
import { GameModal } from "../components/GameModal";
import { WatchTogether } from "../components/WatchTogether";
import { gameMeta } from "../lib/games";
import { publishGame } from "../lib/gameStore";
import { uuidv4 } from "../lib/uuid";
import { MediaViewer, ViewerItem } from "../components/MediaViewer";
import { MenuAction, MessageContextMenu } from "../components/MessageContextMenu";
import { ChatSearchBar, DropOverlay, PinnedBar, SelectionBar } from "../components/ChatBars";
import { DeleteSheet } from "../components/DeleteSheet";
import { ReportSheet } from "../components/ReportSheet";
import { ForwardSheet } from "../components/ForwardSheet";
import { MessageInfoSheet } from "../components/MessageInfoSheet";
import { openAttachment } from "../components/FileChip";
import { Wallpaper } from "../components/Wallpaper";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { TypingDots } from "../components/TypingDots";
import { BottomSheet } from "../components/BottomSheet";
import { WallpaperSheet } from "../components/WallpaperSheet";
import { useTheme } from "../theme/ThemeContext";
import { hashString, senderColors } from "../theme/colors";
import { Attachment, Chat, GameKind, hasPremium, Message, Profile, ReportTarget } from "../types";
import { TagEditorSheet } from "../components/TagEditorSheet";
import { formatClock, formatDayLabel, isSameDay } from "../lib/format";
import { ND } from "../lib/anim";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import { hapticHeavy, hapticTap } from "../lib/haptics";
import { IconName } from "../components/IconButton";
import { ShortcutsSheet } from "../components/ShortcutsSheet";
import { ChatSearchPanel, SearchHit, SearchKindFilter, SearchPeopleSheet, SearchPerson } from "../components/ChatSearchPanel";
import { splitLinks } from "../lib/linkify";
import { isDocAtt, isImageAtt, isVideoAtt } from "../lib/attachKinds";
import { emitUi, useHotkey, useUiEvent } from "../lib/hotkeys";
import { getTargetLang, getTranslation, hideTranslation, langName, requestTranslation } from "../lib/translate";
import { TranslateLangSheet } from "../components/TranslateLangSheet";
import { ChatSummarySheet } from "../components/ChatSummarySheet";
import { EffectOverlay } from "../components/EffectOverlay";
import { parseEffect, playEffect } from "../lib/emojiEffects";

interface Props {
  chat: Chat;
  showBack: boolean;
  onBack: () => void;
  onOpenInfo: () => void;
  onCall: (video: boolean) => void;
}

type Row =
  | { kind: "date"; id: string; label: string }
  | { kind: "unread"; id: string; count: number }
  | { kind: "msg"; id: string; m: Message; first: boolean; last: boolean };

const GROUP_GAP_MS = 5 * 60 * 1000;

export const ChatDetailScreen: React.FC<Props> = ({ chat, showBack, onBack, onOpenInfo, onCall }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { lite } = useSettings();
  const { showToast } = useToast();
  const {
    messagesByChat,
    sendMessage,
    typing,
    markChatAsRead,
    toggleReaction,
    setMessageTags,
    deleteMessage,
    editMessage,
    forwardMessages,
    pinsByChat,
    togglePinMessage,
    receipts,
    toggleMute,
    togglePin,
    notifyTyping,
    leaveChat,
    isLoadingMessages,
    retryMessage,
    cancelSend,
    createDirectChat,
    connection,
    pendingFocus,
    clearFocus,
    blockedIds,
    unblockUser,
  } = useChat();
  const isSaved = chat.type === "saved";
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const allMessages = messagesByChat[chat.id] || [];
  // в «Избранном» можно отфильтровать ленту по тегу
  const messages = useMemo(
    () => (isSaved && activeTag ? allMessages.filter((m) => m.tags?.includes(activeTag)) : allMessages),
    [allMessages, isSaved, activeTag]
  );
  // все теги «Избранного» с количеством сообщений
  const tagCounts = useMemo(() => {
    const map: Record<string, number> = {};
    if (isSaved) allMessages.forEach((m) => m.tags?.forEach((t) => (map[t] = (map[t] || 0) + 1)));
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [allMessages, isSaved]);
  const typingName = typing[chat.id];

  const listRef = useRef<FlatList<Row>>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [menu, setMenu] = useState<{ msg: Message; at: { x: number; y: number } | null } | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [forwardMsgs, setForwardMsgs] = useState<Message[] | null>(null);
  const [infoMsg, setInfoMsg] = useState<Message | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchPos, setSearchPos] = useState(0);
  const [searchKind, setSearchKind] = useState<SearchKindFilter>("all");
  const [searchFrom, setSearchFrom] = useState<string | null>(null);
  const [searchDate, setSearchDate] = useState<string | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [pinIdx, setPinIdx] = useState(0);
  const [pinnedExtra, setPinnedExtra] = useState<Record<string, Message>>({});
  const [tagMsg, setTagMsg] = useState<Message | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showDown, setShowDown] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const nearBottom = useRef(true);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const initialScrollDone = useRef(false);
  const inputHandle = useRef<MessageInputHandle>(null);
  const rootRef = useRef<View>(null);
  /** над чатом держат файл — показываем подсказку «Отпустите файл» */
  const [dropActive, setDropActive] = useState(false);
  /** какое фото/видео открыто на весь экран (индекс в viewerItems) */
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);

  // messages present when the screen opened don't animate; new ones do
  const initialIds = useRef(new Set(messages.map((m) => m.id))).current;
  // unread divider is computed once on open
  const unreadAtOpen = useRef(chat.unread_count).current;
  const unreadStartId = useRef(unreadAtOpen > 0 ? messages[messages.length - unreadAtOpen]?.id : undefined).current;

  useEffect(() => {
    markChatAsRead(chat.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id, messages.length]);

  const myId = user?.id;

  const byId = useMemo(() => {
    const map: Record<string, Message> = {};
    messages.forEach((m) => (map[m.id] = m));
    return map;
  }, [messages]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const unreadStart = unreadStartId ? messages.findIndex((x) => x.id === unreadStartId) : -1;
    messages.forEach((m, i) => {
      const prev = messages[i - 1];
      const next = messages[i + 1];
      const d = new Date(m.created_at);
      if (!prev || !isSameDay(new Date(prev.created_at), d)) {
        out.push({ kind: "date", id: `date-${m.id}`, label: formatDayLabel(m.created_at) });
      }
      if (i === unreadStart) out.push({ kind: "unread", id: "unread-divider", count: unreadAtOpen });
      const sameAsPrev =
        !!prev && prev.sender_id === m.sender_id && isSameDay(new Date(prev.created_at), d) && d.getTime() - new Date(prev.created_at).getTime() < GROUP_GAP_MS && i !== unreadStart;
      // галочки — только по подтверждениям получателей: «доставлено» и «прочитано» приходят отдельными событиями
      const readAt = receipts[chat.id]?.read ?? chat.others_read_at;
      const deliveredAt = receipts[chat.id]?.delivered;
      const mine = m.sender_id === myId;
      const t = new Date(m.created_at).getTime();
      const isRead = !!readAt && t <= new Date(readAt).getTime();
      const isDelivered = !!deliveredAt && t <= new Date(deliveredAt).getTime();
      const shown: Message =
        mine && m.status !== "sending" && m.status !== "failed"
          ? { ...m, status: isRead ? "read" : isDelivered ? "delivered" : "sent", is_read: isRead }
          : m;
      const sameAsNext =
        !!next && next.sender_id === m.sender_id && isSameDay(new Date(next.created_at), d) && new Date(next.created_at).getTime() - d.getTime() < GROUP_GAP_MS && i + 1 !== unreadStart;
      out.push({ kind: "msg", id: m.id, m: shown, first: !sameAsPrev, last: !sameAsNext });
    });
    return out;
  }, [messages, unreadAtOpen, unreadStartId, chat.others_read_at, receipts, chat.id, myId]);

  // ---------- открытие чата ----------
  // На телефоне тяжёлый список сообщений рисуем, когда чат уже доехал: иначе анимация открытия дёргается.
  const [settled, setSettled] = useState(!showBack);
  useEffect(() => {
    if (settled) return;
    const t = setTimeout(() => setSettled(true), 320);
    return () => clearTimeout(t);
  }, [settled]);
  // Список показываем, только когда он уже стоит на последних сообщениях, иначе видно, как он едет сверху вниз.
  const [positioned, setPositioned] = useState(false);
  const listFade = useRef(new Animated.Value(0)).current;
  const listReady = settled && (positioned || rows.length === 0);
  useEffect(() => {
    if (listReady) Animated.timing(listFade, { toValue: 1, duration: 140, useNativeDriver: ND }).start();
  }, [listReady, listFade]);
  useEffect(() => {
    // запасной выход: если лента почему-то не сообщила о размере, всё равно показываем её
    if (!settled) return;
    const t = setTimeout(() => setPositioned(true), 800);
    return () => clearTimeout(t);
  }, [settled]);

  // ---------- auto scroll ----------
  const lastCount = useRef(messages.length);
  useEffect(() => {
    const before = lastCount.current;
    const added = messages.length - before;
    lastCount.current = messages.length;
    if (added <= 0) return;
    const lastMsg = messages[messages.length - 1];
    // сообщения только что загрузились (до этого лента была пустой): сразу показываем конец, без прокрутки на глазах
    const firstFill = before === 0;
    if (nearBottom.current || lastMsg?.sender_id === user?.id) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: !firstFill }), 60);
    } else {
      setNewBelow((n) => n + added);
    }
  }, [messages, user?.id]);

  useEffect(() => {
    if (typingName && nearBottom.current) setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60);
  }, [typingName]);

  // Эффект эмодзи от собеседника проигрываем, когда сообщение только что пришло. Свои эффекты играют при отправке,
  // а старые из истории молчат (их можно повторить нажатием).
  const fxHandled = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (let i = allMessages.length - 1; i >= 0 && i >= allMessages.length - 5; i--) {
      const m = allMessages[i];
      if (m.sender_id === user?.id || fxHandled.current.has(m.id)) continue;
      const fx = parseEffect(m.content);
      if (!fx) continue;
      fxHandled.current.add(m.id);
      if (Date.now() - new Date(m.created_at).getTime() < 60_000) playEffect(fx.id);
    }
  }, [allMessages, user?.id]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const dist = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    nearBottom.current = dist < 120;
    const shouldShow = dist > 320;
    if (shouldShow !== showDown) setShowDown(shouldShow);
    if (dist < 120 && newBelow) setNewBelow(0);
  };

  const downAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(downAnim, { toValue: showDown || newBelow > 0 ? 1 : 0, useNativeDriver: ND, damping: 16, stiffness: 220 }).start();
  }, [showDown, newBelow, downAnim]);

  // выбрали другой тег или сбросили фильтр — показываем конец ленты
  useEffect(() => {
    setNewBelow(0);
    setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 60);
  }, [activeTag]);
  // тег исчез (убрали со всех сообщений) — сбрасываем фильтр
  useEffect(() => {
    if (activeTag && !tagCounts.some(([t]) => t === activeTag)) setActiveTag(null);
  }, [tagCounts, activeTag]);

  const scrollToMessage = (id: string): boolean => {
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) return false;
    listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    setHighlightId(null);
    setTimeout(() => setHighlightId(id), 50);
    return true;
  };

  // Переход к сообщению из поиска: пробуем прокрутить, когда лента готова.
  useEffect(() => {
    if (!pendingFocus || pendingFocus.chatId !== chat.id || !settled) return;
    const ok = scrollToMessage(pendingFocus.messageId);
    // если сообщение ещё не в загруженном окне — подождём загрузки и сбросим
    if (ok) clearFocus();
    else if (!isLoadingMessages && rows.length > 0) {
      const t = setTimeout(() => clearFocus(), 1200);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFocus, rows.length, isLoadingMessages, settled]);

  // ---------- keyboard (works whether or not Android resizes the window) ----------
  const kb = useKeyboardHeight();
  const [layoutH, setLayoutH] = useState(0);
  /** ширина панели чата: от неё зависит, сколько кнопок помещается в шапке */
  const [paneW, setPaneW] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const fullH = useRef(0);
  const onRootLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    const w = Math.round(e.nativeEvent.layout.width);
    setPaneW((prev) => (prev === w ? prev : w));
    if (kb === 0 || h > fullH.current) fullH.current = Math.max(fullH.current, h);
    if (kb === 0) fullH.current = h;
    setLayoutH(h);
  };
  const shrunk = fullH.current && layoutH ? Math.max(0, fullH.current - layoutH) : 0;
  // Android сообщает высоту клавиатуры БЕЗ нижней панели навигации (так считает сам React Native), а окно под ней
  // продолжается. Поэтому на Android к высоте добавляем отступ панели, иначе поле ввода уезжает под клавиатуру.
  const kbSpace = kb > 0 ? Math.max(0, kb + (Platform.OS === "android" ? insets.bottom : 0) - shrunk) : 0;
  useEffect(() => {
    if (kb > 0) setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
  }, [kb]);

  // ---------- helpers ----------
  const nameOf = (m?: Message) => (m ? (m.sender_id === user?.id ? "Вы" : m.sender?.display_name || chat.title) : "");
  const colorOf = (m: Message) => senderColors[hashString(m.sender_id) % senderColors.length];
  const isGroup = chat.type === "group";
  const isChannel = chat.type === "channel";
  const offline = connection !== "online";
  // в канале публиковать и закреплять могут только владелец и администраторы (сервер проверяет это тоже)
  const canPostHere = !isChannel || chat.my_role === "owner" || chat.my_role === "admin";
  const canPinHere = canPostHere;
  // заблокировал собеседника — писать ему отсюда нельзя, пока не разблокирую
  const peerBlocked = chat.type === "direct" && !!chat.other_user && blockedIds.has(chat.other_user.id);

  const handleSend = (text: string, attachments?: PendingAttachment[] | null) => {
    sendMessage(chat.id, text, attachments, replyTo?.id);
    setReplyTo(null);
  };

  /** Контакт или геопозиция — карточка без файла. */
  const handleSendCard = (att: Attachment) => {
    sendMessage(chat.id, "", null, replyTo?.id, { existingAttachments: [att] });
    setReplyTo(null);
  };

  // ---------- игры в чате ----------
  /** какая игра открыта на весь экран (номер игры) */
  const [gameOpenId, setGameOpenId] = useState<string | null>(null);
  const startGame = async (kind: GameKind) => {
    try {
      const id = await api.gameCreate(chat.id, kind);
      // сразу показываем игру у себя: карточка в чат уйдёт следом
      api.gameGet(id).then((g) => g && publishGame(g)).catch(() => null);
      handleSendCard({ id: uuidv4(), type: "game", url: "", name: gameMeta(kind).title, game_id: id, game_kind: kind });
      setGameOpenId(id);
    } catch (e: any) {
      showToast(e?.code === "P0001" && e?.message ? String(e.message) : "Не удалось начать игру. Проверьте интернет", "alert-circle");
    }
  };

  // ---------- просмотр фото и видео на весь экран ----------
  const viewerItems = useMemo<ViewerItem[]>(() => {
    const out: ViewerItem[] = [];
    for (const m of allMessages) {
      for (const a of m.attachments || []) {
        // кружки играют прямо в ленте, в общий просмотр фото они не попадают
        if ((a.type !== "image" && a.type !== "video") || !a.url || a.round) continue;
        out.push({
          id: `${m.id}:${a.id}`,
          type: a.type,
          url: a.url,
          name: a.name,
          author: m.sender_id === user?.id ? "Вы" : m.sender?.display_name || chat.title,
          time: `${formatDayLabel(m.created_at)}, ${formatClock(m.created_at)}`,
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allMessages, user?.id, chat.title]);
  // ---------- «Смотреть вместе» ----------
  const [watchAtt, setWatchAtt] = useState<Attachment | null>(null);
  /** Из просмотра видео: зовём собеседника карточкой в чат и сами открываем комнату. */
  const startWatch = (it: ViewerItem) => {
    if (offline) {
      showToast("Нужен интернет, чтобы смотреть вместе", "cloud-offline");
      return;
    }
    const att: Attachment = { id: uuidv4(), type: "watch", url: it.url, name: (it.name || "Видео").slice(0, 80), watch_id: uuidv4() };
    setViewerIdx(null);
    handleSendCard(att);
    setWatchAtt(att);
  };
  const openMedia = (m: Message, att: Attachment) => {
    const i = viewerItems.findIndex((v) => v.id === `${m.id}:${att.id}`);
    if (i >= 0) setViewerIdx(i);
  };

  /** «Написать» на карточке контакта: открываем личный чат с этим человеком. */
  const openContact = async (att: Attachment) => {
    if (!att.user_id) return;
    const p: Profile = { id: att.user_id, username: att.username || "", display_name: att.name || "Контакт", avatar_url: att.avatar_url, phone: att.phone };
    const res = await createDirectChat(p);
    if (!res) showToast("Не удалось открыть чат", "alert-circle");
  };

  // ---------- перетаскивание файлов на чат (веб) ----------
  useEffect(() => {
    if (Platform.OS !== "web" || !canPostHere) return;
    const doc: any = (globalThis as any).document;
    const root: any = rootRef.current;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");
    const inside = (e: Event) => {
      const t: any = e.target;
      return !!root && typeof root.contains === "function" && !!t && root.contains(t);
    };
    let active = false;
    const set = (v: boolean) => {
      if (v !== active) {
        active = v;
        setDropActive(v);
      }
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      // без этого браузер откроет файл прямо в этой вкладке
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      set(inside(e));
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) set(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files || []);
      const take = inside(e) || !!inputHandle.current?.previewOpen();
      set(false);
      if (take && files.length) inputHandle.current?.addFiles(files);
    };
    doc.addEventListener("dragover", onOver);
    doc.addEventListener("dragleave", onLeave);
    doc.addEventListener("drop", onDrop);
    return () => {
      doc.removeEventListener("dragover", onOver);
      doc.removeEventListener("dragleave", onLeave);
      doc.removeEventListener("drop", onDrop);
      setDropActive(false);
    };
  }, [canPostHere]);

  /** Сообщение уже принято сервером (не «отправляется» и не «не отправлено»). */
  const isStored = (m: Message) => api.isUuid(m.id) && m.status !== "sending" && m.status !== "failed";
  const plainText = (m: Message) => (m.content && !parseSticker(m.content) ? m.content : "");

  // ---------- выбор нескольких сообщений ----------
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedMsgs = useMemo(() => messages.filter((m) => selectedSet.has(m.id)), [messages, selectedSet]);
  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };
  const toggleSelect = (m: Message) => {
    hapticTap();
    setSelectedIds((prev) => (prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]));
  };
  const startSelect = (m: Message) => {
    setSelectMode(true);
    setSelectedIds([m.id]);
  };
  // выбранные сообщения могли исчезнуть (удалены с другого устройства) — выходим из режима, когда выбирать нечего
  useEffect(() => {
    if (selectMode && selectedMsgs.length === 0) exitSelect();
  }, [selectMode, selectedMsgs.length]);
  useEffect(() => {
    if (!selectMode || Platform.OS !== "web" || typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !menu) exitSelect();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectMode, menu]);

  // ---------- действия над сообщением ----------
  const startReply = (m: Message) => {
    setEditing(null);
    setReplyTo(m);
  };
  const startEdit = (m: Message) => {
    setReplyTo(null);
    setEditing(m);
  };
  /** Можно ли изменить это сообщение (то же правило, что и в меню). */
  const canEditMsg = (m: Message) =>
    m.sender_id === user?.id &&
    isStored(m) &&
    !parseSticker(m.content) &&
    !m.forwarded_from &&
    !(m.attachments || []).some((a) => a.type === "voice") &&
    (!!plainText(m) || !!m.attachments?.length);
  /** Стрелка вверх в пустом поле: правим последнее своё сообщение. */
  const editLast = () => {
    if (editing || selectMode) return;
    for (let i = allMessages.length - 1; i >= 0; i--) {
      const m = allMessages[i];
      if (canEditMsg(m)) {
        startEdit(m);
        return;
      }
    }
  };
  // редактируемое сообщение удалили (например, с другого устройства) — отменяем правку
  useEffect(() => {
    if (editing && !byId[editing.id]) setEditing(null);
  }, [editing, byId]);

  const saveEdit = async (text: string) => {
    const target = editing;
    if (!target) return;
    setEditing(null);
    const res = await editMessage(chat.id, target.id, text);
    if (res === "ok") showToast("Сообщение изменено", "create");
    else if (res === "conflict") showToast("Сообщение уже изменено на другом устройстве — показана актуальная версия", "alert-circle");
    else showToast("Не удалось сохранить изменения. Проверьте соединение и повторите", "alert-circle");
  };

  const copyText = async (text: string) => {
    if (!text) return;
    try {
      await Clipboard.setStringAsync(text);
      showToast("Текст скопирован", "copy");
    } catch {
      showToast("Не удалось скопировать", "alert-circle");
    }
  };
  const copyLink = async (m: Message) => {
    const loc: any = (globalThis as any).location;
    if (!loc) return;
    try {
      await Clipboard.setStringAsync(`${loc.origin}${loc.pathname}?chat=${chat.id}&msg=${m.id}`);
      showToast("Ссылка скопирована", "link");
    } catch {
      showToast("Не удалось скопировать ссылку", "alert-circle");
    }
  };

  const doTogglePin = async (m: Message) => {
    const r = await togglePinMessage(chat.id, m.id);
    if (r === "pinned") showToast("Сообщение закреплено", "pin");
    else if (r === "unpinned") showToast("Сообщение откреплено", "pin");
    else if (r === "denied") showToast("Закреплять сообщения здесь могут только администраторы", "lock-closed");
    else if (r === "unsupported") showToast("Закрепы ещё не включены на сервере: выполните supabase/chat_features.sql", "alert-circle");
    else showToast("Не удалось изменить закреп. Проверьте соединение", "alert-circle");
  };

  const runDelete = async (scope: DeleteScope) => {
    const ids = deleteIds;
    setDeleteIds(null);
    if (!ids || !ids.length) return;
    exitSelect();
    let failed = 0;
    for (const id of ids) {
      const ok = await deleteMessage(chat.id, id, scope);
      if (!ok) failed++;
    }
    if (failed) showToast(failed === ids.length ? "Не удалось удалить. Список обновлён" : `Не удалось удалить: ${failed}. Список обновлён`, "alert-circle");
    else showToast(ids.length > 1 ? `Удалено сообщений: ${ids.length}` : "Сообщение удалено", "trash");
  };
  const canDeleteForAll = !!deleteIds && deleteIds.length > 0 && deleteIds.every((id) => byId[id]?.sender_id === myId);

  const runForward = async (chatIds: string[]) => {
    const list = forwardMsgs;
    setForwardMsgs(null);
    if (!list || !list.length) return;
    exitSelect();
    try {
      await forwardMessages(chatIds, list);
      showToast(chatIds.length > 1 ? `Переслано в чатов: ${chatIds.length}` : "Переслано", "arrow-redo");
    } catch {
      showToast("Не удалось переслать. Проверьте соединение", "alert-circle");
    }
  };
  const openForward = (list: Message[]) => {
    const ok = list.filter(isStored);
    if (!ok.length) {
      showToast("Эти сообщения ещё не отправлены — пересылать нечего", "alert-circle");
      return;
    }
    if (ok.length < list.length) showToast("Неотправленные сообщения пропущены", "alert-circle");
    setForwardMsgs(ok);
  };

  // ---------- контекстное меню ----------
  const openMenu = (m: Message, at: { x: number; y: number } | null) => {
    if (selectMode) return;
    setMenu({ msg: m, at });
  };
  const menuMsg = menu ? byId[menu.msg.id] || menu.msg : null;

  const [langSheet, setLangSheet] = useState(false);
  const doTranslate = async (m: Message) => {
    if (getTranslation(m.id)?.status === "done") {
      hideTranslation(m.id);
      return;
    }
    try {
      await requestTranslation(m.id);
    } catch (e: any) {
      if (e instanceof api.PremiumRequiredError) {
        showToast("Перевод сообщений доступен с AVYRON Premium", "star");
        emitUi("openPremium");
      } else showToast(e?.message || "Не удалось перевести сообщение", "alert-circle");
    }
  };

  const buildActions = (m: Message): MenuAction[] => {
    const close = () => setMenu(null);
    const run = (fn: () => void) => () => {
      close();
      fn();
    };
    const mine = m.sender_id === myId;
    const stored = isStored(m);
    const sticker = !!parseSticker(m.content);
    const text = plainText(m);
    const atts = m.attachments || [];
    const out: MenuAction[] = [];

    if (m.status === "failed") {
      out.push({ key: "retry", icon: "refresh", label: "Отправить ещё раз", group: 0, onPress: run(() => retryMessage(chat.id, m.id)) });
    }
    if (stored) {
      out.push({ key: "reply", icon: "arrow-undo-outline", label: "Ответить", group: 0, onPress: run(() => startReply(m)) });
      out.push({ key: "forward", icon: "arrow-redo-outline", label: "Переслать", group: 0, onPress: run(() => openForward([m])) });
    }
    if (text) out.push({ key: "copy", icon: "copy-outline", label: "Копировать", group: 0, onPress: run(() => copyText(text)) });
    if (text && stored) {
      const shown = getTranslation(m.id)?.status === "done";
      out.push({ key: "translate", icon: shown ? "language" : "language-outline", label: shown ? "Скрыть перевод" : "Перевести", group: 0, onPress: run(() => doTranslate(m)) });
    }
    const editable = canEditMsg(m);
    if (editable) out.push({ key: "edit", icon: "create-outline", label: "Изменить", group: 0, onPress: run(() => startEdit(m)) });

    if (stored && canPinHere && !isSaved) {
      const pinned = pinnedSet.has(m.id);
      out.push({ key: "pin", icon: pinned ? "pin" : "pin-outline", label: pinned ? "Открепить" : "Закрепить", group: 1, onPress: run(() => doTogglePin(m)) });
    }
    if (isSaved && mine && stored) {
      out.push({
        key: "tags",
        icon: "pricetag-outline",
        label: "Теги",
        group: 1,
        onPress: run(() => {
          if (!hasPremium(user)) showToast("Теги — функция AVYRON Premium", "star");
          else setTagMsg(m);
        }),
      });
    }
    if (text && stored) out.push({ key: "trlang", icon: "globe-outline", label: `Язык перевода: ${langName(getTargetLang())}`, group: 1, onPress: run(() => setLangSheet(true)) });
    if (!selectMode) out.push({ key: "select", icon: "checkmark-circle-outline", label: "Выбрать", group: 1, onPress: run(() => startSelect(m)) });
    if (stored && Platform.OS === "web" && !isSaved) out.push({ key: "link", icon: "link-outline", label: "Скопировать ссылку", group: 1, onPress: run(() => copyLink(m)) });
    if (atts.length === 1 && atts[0].url && stored) {
      out.push({ key: "download", icon: "download-outline", label: "Скачать", group: 1, onPress: run(() => openAttachment(atts[0].url, atts[0].name)) });
    }
    if (stored) out.push({ key: "info", icon: "information-circle-outline", label: "Информация", group: 1, onPress: run(() => setInfoMsg(m)) });

    // пожаловаться можно на любое чужое сообщение, уже дошедшее до сервера
    if (!mine && stored && !isSaved) {
      out.push({
        key: "report",
        icon: "flag-outline",
        label: "Пожаловаться",
        danger: true,
        group: 2,
        onPress: run(() =>
          setReportTarget({
            kind: "message",
            messageId: m.id,
            userId: m.sender_id,
            name: m.sender?.display_name,
          })
        ),
      });
    }
    out.push({
      key: "delete",
      icon: "trash-outline",
      label: mine || !stored ? "Удалить" : "Удалить у меня",
      danger: true,
      group: 2,
      // неотправленное сообщение просто убираем; чужое можно скрыть только у себя
      onPress: run(() => (stored ? setDeleteIds([m.id]) : void deleteMessage(chat.id, m.id))),
    });
    return out;
  };
  const myReactions = useMemo(
    () => (menuMsg?.reactions ? Object.entries(menuMsg.reactions).filter(([, users]) => !!myId && users.includes(myId)).map(([e]) => e) : []),
    [menuMsg, myId]
  );

  // ---------- закреплённые сообщения ----------
  const pinIds = pinsByChat[chat.id];
  const pinnedSet = useMemo(() => new Set(pinIds || []), [pinIds]);
  const requestedPins = useRef(new Set<string>()).current;
  useEffect(() => {
    // закреп может быть старше окна из последних сообщений — подгружаем его отдельно, один раз
    (pinIds || []).forEach((id) => {
      if (byId[id] || requestedPins.has(id) || !api.isUuid(id)) return;
      requestedPins.add(id);
      api
        .fetchMessageById(id)
        .then((m) => {
          if (m) setPinnedExtra((prev) => ({ ...prev, [id]: m }));
        })
        .catch(() => requestedPins.delete(id));
    });
  }, [pinIds, byId, requestedPins]);
  const pinnedItems = useMemo(() => {
    const list: Message[] = [];
    (pinIds || []).forEach((id) => {
      const m = byId[id] || pinnedExtra[id];
      if (m) list.push(m);
    });
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    return list.map((m) => ({ id: m.id, text: stickerPreview(m.content) || attachmentLabel(m.attachments) || "Сообщение" }));
  }, [pinIds, byId, pinnedExtra]);
  // pinIdx — сколько закрепов «отступили» от самого нового; тап по панели листает назад по кругу
  const pinShown = pinnedItems.length ? pinnedItems.length - 1 - (pinIdx % pinnedItems.length) : 0;
  const openPinned = () => {
    const cur = pinnedItems[pinShown];
    if (!cur) return;
    if (!scrollToMessage(cur.id)) showToast("Это сообщение старше загруженной части чата", "pin");
    if (pinnedItems.length > 1) setPinIdx((i) => i + 1);
  };

  // ---------- поиск по чату ----------
  type SearchFilters = { kind: SearchKindFilter; from: string | null; date: string | null };
  const curFilters: SearchFilters = { kind: searchKind, from: searchFrom, date: searchDate };
  const filtersOn = (f: SearchFilters) => f.kind !== "all" || !!f.from || !!f.date;
  const dayKey = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  /** Совпадения по слову и фильтрам. Без слова и без фильтров ничего не ищем. */
  const findMatches = (q: string, f: SearchFilters = curFilters): string[] => {
    const needle = q.trim().toLowerCase();
    if (!needle && !filtersOn(f)) return [];
    return messages
      .filter((m) => {
        const atts = m.attachments || [];
        const text = plainText(m);
        if (f.from && m.sender_id !== f.from) return false;
        if (f.date && dayKey(m.created_at) !== f.date) return false;
        if (f.kind === "link" && !splitLinks(text).some((s) => s.url)) return false;
        if (f.kind === "photo" && !atts.some(isImageAtt)) return false;
        if (f.kind === "video" && !atts.some(isVideoAtt)) return false;
        if (f.kind === "file" && !atts.some(isDocAtt)) return false;
        if (f.kind === "voice" && !atts.some((a) => a.type === "voice")) return false;
        if (!needle) return true;
        return (text + " " + atts.map((a) => a.name || "").join(" ")).toLowerCase().includes(needle);
      })
      .map((m) => m.id);
  };
  const matches = useMemo(
    () => (searchOpen ? findMatches(searchQuery) : []),
    [searchOpen, searchQuery, searchKind, searchFrom, searchDate, messages] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const searchActive = searchQuery.trim().length > 0 || filtersOn(curFilters);
  const searchHintShown = useRef(false);
  const openSearch = () => {
    setSearchOpen(true);
    setSearchQuery("");
    setSearchPos(0);
    setSearchKind("all");
    setSearchFrom(null);
    setSearchDate(null);
    if (!searchHintShown.current && allMessages.length >= 120) {
      searchHintShown.current = true;
      showToast("Поиск идёт по загруженным сообщениям (последние 120)", "search");
    }
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
    setSearchKind("all");
    setSearchFrom(null);
    setSearchDate(null);
    setPeopleOpen(false);
  };
  /** Поменяли фильтр: пересчитываем и сразу показываем самое свежее совпадение. */
  const applyFilters = (next: Partial<SearchFilters>) => {
    const f: SearchFilters = { ...curFilters, ...next };
    if (next.kind !== undefined) setSearchKind(next.kind);
    if (next.from !== undefined) setSearchFrom(next.from);
    if (next.date !== undefined) setSearchDate(next.date);
    const ms = findMatches(searchQuery, f);
    setSearchPos(ms.length ? ms.length - 1 : 0);
    if (ms.length) scrollToMessage(ms[ms.length - 1]);
  };
  const searchPeople = useMemo<SearchPerson[]>(() => {
    const list: SearchPerson[] = [{ id: user?.id || "me", name: "Вы", avatar: user?.avatar_url }];
    if (chat.type === "direct" && chat.other_user) list.push({ id: chat.other_user.id, name: chat.other_user.display_name, avatar: chat.other_user.avatar_url });
    else (chat.members || []).forEach((p) => list.push({ id: p.id, name: p.display_name, avatar: p.avatar_url }));
    return list;
  }, [chat, user?.id, user?.avatar_url]);
  /** Список найденного: новые сверху. */
  const searchHits = useMemo<SearchHit[]>(() => {
    if (!searchOpen) return [];
    const out: SearchHit[] = [];
    for (let i = matches.length - 1; i >= 0 && out.length < 100; i--) {
      const m = byId[matches[i]];
      if (!m) continue;
      const atts = m.attachments || [];
      const first = atts[0];
      const icon = first
        ? isImageAtt(first) ? "image-outline" : isVideoAtt(first) ? "videocam-outline" : first.type === "voice" ? "mic-outline" : first.type === "location" ? "location-outline" : first.type === "contact" ? "person-outline" : first.type === "game" ? "game-controller-outline" : first.type === "watch" ? "film-outline" : "document-outline"
        : splitLinks(plainText(m)).some((s) => s.url) ? "link-outline" : undefined;
      out.push({
        id: m.id,
        author: nameOf(m),
        when: `${formatDayLabel(m.created_at)}, ${formatClock(m.created_at)}`,
        text: plainText(m) || (first?.name ? first.name : attachmentLabel(atts)) || "Сообщение",
        icon: icon as SearchHit["icon"],
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen, matches, byId, user?.id]);
  const pickHit = (id: string) => {
    const i = matches.indexOf(id);
    if (i >= 0) setSearchPos(i);
    scrollToMessage(id);
  };
  // Ctrl+F — поиск по чату (в браузере обычный поиск по странице здесь бесполезен, его сочетание отдаём чату)
  useHotkey("mod+f", () => {
    if (!searchOpen) openSearch();
  });
  // кнопка «Поиск» в профиле собеседника
  useUiEvent("openChatSearch", () => {
    if (!searchOpen) openSearch();
  });
  // Ctrl+Shift+M — звук чата
  useHotkey("mod+shift+m", () => {
    const willMute = !chat.is_muted;
    toggleMute(chat.id);
    showToast(willMute ? "Уведомления чата отключены" : "Уведомления чата включены", willMute ? "volume-mute" : "volume-high");
  });
  useHotkey("mod+/", () => setShortcutsOpen(true));

  const changeQuery = (q: string) => {
    setSearchQuery(q);
    const ms = findMatches(q);
    setSearchPos(ms.length ? ms.length - 1 : 0);
    if (ms.length) scrollToMessage(ms[ms.length - 1]);
  };
  const stepSearch = (dir: -1 | 1) => {
    if (!matches.length) return;
    const next = (searchPos + dir + matches.length) % matches.length;
    setSearchPos(next);
    scrollToMessage(matches[next]);
  };
  const searchIndex = matches.length ? matches.length - Math.min(searchPos, matches.length - 1) : 0;

  // всё, от чего зависит вид пузырей, но чего нет в самих строках: без этого FlatList не перерисует видимые сообщения
  const listState = useMemo(
    () => ({ selectMode, selectedSet, editingId: editing?.id, pinnedSet, q: searchOpen ? searchQuery : "", highlightId, offline, lite }),
    [selectMode, selectedSet, editing?.id, pinnedSet, searchOpen, searchQuery, highlightId, offline, lite]
  );

  const renderItem = ({ item }: { item: Row }) => {
    if (item.kind === "date") {
      return (
        <View style={styles.dateWrap}>
          <View style={[styles.datePill, { backgroundColor: c.pill }]}>
            <Text style={[styles.dateText, { color: c.isDark ? "#E2E8F0" : "#334155" }]}>{item.label}</Text>
          </View>
        </View>
      );
    }
    if (item.kind === "unread") {
      return (
        <View style={[styles.unread, { backgroundColor: c.pill }]}>
          <Text style={[styles.unreadText, { color: c.accent }]}>Непрочитанные сообщения</Text>
        </View>
      );
    }
    const m = item.m;
    const isMine = m.sender_id === user?.id;
    const reply = m.reply_to_id ? byId[m.reply_to_id] : undefined;
    return (
      <MessageBubble
        message={m}
        isMine={isMine}
        isFirstInGroup={item.first}
        isLastInGroup={item.last}
        showSenderName={isGroup}
        showAvatarSlot={isGroup}
        senderColor={colorOf(m)}
        replyTo={reply}
        replyToName={nameOf(reply)}
        myUserId={user?.id}
        animateIn={!lite && !initialIds.has(m.id)}
        highlighted={highlightId === m.id}
        selectMode={selectMode}
        selected={selectedSet.has(m.id)}
        onToggleSelect={toggleSelect}
        editing={editing?.id === m.id}
        pinned={pinnedSet.has(m.id)}
        searchQuery={searchOpen ? searchQuery : undefined}
        offline={offline}
        onContextMenu={(msg, at) => openMenu(msg, at)}
        onLongPress={(msg) => {
          hapticHeavy();
          openMenu(msg, null);
        }}
        onDoublePress={(msg) => {
          hapticTap();
          toggleReaction(chat.id, msg.id, "❤️");
        }}
        onReactionPress={(msg, emoji) => toggleReaction(chat.id, msg.id, emoji)}
        onReplyPress={scrollToMessage}
        onRetry={(msg) => retryMessage(chat.id, msg.id)}
        onCancelSend={(msg) => {
          cancelSend(chat.id, msg.id);
          showToast("Отправка отменена", "close-circle");
        }}
        onOpenMedia={openMedia}
        onOpenContact={openContact}
        onOpenGame={setGameOpenId}
        onOpenWatch={setWatchAtt}
      />
    );
  };

  const options: { icon: IconName; label: string; onPress: () => void; danger?: boolean }[] = [
    { icon: chat.is_muted ? "volume-high-outline" : "volume-mute-outline", label: chat.is_muted ? "Включить уведомления" : "Без звука", onPress: () => toggleMute(chat.id) },
    { icon: chat.is_pinned ? "pin" : "pin-outline", label: chat.is_pinned ? "Открепить чат" : "Закрепить чат", onPress: () => togglePin(chat.id) },
    { icon: "information-circle-outline", label: "Информация", onPress: onOpenInfo },
    { icon: "color-palette-outline", label: "Фон чата", onPress: () => setWallpaperOpen(true) },
    ...((chat.type === "direct" || chat.type === "group") && paneW > 0 && paneW < 520
      ? [{ icon: "call-outline" as IconName, label: "Аудиозвонок", onPress: () => onCall(false) }]
      : []),
    ...(chat.type === "saved" ? [] : [{ icon: "sparkles-outline" as IconName, label: "Сводка чата (ИИ)", onPress: () => setSummaryOpen(true) }]),
    { icon: "search-outline", label: "Поиск по чату", onPress: openSearch },
    { icon: "keypad-outline", label: "Горячие клавиши", onPress: () => setShortcutsOpen(true) },
    ...(chat.type === "saved"
      ? []
      : [
          {
            icon: "exit-outline" as IconName,
            label: chat.type === "direct" ? "Удалить чат" : "Покинуть чат",
            onPress: () => {
              leaveChat(chat.id);
              onBack();
              showToast(chat.type === "direct" ? "Чат удалён" : "Вы вышли из чата", "exit");
            },
            danger: true,
          },
        ]),
  ];

  return (
    <View ref={rootRef} style={[styles.root, { backgroundColor: c.chatBg }]} onLayout={onRootLayout}>
      <Wallpaper chatId={chat.id} />
      {searchOpen ? (
        <ChatSearchBar
          query={searchQuery}
          onChange={changeQuery}
          count={matches.length}
          index={searchIndex}
          onPrev={() => stepSearch(-1)}
          onNext={() => stepSearch(1)}
          onClose={closeSearch}
          active={searchActive}
        />
      ) : selectMode ? (
        <SelectionBar
          count={selectedMsgs.length}
          canCopy={selectedMsgs.some((m) => !!plainText(m))}
          onClose={exitSelect}
          onCopy={() => {
            copyText(selectedMsgs.map(plainText).filter(Boolean).join("\n"));
            exitSelect();
          }}
          onForward={() => openForward(selectedMsgs)}
          onDelete={() => setDeleteIds(selectedMsgs.map((m) => m.id))}
        />
      ) : (
        <ChatHeader
          chat={chat}
          typingName={typingName}
          showBack={showBack}
          onBack={onBack}
          onOpenInfo={onOpenInfo}
          onCall={onCall}
          onMenu={() => setOptionsOpen(true)}
          onSearch={openSearch}
          hideAudio={paneW > 0 && paneW < 520}
          hideSearch={paneW > 0 && paneW < 400}
        />
      )}
      {searchOpen && (
        <ChatSearchPanel
          query={searchQuery}
          kind={searchKind}
          onKind={(k) => applyFilters({ kind: k })}
          people={searchPeople}
          from={searchFrom}
          onFrom={(id) => applyFilters({ from: id })}
          date={searchDate}
          onDate={(d) => applyFilters({ date: d })}
          hits={searchHits}
          currentId={matches.length ? matches[Math.min(searchPos, matches.length - 1)] : null}
          onPick={pickHit}
          active={searchActive}
          partial={allMessages.length >= 120}
          onOpenPeople={() => setPeopleOpen(true)}
        />
      )}
      <ConnectionBanner state={connection} />
      {!searchOpen && pinnedItems.length > 0 && (
        <PinnedBar items={pinnedItems} index={pinShown} onPress={openPinned} onUnpin={canPinHere && !selectMode ? () => doTogglePin({ id: pinnedItems[pinShown].id } as Message) : null} />
      )}

      {isSaved && tagCounts.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tagBar} contentContainerStyle={styles.tagBarContent}>
          {[["", allMessages.length] as [string, number], ...tagCounts].map(([t, n]) => {
            const on = (t || null) === activeTag;
            return (
              <Pressable
                key={t || "all"}
                onPress={() => setActiveTag(t || null)}
                style={[styles.tagChip, { backgroundColor: on ? c.accent : c.pill }]}
              >
                <Text style={{ color: on ? "#fff" : c.text, fontWeight: "700", fontSize: 13.5 }}>{t ? `#${t}` : "Все"}</Text>
                <Text style={{ color: on ? "rgba(255,255,255,0.8)" : c.textSecondary, fontSize: 12.5, marginLeft: 5 }}>{n}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <View style={styles.listWrap}>
        <Animated.View style={{ flex: 1, opacity: listFade }}>
        {settled && (
        <FlatList
          ref={listRef}
          data={rows}
          extraData={listState}
          keyExtractor={(r) => r.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          onScroll={onScroll}
          scrollEventThrottle={32}
          initialNumToRender={14}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={50}
          windowSize={lite ? 5 : 9}
          removeClippedSubviews={Platform.OS === "android"}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          onContentSizeChange={() => {
            // пустую ленту (спиннер, «Пока нет сообщений») не считаем: ждём, пока появятся сами сообщения
            if (!initialScrollDone.current && rows.length > 0) {
              initialScrollDone.current = true;
              listRef.current?.scrollToEnd({ animated: false });
              setTimeout(() => {
                listRef.current?.scrollToEnd({ animated: false });
                setPositioned(true);
              }, 50);
            }
          }}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.5, animated: true }), 250);
          }}
          ListEmptyComponent={
            isLoadingMessages ? (
              <View style={styles.empty}>
                <ActivityIndicator color={c.accent} />
              </View>
            ) : (
            <View style={styles.empty}>
              <View style={[styles.emptyCard, { backgroundColor: c.pill }]}>
                <Text style={{ fontSize: 44 }}>{isChannel ? "📣" : chat.type === "saved" ? "🔖" : "👋"}</Text>
                <Text style={[styles.emptyTitle, { color: c.text }]}>{isChannel ? "Пока нет публикаций" : chat.type === "saved" ? "Здесь ваши заметки" : "Пока нет сообщений"}</Text>
                <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                  {isChannel
                    ? canPostHere
                      ? "Напишите первую публикацию — её увидят все подписчики"
                      : "Новые публикации канала появятся здесь"
                    : chat.type === "saved"
                      ? "Сохраняйте сюда тексты, файлы, фото и ссылки, чтобы они всегда были под рукой"
                      : "Напишите что-нибудь или отправьте приветствие"}
                </Text>
                {!isChannel && chat.type !== "saved" && (
                  <Pressable onPress={() => handleSend("Привет! 👋")} style={[styles.helloBtn, { backgroundColor: c.accentSoft }]}>
                    <Text style={{ color: c.accent, fontWeight: "700" }}>Сказать «Привет! 👋»</Text>
                  </Pressable>
                )}
              </View>
            </View>
            )
          }
          ListFooterComponent={
            typingName ? (
              <View style={[styles.typingBubble, { backgroundColor: c.bubbleIn }]}>
                <TypingDots color={c.textSecondary} size={7} />
              </View>
            ) : undefined
          }
        />
        )}
        </Animated.View>

        {/* scroll to bottom */}
        <Animated.View
          pointerEvents={showDown || newBelow > 0 ? "auto" : "none"}
          style={[
            styles.downBtnWrap,
            { opacity: downAnim, transform: [{ scale: downAnim }, { translateY: downAnim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] },
          ]}
        >
          <Pressable
            onPress={() => {
              listRef.current?.scrollToEnd({ animated: true });
              setNewBelow(0);
            }}
            accessibilityLabel={newBelow > 0 ? "Перейти к новым сообщениям" : "Вниз"}
            style={[newBelow > 0 ? styles.newPill : styles.downBtn, { backgroundColor: newBelow > 0 ? c.accent : c.elevated }]}
          >
            <Ionicons name="arrow-down" size={newBelow > 0 ? 17 : 22} color={newBelow > 0 ? "#fff" : c.textSecondary} />
            {newBelow > 0 && (
              <Text style={styles.newPillText}>{newBelow === 1 ? "Новое сообщение" : `Новые сообщения · ${newBelow}`}</Text>
            )}
          </Pressable>
        </Animated.View>
      </View>

      {peerBlocked ? (
        <View style={[styles.channelBar, { backgroundColor: c.surface, borderTopColor: c.border, paddingBottom: insets.bottom + 10 }]}>
          <Text style={{ color: c.textSecondary, fontSize: 13.5, marginBottom: 2 }}>Вы заблокировали этого человека</Text>
          <Pressable onPress={() => chat.other_user && unblockUser(chat.other_user.id)} style={({ pressed }) => [styles.channelBtn, pressed && { opacity: 0.6 }]}>
            <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15.5 }}>Разблокировать</Text>
          </Pressable>
        </View>
      ) : !canPostHere ? (
        <View style={[styles.channelBar, { backgroundColor: c.surface, borderTopColor: c.border, paddingBottom: insets.bottom + 10 }]}>
          <Pressable onPress={() => toggleMute(chat.id)} style={({ pressed }) => [styles.channelBtn, pressed && { opacity: 0.6 }]}>
            <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15.5 }}>{chat.is_muted ? "Включить уведомления" : "Отключить уведомления"}</Text>
          </Pressable>
        </View>
      ) : (
        <MessageInput
          ref={inputHandle}
          onSend={handleSend}
          onSendCard={handleSendCard}
          onStartGame={chat.type === "direct" || chat.type === "group" ? startGame : undefined}
          gameGroup={chat.type === "group"}
          onEditLast={editLast}
          onTyping={() => notifyTyping(chat.id)}
          replyTo={replyTo}
          replyToName={nameOf(replyTo || undefined)}
          onCancelReply={() => setReplyTo(null)}
          editing={editing}
          onSaveEdit={saveEdit}
          onCancelEdit={() => setEditing(null)}
          bottomInset={kb > 0 ? 0 : insets.bottom}
          onMicPress={() => showToast("Этот браузер не поддерживает запись голоса. Попробуйте Chrome, Edge, Firefox или Safari", "mic")}
          onError={(msg) => showToast(msg, "alert-circle")}
        />
      )}
      <View style={{ height: kbSpace }} />

      <MessageContextMenu
        message={menuMsg}
        isMine={menuMsg?.sender_id === user?.id}
        anchor={menu?.at ?? null}
        actions={menuMsg ? buildActions(menuMsg) : []}
        myReactions={myReactions}
        canReact={!!menuMsg && isStored(menuMsg)}
        onReact={(e) => {
          if (menuMsg) toggleReaction(chat.id, menuMsg.id, e);
          setMenu(null);
        }}
        onClose={() => setMenu(null)}
      />

      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />

      <DeleteSheet
        visible={!!deleteIds}
        count={deleteIds?.length || 0}
        canDeleteForAll={canDeleteForAll}
        onDelete={runDelete}
        onClose={() => setDeleteIds(null)}
      />

      {dropActive && <DropOverlay />}

      <ShortcutsSheet visible={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <SearchPeopleSheet visible={peopleOpen} onClose={() => setPeopleOpen(false)} people={searchPeople} from={searchFrom} onFrom={(id) => applyFilters({ from: id })} />

      <MediaViewer items={viewerItems} index={viewerIdx} onIndex={setViewerIdx} onClose={() => setViewerIdx(null)} onWatch={chat.type === "saved" || isChannel ? undefined : startWatch} />
      <WatchTogether
        visible={!!watchAtt}
        roomId={watchAtt?.watch_id}
        url={watchAtt?.url || ""}
        title={watchAtt?.name}
        me={{ id: user?.id || "me", name: user?.display_name || "Вы", avatar: user?.avatar_url }}
        onClose={() => setWatchAtt(null)}
      />

      <EffectOverlay />

      <GameModal gameId={gameOpenId} myId={user?.id} members={chat.members || []} onClose={() => setGameOpenId(null)} onRematch={startGame} />

      <ForwardSheet visible={!!forwardMsgs} count={forwardMsgs?.length || 0} onClose={() => setForwardMsgs(null)} onForward={runForward} />

      <TranslateLangSheet visible={langSheet} onClose={() => setLangSheet(false)} />

      <ChatSummarySheet
        visible={summaryOpen}
        chatId={chat.id}
        title={chat.title}
        lastKey={(() => {
          for (let i = allMessages.length - 1; i >= 0; i--) if (isStored(allMessages[i])) return allMessages[i].id;
          return null;
        })()}
        onClose={() => setSummaryOpen(false)}
        onCopy={copyText}
      />

      <MessageInfoSheet
        message={infoMsg}
        isMine={infoMsg?.sender_id === user?.id}
        authorName={infoMsg ? nameOf(infoMsg) : ""}
        onClose={() => setInfoMsg(null)}
      />

      <TagEditorSheet
        visible={!!tagMsg}
        onClose={() => setTagMsg(null)}
        tags={tagMsg?.tags || []}
        suggestions={tagCounts.map(([t]) => t)}
        onSave={async (next) => {
          if (!tagMsg) return;
          try {
            await setMessageTags(chat.id, tagMsg.id, next);
          } catch (err: any) {
            showToast(err?.message || "Не удалось сохранить теги", "alert-circle");
          }
        }}
      />

      <BottomSheet visible={optionsOpen} onClose={() => setOptionsOpen(false)} heightRatio={0.62} scroll>
        <Text style={[styles.sheetTitle, { color: c.text }]}>{chat.title}</Text>
        {options.map((o) => (
          <Pressable
            key={o.label}
            onPress={() => {
              setOptionsOpen(false);
              setTimeout(o.onPress, 180);
            }}
            style={({ pressed, hovered }: any) => [styles.option, (pressed || hovered) && { backgroundColor: c.pressed }]}
          >
            <Ionicons name={o.icon} size={22} color={o.danger ? c.danger : c.accent} />
            <Text style={[styles.optionText, { color: o.danger ? c.danger : c.text }]}>{o.label}</Text>
          </Pressable>
        ))}
      </BottomSheet>

      <WallpaperSheet visible={wallpaperOpen} chatId={chat.id} onClose={() => setWallpaperOpen(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  tagBar: { flexGrow: 0, maxHeight: 48 },
  tagBarContent: { paddingHorizontal: 10, paddingVertical: 8, gap: 8, alignItems: "center" },
  tagChip: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, height: 32, borderRadius: 16 },
  listWrap: { flex: 1 },
  listContent: { paddingTop: 8, paddingBottom: 10, flexGrow: 1 },
  dateWrap: { alignItems: "center", marginVertical: 10 },
  datePill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 },
  dateText: { fontSize: 13, fontWeight: "600" },
  unread: { alignItems: "center", paddingVertical: 5, marginVertical: 8 },
  unreadText: { fontSize: 13, fontWeight: "700" },
  typingBubble: {
    alignSelf: "flex-start",
    marginLeft: 10,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    borderBottomLeftRadius: 5,
  },
  downBtnWrap: { position: "absolute", right: 14, bottom: 14 },
  downBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", boxShadow: "0 4px 14px rgba(0,0,0,0.25)" },
  newPill: { height: 40, borderRadius: 20, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 6, boxShadow: "0 4px 14px rgba(0,0,0,0.3)" },
  newPillText: { color: "#fff", fontSize: 13.5, fontWeight: "700" },
  downBadge: { position: "absolute", top: -6, right: -2, minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  downBadgeText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  channelBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, alignItems: "center" },
  channelBtn: { paddingVertical: 6, paddingHorizontal: 20 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyCard: { alignItems: "center", borderRadius: 24, padding: 24, maxWidth: 300 },
  emptyTitle: { fontSize: 17, fontWeight: "700", marginTop: 8 },
  emptyText: { fontSize: 14, textAlign: "center", marginTop: 6, lineHeight: 20 },
  helloBtn: { marginTop: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  sheetTitle: { fontSize: 17, fontWeight: "700", paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 20, paddingVertical: 14 },
  optionText: { fontSize: 16, fontWeight: "500" },
});
