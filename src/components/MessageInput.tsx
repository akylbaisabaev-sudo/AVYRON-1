import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Animated,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputContentSizeChangeEvent,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { Attachment, GameKind, Message, Profile, userTier } from "../types";
import { PendingAttachment, attachmentLabel } from "../context/ChatContext";
import {
  MAX_ATTACHMENTS,
  PickResult,
  filesToPending,
  hasSystemCameraPicker,
  pickCamera,
  pickDocuments,
  pickGallery,
  pickPhotos,
  pickVideos,
  rejectedText,
  releasePending,
} from "../lib/pickFiles";
import { fileGlyph } from "./FileChip";
import { AttachPreviewSheet } from "./AttachPreviewSheet";
import { CameraSheet } from "./CameraSheet";
import { LocationSheet } from "./LocationSheet";
import { GamePickerSheet } from "./GamePickerSheet";
import { GameStatsSheet } from "./GameStatsSheet";
import { GameModal } from "./GameModal";
import { ContactPickerSheet } from "./ContactPickerSheet";
import { uuidv4 } from "../lib/uuid";
import { useHotkey } from "../lib/hotkeys";
import { ND, easeOut, isWeb } from "../lib/anim";
import { hapticImpact, hapticTap } from "../lib/haptics";
import { IconButton } from "./IconButton";
import { PressableScale } from "./PressableScale";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { EmojiPanel } from "./EmojiPanel";
import { stickerPreview } from "../lib/stickers";
import { VoiceRecordBar } from "./VoiceRecordBar";
import { VoiceResult, voiceSupported } from "../lib/voice";
import { NoteResult, videoNoteSupported } from "../lib/videoNote";
import { VideoNoteRecorder } from "./VideoNoteRecorder";

const EMOJIS = (
  "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 😎 🤩 🥳 😏 😒 😔 😢 😭 😤 😡 🤯 😳 🥺 😱 🤔 🤫 🙄 😴 🤗 " +
  "👍 👎 👌 ✌️ 🤞 🤝 👏 🙌 🙏 💪 👋 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ✨ ⭐ 🎉 🎁 🚀 ⚡ 💡 📌 ✅ ❌ ☕ 🍕 🍔 🍰 🌹 🌈 ☀️ 🌙 🏔️ 🐱 🐶"
).split(" ");

interface Props {
  onSend: (text: string, attachments?: PendingAttachment[] | null) => void;
  onTyping?: () => void;
  replyTo?: Message | null;
  replyToName?: string;
  onCancelReply?: () => void;
  /** режим редактирования: текст сообщения переносится в поле, вместо отправки — сохранение */
  editing?: Message | null;
  onSaveEdit?: (text: string) => void;
  onCancelEdit?: () => void;
  bottomInset: number;
  onMicPress?: () => void;
  onError?: (msg: string) => void;
  /** карточка без файла: контакт или геопозиция */
  onSendCard?: (att: Attachment) => void;
  /** начать игру в этом чате (пункт «Игра» в меню вложений; нет — пункта нет) */
  onStartGame?: (kind: GameKind) => void;
  /** это групповой чат (в нём доступна мафия) */
  gameGroup?: boolean;
  /** стрелка вверх в пустом поле: изменить своё последнее сообщение */
  onEditLast?: () => void;
}

/** Снаружи (перетаскивание файлов на чат) можно добавить файлы в предпросмотр. */
export interface MessageInputHandle {
  addFiles: (files: File[]) => void;
  /** окно предпросмотра сейчас открыто (перетаскивание на него тоже добавляет файлы) */
  previewOpen: () => boolean;
}

