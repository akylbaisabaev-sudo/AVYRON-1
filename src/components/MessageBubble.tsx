import React, { memo, useEffect, useRef } from "react";
import { Animated, Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Attachment, hasPremium, Message } from "../types";
import { useAuth } from "../context/AuthContext";
import { looksRich } from "../lib/richText";
import { RichText } from "./RichText";
import { useTheme } from "../theme/ThemeContext";
import { useSettings, useWallpaper } from "../context/SettingsContext";
import { formatClock } from "../lib/format";
import { splitLinks } from "../lib/linkify";
import { parseSticker, stickerPreview } from "../lib/stickers";
import { parseEffect, playEffect } from "../lib/emojiEffects";
import { EffectArt } from "./EffectArt";
import { StickerView } from "./StickerView";
import { easeOut, ND, SPRING, WIDE_BREAKPOINT } from "../lib/anim";
import { bubble as bub, motion, radius as rd, type as ty } from "../theme/tokens";
import { DEFAULT_WALLPAPER, withAlpha } from "../lib/wallpapers";
import { Ticks } from "./ChatListItem";
import { Avatar } from "./Avatar";
import { ProfileBadges } from "./Badges";
import { useOutGradient } from "../lib/bubbleColors";
import { FileChip } from "./FileChip";
import { VoiceBubble } from "./VoiceBubble";
import { VideoNoteBubble } from "./VideoNoteBubble";
import { AlbumGrid } from "./AlbumGrid";
import { LocationCard } from "./LocationCard";
import { ContactCard } from "./ContactCard";
import { GameCard } from "./GameCard";
import { WatchCard } from "./WatchCard";
import { attachmentLabel } from "../context/ChatContext";
import { langName, useTranslation } from "../lib/translate";

interface Props {
  message: Message;
  isMine: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  showSenderName?: boolean;
  senderColor?: string;
  showAvatarSlot?: boolean;
  replyTo?: Message;
  replyToName?: string;
  myUserId?: string;
  animateIn?: boolean;
  highlighted?: boolean;
  /** режим выбора нескольких сообщений */
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (m: Message) => void;
  /** сообщение сейчас редактируется */
  editing?: boolean;
  pinned?: boolean;
  /** текст из поиска по чату — подсвечиваем совпадения */
  searchQuery?: string;
  /** нет сети: неотправленное сообщение уйдёт само */
  offline?: boolean;
  onContextMenu?: (m: Message, at: { x: number; y: number }) => void;
  /** открыть фото или видео в полноэкранном просмотрщике */
  onOpenMedia?: (m: Message, att: Attachment) => void;
  /** отменить отправку (файлы ещё грузятся) */
  onCancelSend?: (m: Message) => void;
  /** «Написать» в карточке контакта */
  onOpenContact?: (att: Attachment) => void;
  /** открыть игру из карточки в чате */
  onOpenGame?: (gameId: string) => void;
  /** «Смотреть вместе»: открыть комнату просмотра */
  onOpenWatch?: (att: Attachment) => void;
  onLongPress?: (m: Message) => void;
  onDoublePress?: (m: Message) => void;
  onReactionPress?: (m: Message, emoji: string) => void;
  onReplyPress?: (id: string) => void;
  onRetry?: (m: Message) => void;
}

const R = rd.bubble;
const TAIL = rd.join;

/** Подсветка совпадений поиска внутри текста. */
const renderMatches = (text: string, q: string | undefined, bg: string): React.ReactNode => {
  const needle = (q || "").trim().toLowerCase();
  if (!needle) return text;
  const lower = text.toLowerCase();
  const out: React.ReactNode[] = [];
  let i = 0;
  for (;;) {
    const j = lower.indexOf(needle, i);
    if (j < 0) break;
    if (j > i) out.push(text.slice(i, j));
    out.push(
      <Text key={j} style={{ backgroundColor: bg, borderRadius: 3 }}>
        {text.slice(j, j + needle.length)}
      </Text>
    );
    i = j + needle.length;
  }
  if (!out.length) return text;
  if (i < text.length) out.push(text.slice(i));
  return out;
};