export const MessageInput = forwardRef<MessageInputHandle, Props>(({ onSend, onTyping, replyTo, replyToName, onCancelReply, editing, onSaveEdit, onCancelEdit, bottomInset, onMicPress, onError, onSendCard, onStartGame, gameGroup, onEditLast }, ref) => {
  const { c } = useTheme();
  const { settings, lite } = useSettings();
  const { user } = useAuth();
  const { showToast } = useToast();
  const tier = userTier(user);
  const [text, setText] = useState("");
  /** выбранные файлы в окне предпросмотра; null — окно закрыто */
  const [preview, setPreview] = useState<PendingAttachment[] | null>(null);
  const previewRef = useRef<PendingAttachment[] | null>(null);
  previewRef.current = preview;
  const [cameraOpen, setCameraOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  /** партия соревнования, открытая прямо из вкладки «Соревнование» (она идёт в личном чате с соперником) */
  const [matchGame, setMatchGame] = useState<{ id: string; members: Profile[] } | null>(null);
  const [inputHeight, setInputHeight] = useState(22);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  /** идёт запись голосового */
  const [recording, setRecording] = useState(false);
  /** «выстрел» кнопки отправки */
  const fire = useRef(new Animated.Value(0)).current;
  const attachAnim = useRef(new Animated.Value(0)).current;
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const lastTyping = useRef(0);

  // Esc закрывает открытое меню вложений или панель эмодзи
  useHotkey(
    "escape",
    () => {
      setAttachOpen(false);
      setEmojiOpen(false);
    },
    { enabled: attachOpen || emojiOpen, allowInInput: true }
  );

  const hasText = text.trim().length > 0;
  // при редактировании отправить можно только изменённый текст (или пустой, если у сообщения есть вложение)
  const editChanged = !!editing && text.trim() !== (editing.content || "").trim();
  const canSend = editing ? editChanged && (hasText || !!editing.attachments?.length) : hasText;
  const morph = useRef(new Animated.Value(0)).current;
  const barOn = !!(replyTo || editing);
  const replyAnim = useRef(new Animated.Value(barOn ? 1 : 0)).current;
  const emojiAnim = useRef(new Animated.Value(0)).current;
  const lastBar = useRef<{ m: Message; name?: string; edit: boolean } | null>(null);
  if (editing) lastBar.current = { m: editing, edit: true };
  else if (replyTo) lastBar.current = { m: replyTo, name: replyToName, edit: false };

  useEffect(() => {
    Animated.spring(morph, { toValue: canSend || editing ? 1 : 0, useNativeDriver: ND, damping: 14, stiffness: 260 }).start();
  }, [canSend, editing, morph]);

  useEffect(() => {
    Animated.timing(replyAnim, { toValue: barOn ? 1 : 0, duration: 220, easing: easeOut, useNativeDriver: false }).start();
    if (replyTo) inputRef.current?.focus();
  }, [barOn, replyTo, replyAnim]);

  // Начали или закончили редактирование: переносим текст в поле / очищаем его
  const prevEditId = useRef<string | null>(null);
  useEffect(() => {
    const id = editing?.id ?? null;
    if (id && id !== prevEditId.current) {
      setText(editing?.content || "");
      setAttachOpen(false);
      setEmojiOpen(false);
      setTimeout(() => inputRef.current?.focus(), 40);
    } else if (!id && prevEditId.current) {
      setText("");
      setInputHeight(22);
    }
    prevEditId.current = id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  useEffect(() => {
    Animated.timing(emojiAnim, { toValue: emojiOpen ? 1 : 0, duration: 260, easing: easeOut, useNativeDriver: false }).start();
  }, [emojiOpen, emojiAnim]);

  useEffect(() => {
    Animated.spring(attachAnim, { toValue: attachOpen ? 1 : 0, useNativeDriver: ND, damping: 16, stiffness: 240 }).start();
  }, [attachOpen, attachAnim]);

  /** Выбранные файлы попадают в окно предпросмотра (к уже добавленным), лишнее и запрещённое отсеиваем с понятной причиной. */
  const addPicked = (res: PickResult) => {
    const bad = rejectedText(res.rejected);
    if (bad) onError?.(`Не добавлено: ${bad}`);
    else if (res.tooBig.length) onError?.(`Слишком большой файл (лимит 50 МБ): ${res.tooBig.join(", ")}`);
    if (!res.items.length) return;
    const base = previewRef.current || [];
    const room = Math.max(0, MAX_ATTACHMENTS - base.length);
    const take = res.items.slice(0, room);
    const extra = res.items.slice(room);
    extra.forEach(releasePending);
    if (extra.length) onError?.(`За раз можно отправить не больше ${MAX_ATTACHMENTS} файлов`);
    if (take.length) setPreview([...base, ...take]);
  };

  const runPick = async (fn: () => Promise<PickResult>) => {
    hapticTap();
    setAttachOpen(false);
    try {
      addPicked(await fn());
    } catch (err: any) {
      onError?.(err?.message || "Не удалось выбрать файл");
    }
  };

  /** «Камера»: на телефоне открывается системная камера, на компьютере — свой экран съёмки. */
  const openCamera = () => {
    hapticTap();
    setAttachOpen(false);
    setEmojiOpen(false);
    if (hasSystemCameraPicker()) runPick(pickCamera);
    else setCameraOpen(true);
  };

  /** «Кружок»: запись видеосообщения с камеры и микрофона. */
  const openNote = () => {
    hapticTap();
    setAttachOpen(false);
    setEmojiOpen(false);
    setNoteOpen(true);
  };

  /** Кружок записан: отправляем его как видео с пометкой «круглое». */
  const sendNote = (r: NoteResult) => {
    try {
      const G: any = globalThis;
      const name = `videonote-${Date.now()}.${r.ext}`;
      // на телефоне кружок уже лежит файлом (r.uri), в браузере оборачиваем blob в File
      const file: Blob = !r.uri && typeof G.File === "function" ? new G.File([r.blob], name, { type: r.mime }) : r.blob;
      const att: PendingAttachment = {
        localId: `note-${Date.now()}`,
        kind: "video",
        round: true,
        uri: r.uri ?? URL.createObjectURL(file),
        name,
        size: file.size,
        mime: r.mime,
        file,
        width: r.size,
        height: r.size,
        duration: Math.max(1, Math.round(r.duration)),
      };
      onSend("", [att]);
    } catch (err: any) {
      onError?.(err?.message || "Не удалось отправить кружок");
    }
  };

  /** Кнопка «+» в окне предпросмотра: добавить ещё файлы. */
  const addMore = () => {
    const cur = previewRef.current || [];
    const onlyMedia = cur.every((a) => a.kind === "image" || a.kind === "video");
    runPick(isWeb || !onlyMedia ? pickDocuments : pickGallery);
  };

  const closePreview = () => {
    (previewRef.current || []).forEach(releasePending);
    setPreview(null);
  };

  /** Файлы из перетаскивания и буфера обмена. */
  const addFilesImpl = async (files: File[]) => {
    if (!files.length) return;
    if (editing) {
      onError?.("Во время редактирования файлы добавить нельзя");
      return;
    }
    if (recording) return;
    try {
      addPicked(await filesToPending(files));
      setAttachOpen(false);
      setEmojiOpen(false);
    } catch (err: any) {
      onError?.(err?.message || "Не удалось добавить файл");
    }
  };
  const addFilesRef = useRef(addFilesImpl);
  addFilesRef.current = addFilesImpl;
  useImperativeHandle(ref, () => ({ addFiles: (files: File[]) => void addFilesRef.current(files), previewOpen: () => !!previewRef.current }), []);

  // Вставка из буфера обмена (Ctrl+V): скриншот или скопированные файлы идут в предпросмотр, обычный текст вставляется как всегда
  useEffect(() => {
    if (!isWeb) return;
    const doc: any = (globalThis as any).document;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (!files.length) return;
      const t: any = e.target;
      const tag = String(t?.tagName || "").toLowerCase();
      const editable = tag === "input" || tag === "textarea" || !!t?.isContentEditable;
      // файл вставляют в чужое поле (поиск, подпись в окне предпросмотра) — не мешаем
      if (editable && t !== (inputRef.current as any)) return;
      e.preventDefault();
      void addFilesRef.current(files);
    };
    doc.addEventListener("paste", onPaste);
    return () => doc.removeEventListener("paste", onPaste);
  }, []);

  /** Окно предпросмотра: отправляем выбранное с подписью (подпись из окна заменяет текст в поле). */
  const sendPreview = (caption: string, items: PendingAttachment[]) => {
    hapticImpact();
    fire.setValue(0);
    Animated.timing(fire, { toValue: 1, duration: 420, easing: easeOut, useNativeDriver: ND }).start();
    onSend(caption, items);
    setPreview(null);
    setText("");
    setInputHeight(22);
  };

  const sendContact = (p: Profile) => {
    setContactOpen(false);
    hapticImpact();
    onSendCard?.({ id: uuidv4(), type: "contact", url: "", name: p.display_name, user_id: p.id, username: p.username, phone: p.phone || undefined, avatar_url: p.avatar_url || null });
  };

  const sendLocation = (lat: number, lng: number) => {
    setLocationOpen(false);
    hapticImpact();
    onSendCard?.({ id: uuidv4(), type: "location", url: "", name: "Геопозиция", lat, lng });
  };

  const send = () => {
    if (editing) {
      if (!canSend) {
        // ничего не изменили — просто закрываем правку
        onCancelEdit?.();
        return;
      }
      hapticImpact();
      onSaveEdit?.(text.trim());
      return;
    }
    if (!canSend) {
      if (voiceSupported()) {
        hapticTap();
        setEmojiOpen(false);
        setAttachOpen(false);
        setRecording(true);
      } else onMicPress?.();
      return;
    }
    hapticImpact();
    fire.setValue(0);
    Animated.timing(fire, { toValue: 1, duration: 420, easing: easeOut, useNativeDriver: ND }).start();
    onSend(text.trim(), null);
    setText("");
    setAttachOpen(false);
    setInputHeight(22);
  };

  /** Запись закончена: превращаем её в вложение-голосовое и отправляем сразу. */
  const sendVoice = (r: VoiceResult) => {
    setRecording(false);
    try {
      const G: any = globalThis;
      const name = `voice-${Date.now()}.${r.ext}`;
      // на телефоне запись уже лежит файлом (r.uri), в браузере оборачиваем blob в File
      const file: Blob = !r.uri && typeof G.File === "function" ? new G.File([r.blob], name, { type: r.mime }) : r.blob;
      const att: PendingAttachment = {
        localId: `voice-${Date.now()}`,
        kind: "voice",
        uri: r.uri ?? URL.createObjectURL(file),
        name,
        size: file.size,
        mime: r.mime,
        file,
        duration: Math.max(1, Math.round(r.duration)),
        waveform: r.waveform,
      };
      onSend("", [att]);
    } catch (err: any) {
      onError?.(err?.message || "Не удалось отправить голосовое");
    }
  };

  const onContentSize = (e: TextInputContentSizeChangeEvent) => {
    const h = e.nativeEvent.contentSize.height;
    setInputHeight(Math.max(22, Math.min(120, h)));
  };

  const onKeyPress = (e: any) => {
    if (isWeb && e.nativeEvent?.key === "Escape") {
      if (editing) onCancelEdit?.();
      else if (replyTo) onCancelReply?.();
      return;
    }
    if (!isWeb) return;
    const ne = e.nativeEvent || {};
    // Ctrl+Enter (на Mac Cmd+Enter) отправляет всегда, как бы ни была настроена обычная клавиша Enter
    if (ne.key === "Enter" && (ne.ctrlKey || ne.metaKey)) {
      e.preventDefault?.();
      send();
      return;
    }
    // Стрелка вверх в пустом поле — изменить последнее своё сообщение
    if (ne.key === "ArrowUp" && !ne.shiftKey && !ne.altKey && !ne.ctrlKey && !ne.metaKey && !text && !editing && onEditLast) {
      e.preventDefault?.();
      onEditLast();
      return;
    }
    // Enter отправляет (если так выбрано в настройках), Shift+Enter — новая строка
    if (settings.enterToSend && ne.key === "Enter" && !ne.shiftKey) {
      e.preventDefault?.();
      send();
    }
  };

  const toggleEmoji = () => {
    hapticTap();
    if (!emojiOpen && !isWeb) inputRef.current?.blur();
    setAttachOpen(false);
    setEmojiOpen((v) => !v);
  };

  const sendSticker = (content: string) => {
    hapticImpact();
    onSend(content, null);
  };

  const toggleAttach = () => {
    hapticTap();
    setEmojiOpen(false);
    setAttachOpen((v) => !v);
  };

  return (
    <View style={[{ backgroundColor: lite ? c.surface : c.glass, borderTopColor: c.glassBorder, borderTopWidth: StyleSheet.hairlineWidth }, lite ? null : ({ backdropFilter: "blur(22px) saturate(160%)", WebkitBackdropFilter: "blur(22px) saturate(160%)" } as object)]}>
      {/* Карточка ответа или редактирования */}
      <Animated.View
        style={{
          height: replyAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 56] }),
          opacity: replyAnim,
          overflow: "hidden",
        }}
      >
        {lastBar.current && (() => {
          const { m, name, edit } = lastBar.current;
          const media = (m.attachments || []).find((a) => a.type === "image" || a.type === "video" || a.type === "file");
          return (
            <View style={styles.replyBar}>
              <Ionicons name={edit ? "create-outline" : "arrow-undo"} size={20} color={c.accent} style={{ marginHorizontal: 12 }} />
              {!!media && (
                <View style={[styles.replyThumb, { backgroundColor: c.accentSoft }]}>
                  {media.type === "image" ? (
                    <Image source={{ uri: media.url }} style={styles.replyThumbImg} />
                  ) : (
                    <Ionicons name={media.type === "video" ? "videocam" : fileGlyph(media.name, media.mime)} size={18} color={c.accent} />
                  )}
                </View>
              )}
              <View style={[styles.replyContent, { borderLeftColor: c.accent }]}>
                <Text style={[styles.replyName, { color: c.accent }]} numberOfLines={1}>
                  {edit ? "Редактирование" : `Ответ ${name}`}
                </Text>
                <Text style={{ color: c.textSecondary, fontSize: 13.5 }} numberOfLines={1}>
                  {stickerPreview(m.content) || attachmentLabel(m.attachments)}
                </Text>
              </View>
              <IconButton name="close" size={20} onPress={edit ? onCancelEdit : onCancelReply} color={c.textSecondary} accessibilityLabel={edit ? "Отменить редактирование" : "Отменить ответ"} />
            </View>
          );
        })()}
      </Animated.View>

      {/* Меню вложений */}
      <Animated.View
        pointerEvents={attachOpen ? "auto" : "none"}
        style={{
          height: attachAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 96] }),
          opacity: attachAnim,
          overflow: "hidden",
        }}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachMenu} keyboardShouldPersistTaps="always">
          {[
            { icon: "image" as const, label: "Фото", color: "#3B82F6", fn: () => runPick(() => pickPhotos({ compress: false })) },
            { icon: "videocam" as const, label: "Видео", color: "#EC4899", fn: () => runPick(pickVideos) },
            { icon: "document" as const, label: "Файл", color: "#22C55E", fn: () => runPick(pickDocuments) },
            { icon: "camera" as const, label: "Камера", color: "#F59E0B", fn: openCamera },
            ...(videoNoteSupported() ? [{ icon: "radio-button-on" as const, label: "Кружок", color: "#F43F5E", fn: openNote }] : []),
            { icon: "images" as const, label: "Галерея", color: "#8B5CF6", fn: () => runPick(pickGallery) },
            {
              icon: "person" as const,
              label: "Контакт",
              color: "#06B6D4",
              fn: () => {
                hapticTap();
                setAttachOpen(false);
                setContactOpen(true);
              },
            },
            {
              icon: "location" as const,
              label: "Геопозиция",
              color: "#EF4444",
              fn: () => {
                hapticTap();
                setAttachOpen(false);
                setLocationOpen(true);
              },
            },
            ...(onStartGame
              ? [
                  {
                    icon: "game-controller" as const,
                    label: "Игра",
                    color: "#10B981",
                    fn: () => {
                      hapticTap();
                      setAttachOpen(false);
                      setGameOpen(true);
                    },
                  },
                ]
              : []),
          ].map((opt) => (
            <PressableScale key={opt.label} onPress={opt.fn} scaleTo={0.92} style={styles.attachOpt} accessibilityLabel={opt.label}>
              <View style={[styles.attachIcon, { backgroundColor: opt.color }]}>
                <Ionicons name={opt.icon} size={25} color="#fff" />
              </View>
              <Text style={[styles.attachLabel, { color: c.textSecondary }]}>{opt.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>
      </Animated.View>

      {recording && (
        <VoiceRecordBar
          bottomInset={bottomInset}
          onCancel={() => setRecording(false)}
          onDone={sendVoice}
          onError={(m) => onError?.(m)}
        />
      )}

      {!recording && (
      <View style={[styles.row, { paddingBottom: emojiOpen ? 8 : bottomInset + 8 }]}>
        <View style={[styles.field, { backgroundColor: c.surfaceAlt, borderColor: focused ? c.accent : c.glassBorder }, focused && ({ boxShadow: `0 0 0 4px ${c.accentSoft}` } as object)]}>
          <IconButton name={emojiOpen ? "keypad-outline" : "happy-outline"} size={23} onPress={toggleEmoji} color={c.textSecondary} box={38} accessibilityLabel={emojiOpen ? "Клавиатура" : "Эмодзи и стикеры"} />
          <TextInput
            ref={inputRef}
            style={[styles.input, { color: c.text, height: isWeb ? inputHeight : undefined }, isWeb && ({ outlineStyle: "none" } as object)]}
            value={text}
            onChangeText={(v) => {
              setText(v);
              const now = Date.now();
              if (v && now - lastTyping.current > 1800) {
                lastTyping.current = now;
                onTyping?.();
              }
            }}
            placeholder={editing ? "Изменить сообщение" : "Сообщение"}
            placeholderTextColor={c.textMuted}
            multiline
            maxLength={4000}
            onContentSizeChange={onContentSize}
            onKeyPress={onKeyPress}
            onFocus={() => {
              setEmojiOpen(false);
              setFocused(true);
            }}
            onBlur={() => setFocused(false)}
          />
          {!editing && (
            <IconButton
              name={attachOpen ? "close" : "attach"}
              size={24}
              onPress={toggleAttach}
              color={attachOpen ? c.accent : c.textSecondary}
              box={38}
              accessibilityLabel={attachOpen ? "Закрыть меню" : "Прикрепить файл"}
              style={attachOpen ? undefined : { transform: [{ rotate: "45deg" }] }}
            />
          )}
          {!canSend && !editing && <IconButton name="camera-outline" size={23} onPress={openCamera} color={c.textSecondary} box={38} accessibilityLabel="Камера" />}
        </View>

        <PressableScale
          onPress={send}
          scaleTo={0.86}
          style={[styles.sendWrap, editing && !canSend && { opacity: 0.55 }]}
          accessibilityLabel={editing ? (canSend ? "Сохранить изменения" : "Закрыть редактирование") : canSend ? "Отправить" : "Голосовое сообщение"}
          tooltip={editing ? (canSend ? "Сохранить изменения" : "Закрыть редактирование") : canSend ? "Отправить" : "Записать голосовое сообщение"}
        >
          <LinearGradient colors={c.outGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.send}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.center,
                {
                  opacity: morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                  transform: [
                    { scale: morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] }) },
                    { rotate: morph.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-90deg"] }) },
                  ],
                },
              ]}
            >
              <Ionicons name="mic" size={23} color="#fff" />
            </Animated.View>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.center,
                {
                  opacity: morph,
                  transform: [
                    { scale: morph.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                    { rotate: morph.interpolate({ inputRange: [0, 1], outputRange: ["90deg", "0deg"] }) },
                  ],
                },
              ]}
            >
              <Animated.View
                style={{
                  transform: [
                    { translateX: fire.interpolate({ inputRange: [0, 0.45, 0.46, 1], outputRange: [0, 34, -34, 0] }) },
                    { translateY: fire.interpolate({ inputRange: [0, 0.45, 0.46, 1], outputRange: [0, -34, 34, 0] }) },
                  ],
                }}
              >
                <Ionicons name={editing ? "checkmark" : "send"} size={editing ? 24 : 20} color="#fff" style={{ marginLeft: editing ? 0 : 3 }} />
              </Animated.View>
            </Animated.View>
          </LinearGradient>
        </PressableScale>
      </View>
      )}

      {/* Emoji panel */}
      <Animated.View
        style={{
          height: emojiAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 340 + bottomInset] }),
          overflow: "hidden",
          borderTopWidth: emojiOpen ? StyleSheet.hairlineWidth : 0,
          borderTopColor: c.border,
        }}
      >
        <EmojiPanel
          bottomInset={bottomInset}
          tier={tier}
          onEmoji={(e) => setText((t) => t + e)}
          onSticker={sendSticker}
          onLocked={(message) => showToast(message, "star")}
        />
      </Animated.View>

      <AttachPreviewSheet items={preview} initialCaption={text} onChange={setPreview} onAdd={addMore} onClose={closePreview} onSend={sendPreview} />
      <VideoNoteRecorder visible={noteOpen} onClose={() => setNoteOpen(false)} onDone={sendNote} onError={(m) => onError?.(m)} />
      <CameraSheet visible={cameraOpen} onClose={() => setCameraOpen(false)} onCapture={(items) => addPicked({ items, tooBig: [] })} onError={(m) => onError?.(m)} />
      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} onSend={sendLocation} />
      <ContactPickerSheet visible={contactOpen} onClose={() => setContactOpen(false)} onPick={sendContact} />
      <GamePickerSheet
        group={!!gameGroup}
        visible={gameOpen}
        onClose={() => setGameOpen(false)}
        onPick={(kind) => {
          setGameOpen(false);
          onStartGame?.(kind);
        }}
        onOpenStats={() => {
          setGameOpen(false);
          // окно рейтинга открываем после закрытия выбора игры: два окна подряд на одном экране мешают друг другу
          setTimeout(() => setStatsOpen(true), 260);
        }}
      />
      <GameStatsSheet
        visible={statsOpen}
        onClose={() => setStatsOpen(false)}
        onOpenGame={(m) => {
          setStatsOpen(false);
          // окно игры открываем после закрытия шторки: два окна подряд на одном экране мешают друг другу
          setTimeout(() => setMatchGame({ id: m.game_id, members: [{ ...(user as Profile), id: user?.id || "" }, { id: m.opponent.id, username: m.opponent.username || "", display_name: m.opponent.display_name, avatar_url: m.opponent.avatar_url }] }), 260);
        }}
      />
      <GameModal gameId={matchGame?.id || null} myId={user?.id} members={matchGame?.members || []} onClose={() => setMatchGame(null)} />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: 8, paddingTop: 8, gap: 8 },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    borderRadius: 24,
    borderWidth: 1,
    minHeight: 46,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    fontSize: 16,
    lineHeight: 21,
    maxHeight: 120,
    paddingTop: Platform.OS === "ios" ? 9 : 8,
    paddingBottom: Platform.OS === "ios" ? 9 : 8,
    paddingHorizontal: 4,
    textAlignVertical: "center",
  },
  sendWrap: { borderRadius: 23, boxShadow: "0 6px 20px rgba(124,92,255,0.55)" },
  send: { width: 46, height: 46, borderRadius: 23, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
  replyBar: { height: 56, flexDirection: "row", alignItems: "center", paddingRight: 4 },
  replyContent: { flex: 1, borderLeftWidth: 2.5, paddingLeft: 10 },
  replyThumb: { width: 38, height: 38, borderRadius: 8, marginRight: 10, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  replyThumbImg: { width: 38, height: 38 },
  replyName: { fontSize: 13.5, fontWeight: "700" },
  attachMenu: { flexDirection: "row", gap: 22, paddingHorizontal: 22, paddingTop: 14, alignItems: "flex-start" },
  attachOpt: { alignItems: "center", gap: 7, minWidth: 62 },
  attachIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 6px 16px rgba(0,0,0,0.25)",
  },
  attachLabel: { fontSize: 12.5, fontWeight: "500" },
  emojiGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", paddingHorizontal: 8, paddingTop: 8 },
  emojiBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  emoji: { fontSize: 28 },
});