/** Реакция под сообщением: «выпрыгивает» при появлении и вздрагивает, когда меняется счёт. */
const ReactionChip: React.FC<{ emoji: string; count: number; bg: string; color: string; onPress: () => void }> = ({ emoji, count, bg, color, onPress }) => {
  const a = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      Animated.spring(a, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start();
      return;
    }
    a.setValue(0.72);
    Animated.spring(a, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start();
  }, [count, a]);
  return (
    <Animated.View style={{ transform: [{ scale: a }], opacity: a.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }) }}>
      <Pressable onPress={onPress} style={[styles.reactionChip, { backgroundColor: bg }]}>
        <Text style={styles.reactionEmoji}>{emoji}</Text>
        <Text style={[styles.reactionCount, { color }]}>{count}</Text>
      </Pressable>
    </Animated.View>
  );
};

export const MessageBubble: React.FC<Props> = memo(
  ({
    message,
    isMine,
    isFirstInGroup,
    isLastInGroup,
    showSenderName,
    senderColor,
    showAvatarSlot,
    replyTo,
    replyToName,
    myUserId,
    animateIn,
    highlighted,
    selectMode,
    selected,
    onToggleSelect,
    editing,
    pinned,
    searchQuery,
    offline,
    onContextMenu,
    onOpenMedia,
    onCancelSend,
    onOpenContact,
    onOpenGame,
    onOpenWatch,
    onLongPress,
    onDoublePress,
    onReactionPress,
    onReplyPress,
    onRetry,
  }) => {
    const { c } = useTheme();
    const { user: me } = useAuth();
    const outGradient = useOutGradient();
    const { fontScale, settings, lite } = useSettings();
    const wp = useWallpaper(message.chat_id);
    const { width } = useWindowDimensions();
    const tr = useTranslation(message.id);
    const paneWidth = width >= WIDE_BREAKPOINT ? width - 400 : width;
    const maxW = Math.min(paneWidth * (width >= WIDE_BREAKPOINT ? bub.maxShareWide : bub.maxShare), bub.maxPx);
    // прозрачность пузырьков и сила свечения берутся из настроек фона этого чата
    const bubbleAlpha = wp.bubbleOpacity;
    const glowK = Math.min(1, wp.glow / DEFAULT_WALLPAPER.glow);
    const failedNow = message.status === "failed";
    const outColors = failedNow
      ? (["#B83A57", "#E5484D"] as unknown as typeof outGradient)
      : bubbleAlpha < 1
        ? (outGradient.map((col) => withAlpha(col, bubbleAlpha)) as unknown as typeof outGradient)
        : outGradient;

    const a = useRef(new Animated.Value(animateIn ? 0 : 1)).current;
    const flash = useRef(new Animated.Value(0)).current;
    const lastTap = useRef(0);
    /** большое сердце, вылетающее из сообщения по двойному нажатию */
    const burst = useRef(new Animated.Value(0)).current;
    const press = useRef(new Animated.Value(1)).current;

    useEffect(() => {
      if (animateIn) Animated.timing(a, { toValue: 1, duration: motion.message, easing: easeOut, useNativeDriver: ND }).start();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      if (!highlighted) return;
      flash.setValue(1);
      Animated.timing(flash, { toValue: 0, duration: 1400, useNativeDriver: false }).start();
    }, [highlighted, flash]);

    const textColor = isMine ? c.bubbleOutText : c.bubbleInText;
    const linkColor = isMine ? "#BFE0FF" : c.accent;
    const metaColor = isMine ? c.bubbleOutMeta : c.bubbleInMeta;
    const allAtts = message.attachments || [];
    // видео-кружки играют круглыми прямо в ленте, поэтому отдельно от обычных фото и видео
    const noteAtts = allAtts.filter((a) => a.type === "video" && a.round);
    const mediaAtts = allAtts.filter((a) => (a.type === "image" || a.type === "video") && !a.round);
    const fileAtts = allAtts.filter((a) => a.type === "file");
    const voiceAtts = allAtts.filter((a) => a.type === "voice");
    const cardAtts = allAtts.filter((a) => a.type === "contact" || a.type === "location" || a.type === "game" || a.type === "watch");
    const stk = parseSticker(message.content);
    const fx = parseEffect(message.content);
    // эффект эмодзи в ленте выглядит как стикер: крупный эмодзи без пузыря
    const stickerOnly = (!!stk || !!fx) && allAtts.length === 0;
    const hasText = !!message.content && !stickerOnly;
    // форматирование (заголовки, цитаты, таблицы…) — функция Premium: рисуем, если автор сообщения с подпиской
    const rich = hasText && looksRich(message.content) && hasPremium(isMine ? me : message.sender);
    // «безрамочный» вид — только когда это чистое медиа без текста и без файлов
    const imageOnly = mediaAtts.length > 0 && fileAtts.length === 0 && cardAtts.length === 0 && voiceAtts.length === 0 && !hasText;
    // одинокий кружок, как стикер и одинокое фото, рисуется без пузыря
    const noteOnly = noteAtts.length > 0 && mediaAtts.length === 0 && fileAtts.length === 0 && cardAtts.length === 0 && voiceAtts.length === 0 && !hasText;
    const noteSize = Math.min(240, maxW);
    const bare = imageOnly || stickerOnly || noteOnly;
    const replyMine = isMine && !stickerOnly;
    const reactions = Object.entries(message.reactions || {}).filter(([, u]) => u.length);

    const radius = {
      borderTopLeftRadius: !isMine && !isFirstInGroup ? TAIL : R,
      borderBottomLeftRadius: !isMine ? TAIL : R,
      borderTopRightRadius: isMine && !isFirstInGroup ? TAIL : R,
      borderBottomRightRadius: isMine ? TAIL : R,
    };

    const handlePress = () => {
      if (selectMode) {
        onToggleSelect?.(message);
        return;
      }
      if (fx) playEffect(fx.id);
      const now = Date.now();
      if (now - lastTap.current < 280) {
        onDoublePress?.(message);
        lastTap.current = 0;
        burst.setValue(0);
        Animated.timing(burst, { toValue: 1, duration: 850, useNativeDriver: ND }).start();
      } else lastTap.current = now;
    };

    const failed = message.status === "failed";
    const meta = (
      <View style={[styles.meta, bare && styles.metaOnImage, noteOnly && { right: Math.round(noteSize * 0.26), bottom: Math.round(noteSize * 0.09) }]}>
        {pinned && <Ionicons name="pin" size={11} color={bare ? "#fff" : metaColor} style={{ marginRight: 3 }} />}
        {!!message.edited_at && (
          <Text maxFontSizeMultiplier={bare ? 1 : 1.2} style={[styles.time, { color: bare ? "#fff" : metaColor, marginRight: 4 }]}>
            изменено
          </Text>
        )}
        <Text maxFontSizeMultiplier={bare ? 1 : 1.2} style={[styles.time, { color: bare ? "#fff" : metaColor }]}>
          {formatClock(message.created_at)}
        </Text>
        {isMine && !failed && (
          <View style={{ marginLeft: 3 }}>
            <Ticks status={message.status || (message.is_read ? "read" : "delivered")} color={bare ? "#fff" : metaColor} readColor={bare ? "#A5F3FC" : c.bubbleOutRead} size={15} />
          </View>
        )}
        {isMine && failed && (
          <Ionicons name="alert-circle" size={15} color="#fff" style={{ marginLeft: 3 }} />
        )}
      </View>
    );

    const inner = (
      <>
        {showSenderName && !isMine && isFirstInGroup && message.sender && (
          <View style={styles.senderRow}>
            <Text style={[styles.sender, { color: senderColor || c.accent }]} numberOfLines={1}>
              {message.sender.display_name}
            </Text>
            <ProfileBadges profile={message.sender} size={13} animated={false} />
          </View>
        )}

        {!!message.forwarded_from && (
          <View style={styles.fwd}>
            <Ionicons name="arrow-redo" size={12} color={isMine ? "rgba(255,255,255,0.85)" : senderColor || c.accent} />
            <Text style={{ color: isMine ? "rgba(255,255,255,0.85)" : senderColor || c.accent, fontSize: 12.5, marginLeft: 5, flexShrink: 1 }} numberOfLines={1}>
              Переслано от <Text style={{ fontWeight: "700" }}>{message.forwarded_from.name}</Text>
            </Text>
          </View>
        )}

        {replyTo && (
          <Pressable onPress={() => onReplyPress?.(replyTo.id)} style={[styles.reply, { backgroundColor: replyMine ? "rgba(255,255,255,0.16)" : c.accentSoft, borderLeftColor: replyMine ? "#fff" : senderColor || c.accent }]}>
            <Text style={[styles.replyName, { color: replyMine ? "#fff" : senderColor || c.accent }]} numberOfLines={1}>
              {replyToName}
            </Text>
            <Text style={[styles.replyText, { color: replyMine ? "rgba(255,255,255,0.85)" : c.textSecondary }]} numberOfLines={1}>
              {stickerPreview(replyTo.content) || attachmentLabel(replyTo.attachments)}
            </Text>
          </Pressable>
        )}

        {noteAtts.map((att) => (
          <View key={att.id} style={{ marginBottom: noteOnly ? 0 : 6 }}>
            <VideoNoteBubble
              att={att}
              size={noteSize}
              messageId={message.id}
              failed={failed}
              selectMode={selectMode}
              onSelect={() => onToggleSelect?.(message)}
              onCancel={() => onCancelSend?.(message)}
              onRetry={() => onRetry?.(message)}
            />
          </View>
        ))}

        {mediaAtts.length > 0 && (
          <AlbumGrid
            items={mediaAtts}
            width={maxW - (imageOnly ? 0 : 8)}
            radius={imageOnly ? radius : { borderRadius: 14 }}
            messageId={message.id}
            failed={failed}
            onOpen={(att) => onOpenMedia?.(message, att)}
            onCancel={() => onCancelSend?.(message)}
            onRetry={() => onRetry?.(message)}
          />
        )}

        {voiceAtts.map((att) => (
          <View key={att.id} style={{ paddingBottom: hasText ? 4 : 12 }}>
            <VoiceBubble att={att} isMine={isMine} messageId={message.id} />
          </View>
        ))}
        {fileAtts.length > 0 && (
          <View style={{ gap: 6, marginBottom: hasText ? 6 : 2, marginTop: 2 }}>
            {fileAtts.map((att) => (
              <FileChip key={att.id} att={att} isMine={isMine} messageId={message.id} failed={failed} onCancel={() => onCancelSend?.(message)} onRetry={() => onRetry?.(message)} />
            ))}
          </View>
        )}

        {cardAtts.length > 0 && (
          <View style={{ gap: 6, marginBottom: hasText ? 6 : 2, marginTop: 2 }}>
            {cardAtts.map((att) =>
              att.type === "location" ? (
                <LocationCard key={att.id} att={att} isMine={isMine} />
              ) : att.type === "game" ? (
                <GameCard key={att.id} att={att} isMine={isMine} myId={myUserId} onOpen={onOpenGame} />
              ) : att.type === "watch" ? (
                <WatchCard key={att.id} att={att} isMine={isMine} onOpen={onOpenWatch} />
              ) : (
                <ContactCard key={att.id} att={att} isMine={isMine} myId={myUserId} onWrite={onOpenContact} />
              )
            )}
          </View>
        )}

        {/* только вложения без текста: время и галочки — под ними */}
        {!hasText && !bare && !stickerOnly && (fileAtts.length > 0 || cardAtts.length > 0) && <View style={{ height: 15 }} />}
        {!hasText && !bare && !stickerOnly && (voiceAtts.length > 0 || fileAtts.length > 0 || cardAtts.length > 0) && meta}

        {stickerOnly && stk && (
          <View style={{ padding: 2 }}>
            <StickerView pack={stk.pack} glyph={stk.glyph} index={stk.index} size={Math.min(140, maxW - 8)} animated />
          </View>
        )}

        {stickerOnly && fx && (
          <View accessibilityLabel={`Эффект ${fx.emoji}. Нажмите, чтобы повторить`} style={{ padding: 2, alignItems: "center" }}>
            <EffectArt fx={fx} size={Math.min(112, maxW - 8)} />
          </View>
        )}

        {hasText && (
          <View style={[styles.textWrap, rich && { paddingBottom: 18 }]}>
            {rich ? (
              <RichText
                text={message.content}
                color={textColor}
                linkColor={linkColor}
                lineColor={isMine ? "rgba(255,255,255,0.55)" : c.accent}
                tint={isMine ? "rgba(255,255,255,0.16)" : c.accentSoft}
                fontSize={ty.message * fontScale}
                lineHeight={ty.messageLine * fontScale}
                maxWidth={maxW - 30}
              />
            ) : (
            <Text style={[styles.text, { color: textColor, fontSize: ty.message * fontScale, lineHeight: ty.messageLine * fontScale }]}>
              {splitLinks(message.content || "").map((seg, i) =>
                seg.url ? (
                  <Text
                    key={i}
                    accessibilityRole="link"
                    onPress={() => {
                      Linking.openURL(seg.url!).catch(() => {});
                    }}
                    style={[{ color: linkColor, textDecorationLine: "underline" }, { cursor: "pointer" } as object]}
                  >
                    {seg.text}
                  </Text>
                ) : (
                  <Text key={i}>{renderMatches(seg.text, searchQuery, c.isDark ? "rgba(250,204,21,0.45)" : "rgba(250,204,21,0.6)")}</Text>
                )
              )}
              {/* invisible spacer so the time never overlaps the last line (Telegram trick) */}
              {!tr && <Text style={styles.spacer}>{(isMine ? "         " : "      ") + (message.edited_at ? "            " : "") + (pinned ? "  " : "")}</Text>}
            </Text>
            )}
            {!!tr && (
              <View style={[styles.translation, { borderTopColor: isMine ? "rgba(255,255,255,0.38)" : c.border }]}>
                <Text maxFontSizeMultiplier={1.2} style={{ color: isMine ? "rgba(255,255,255,0.85)" : c.accent, fontSize: 11.5, fontWeight: "700", marginBottom: 2 }}>
                  Перевод · {langName(tr.lang)}
                </Text>
                <Text style={[styles.text, { color: textColor, fontSize: ty.message * fontScale, lineHeight: ty.messageLine * fontScale, fontStyle: tr.status === "done" && tr.same ? "italic" : "normal", opacity: tr.status === "loading" ? 0.7 : 1 }]}>
                  {tr.status === "loading" ? "Перевожу…" : tr.same ? "Сообщение уже на этом языке" : tr.text}
                  <Text style={styles.spacer}>{(isMine ? "         " : "      ") + (message.edited_at ? "            " : "") + (pinned ? "  " : "")}</Text>
                </Text>
              </View>
            )}
            {meta}
          </View>
        )}

        {!!message.tags?.length && (
          <View style={styles.tags}>
            {message.tags.map((t) => (
              <Text key={t} style={[styles.tag, { color: isMine ? "#E4DEFF" : c.accent }]}>
                #{t}
              </Text>
            ))}
          </View>
        )}

        {reactions.length > 0 && (
          <View style={styles.reactions}>
            {reactions.map(([emoji, users]) => {
              const mine = !!myUserId && users.includes(myUserId);
              return (
                <ReactionChip
                  key={emoji}
                  emoji={emoji}
                  count={users.length}
                  onPress={() => onReactionPress?.(message, emoji)}
                  bg={isMine ? (mine ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.2)") : mine ? c.accent : c.accentSoft}
                  color={isMine ? (mine ? "#6246EA" : "#fff") : mine ? "#fff" : c.accent}
                />
              );
            })}
          </View>
        )}

        {bare && meta}

        {failed && (
          <Pressable onPress={() => onRetry?.(message)} style={styles.retryRow} hitSlop={6}>
            <Ionicons name={offline ? "cloud-offline-outline" : "refresh"} size={13} color={isMine ? "#FFE0E4" : c.danger} />
            <Text style={[styles.retryText, { color: isMine ? "#FFE0E4" : c.danger }]}>
              {offline ? "Ожидает сети · отправится само" : "Не отправлено · Повторить"}
            </Text>
          </Pressable>
        )}
      </>
    );

    const bubbleStyle = [
      styles.bubble,
      radius,
      { maxWidth: maxW },
      bare ? styles.imageBubble : null,
      !isMine && { backgroundColor: withAlpha(c.bubbleIn, bubbleAlpha), borderWidth: c.isDark ? 1 : 0, borderColor: c.glassBorder },
      {
        boxShadow: isMine && !bare
          ? `0 8px 22px -10px ${withAlpha(c.glow, glowK)}`
          : c.isDark ? "0 2px 8px rgba(0,0,0,0.35)" : "0 1px 3px rgba(30,20,80,0.10)",
      },
      (stickerOnly || noteOnly) && { backgroundColor: "transparent", borderWidth: 0, boxShadow: "none" },
      editing && ({ boxShadow: `0 0 0 2px ${c.accent}` } as object),
    ];

    return (
      <Animated.View
        style={[
          styles.row,
          { justifyContent: isMine ? "flex-end" : "flex-start", marginTop: isFirstInGroup ? bub.gapBetweenGroups : bub.gapInGroup },
          {
            backgroundColor: flash.interpolate({ inputRange: [0, 1], outputRange: ["rgba(124,92,255,0)", "rgba(124,92,255,0.22)"] }),
          },
          selected && { backgroundColor: c.accentSoft },
        ]}
      >
        {selectMode && (
          <View style={styles.checkSlot}>
            <View style={[styles.check, { borderColor: selected ? c.accent : c.textMuted, backgroundColor: selected ? c.accent : "transparent" }]}>
              {selected && <Ionicons name="checkmark" size={14} color="#fff" />}
            </View>
          </View>
        )}
        {showAvatarSlot && !isMine && (
          <View style={styles.avatarSlot}>
            {isLastInGroup && message.sender && <Avatar url={message.sender.avatar_url} name={message.sender.display_name} size={32} />}
          </View>
        )}
        <Animated.View
          style={{
            opacity: a,
            transform: [
              { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
              { scale: Animated.multiply(a.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }), press) },
            ],
          }}
        >
          <Pressable
            onLongPress={() => (selectMode ? onToggleSelect?.(message) : onLongPress?.(message))}
            onPress={handlePress}
            accessibilityLabel={selectMode ? (selected ? "Снять выбор" : "Выбрать сообщение") : undefined}
            {...(Platform.OS === "web"
              ? ({
                  onContextMenu: (e: any) => {
                    if (selectMode) return;
                    e.preventDefault?.();
                    onContextMenu?.(message, { x: e.clientX ?? 0, y: e.clientY ?? 0 });
                  },
                } as any)
              : null)}
            delayLongPress={320}
            style={({ hovered }: any) => (hovered && !lite && !bare ? ({ filter: "brightness(1.07)", transition: "filter 120ms ease-out" } as object) : ({ transition: "filter 120ms ease-out" } as object))}
            onPressIn={() => Animated.spring(press, { toValue: 0.965, useNativeDriver: ND, ...SPRING.snappy }).start()}
            onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: ND, ...SPRING.bouncy }).start()}
          >
            {isMine && !bare ? (
              <LinearGradient colors={outColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={bubbleStyle}>
                {inner}
              </LinearGradient>
            ) : (
              <View style={[bubbleStyle, isMine && bare && { backgroundColor: "transparent" }]}>{inner}</View>
            )}
            <Animated.Text
              pointerEvents="none"
              style={[
                styles.burst,
                {
                  opacity: burst.interpolate({ inputRange: [0, 0.12, 0.7, 1], outputRange: [0, 1, 1, 0] }),
                  transform: [
                    { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [8, -46] }) },
                    { scale: burst.interpolate({ inputRange: [0, 0.22, 0.4, 1], outputRange: [0.2, 1.5, 1.15, 1.35] }) },
                    { rotate: burst.interpolate({ inputRange: [0, 0.3, 1], outputRange: ["-18deg", "8deg", "-4deg"] }) },
                  ],
                },
              ]}
            >
              ❤️
            </Animated.Text>
          </Pressable>
        </Animated.View>
      </Animated.View>
    );
  }
);

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingHorizontal: 10, alignItems: "flex-end" },
  avatarSlot: { width: 38, alignItems: "flex-start" },
  bubble: { paddingHorizontal: bub.padding, paddingVertical: bub.padding, overflow: "hidden" },
  imageBubble: { padding: 0 },
  fwd: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 4, paddingBottom: 1 },
  checkSlot: { width: 34, alignItems: "center", justifyContent: "center", alignSelf: "center" },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  senderRow: { flexDirection: "row", alignItems: "center", paddingRight: 8 },
  sender: { fontSize: ty.name, fontWeight: "700", paddingHorizontal: 8, paddingTop: 3, flexShrink: 1 },
  reply: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginHorizontal: 4, marginTop: 4, marginBottom: 2 },
  replyName: { fontSize: 13, fontWeight: "700" },
  replyText: { fontSize: 13.5, marginTop: 1 },
  image: { resizeMode: "cover", marginBottom: 2 },
  textWrap: { paddingHorizontal: 8, paddingTop: 3, paddingBottom: 4 },
  text: { fontSize: ty.message, lineHeight: ty.messageLine },
  spacer: { fontSize: 13, color: "transparent" },
  meta: { position: "absolute", right: 8, bottom: 4, flexDirection: "row", alignItems: "center" },
  metaOnImage: { right: 8, bottom: 8, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.45)" },
  time: { fontSize: ty.time },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 8, paddingBottom: 4 },
  tag: { fontSize: 13.5, fontWeight: "700" },
  translation: { marginTop: 6, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 5, paddingHorizontal: 6, paddingBottom: 6, paddingTop: 2 },
  reactionChip: { flexDirection: "row", alignItems: "center", borderRadius: 14, paddingHorizontal: 9, height: 28 },
  burst: { position: "absolute", left: 0, right: 0, top: "50%", marginTop: -24, fontSize: 40, textAlign: "center" },
  retryRow: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingTop: 3, paddingBottom: 1, alignSelf: "flex-end" },
  retryText: { fontSize: 12, fontWeight: "600" },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { fontSize: 13, fontWeight: "700", marginLeft: 4 },
});
