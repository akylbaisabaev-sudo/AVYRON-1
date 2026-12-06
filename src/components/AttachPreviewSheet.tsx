import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { PendingAttachment, MAX_ATTACHMENTS, prepareForSend, releasePending } from "../lib/pickFiles";
import { formatFileSize } from "../lib/format";
import { fileGlyph, fileTheme } from "./FileChip";
import { IconButton } from "./IconButton";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { VideoSurface } from "./VideoSurface";
import { hapticTap } from "../lib/haptics";

interface Props {
  /** null — окно закрыто */
  items: PendingAttachment[] | null;
  /** подпись, уже набранная в поле сообщения */
  initialCaption: string;
  onChange: (items: PendingAttachment[]) => void;
  /** выбрать ещё файлы */
  onAdd: () => void;
  onClose: () => void;
  onSend: (caption: string, items: PendingAttachment[]) => void;
}

const titleFor = (items: PendingAttachment[]): string => {
  const n = items.length;
  if (n === 1) return items[0].kind === "image" ? "Отправить фото" : items[0].kind === "video" ? "Отправить видео" : "Отправить файл";
  if (items.every((a) => a.kind === "image")) return `Отправить фото: ${n}`;
  if (items.every((a) => a.kind === "video")) return `Отправить видео: ${n}`;
  if (items.every((a) => a.kind === "file")) return `Отправить файлов: ${n}`;
  return `Отправить вложений: ${n}`;
};

/**
 * Окно предпросмотра перед отправкой: листать, удалять, менять порядок, добавлять ещё,
 * писать подпись и выбирать — сжать фото или отправить файлами в оригинале. Несколько фото уходят одним альбомом.
 */
export const AttachPreviewSheet: React.FC<Props> = ({ items, initialCaption, onChange, onAdd, onClose, onSend }) => {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const open = !!items && items.length > 0;
  const [sel, setSel] = useState(0);
  const [caption, setCaption] = useState("");
  const [compress, setCompress] = useState(true);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const captionRef = useRef<TextInput>(null);
  const live = useRef({ busy, onClose });
  live.current = { busy, onClose };

  useEffect(() => {
    if (!open) return;
    setSel(0);
    setCaption(initialCaption);
    setCompress(true);
    setBusy(false);
    setBroken({});
    const t = setTimeout(() => captionRef.current?.focus(), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // список изменился (добавили / убрали) — не выходим за границы
  useEffect(() => {
    if (items && sel > items.length - 1) setSel(Math.max(0, items.length - 1));
  }, [items, sel]);

  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    const doc: any = (globalThis as any).document;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !live.current.busy) {
        e.preventDefault();
        live.current.onClose();
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !items) return null;
  const cur = items[Math.min(sel, items.length - 1)];
  const hasMedia = items.some((a) => a.kind === "image" || a.kind === "video");
  const mediaCount = items.filter((a) => a.kind === "image" || a.kind === "video").length;
  const total = items.reduce((s, a) => s + (a.size || 0), 0);
  const wide = width >= 700;
  const cardW = Math.min(560, width - (wide ? 48 : 0));
  const stageH = Math.max(180, Math.min(wide ? 340 : height * 0.36, height * 0.42));

  const remove = (id: string) => {
    hapticTap();
    const gone = items.find((a) => a.localId === id);
    if (gone) releasePending(gone);
    const next = items.filter((a) => a.localId !== id);
    if (!next.length) onClose();
    else onChange(next);
  };
  const move = (dir: -1 | 1) => {
    const i = items.findIndex((a) => a.localId === cur.localId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= items.length) return;
    hapticTap();
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    setSel(j);
  };

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ready = await prepareForSend(items, compress);
      onSend(caption.trim(), ready);
    } finally {
      setBusy(false);
    }
  };

  const thumb = (a: PendingAttachment, size: number) => {
    const src = a.kind === "image" ? a.uri : a.poster;
    if (src && !broken[a.localId]) {
      return <Image source={{ uri: src }} style={{ width: size, height: size }} resizeMode="cover" onError={() => setBroken((b) => ({ ...b, [a.localId]: true }))} />;
    }
    const th = fileTheme(a.name, a.mime);
    return (
      <View style={{ width: size, height: size, backgroundColor: a.kind === "file" ? th.color : "#1B1B2B", alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={a.kind === "video" ? "videocam" : fileGlyph(a.name, a.mime)} size={size * 0.42} color="#fff" />
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => !busy && onClose()} statusBarTranslucent>
      <View style={[styles.root, { backgroundColor: c.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill as any} onPress={() => !busy && onClose()} accessibilityLabel="Закрыть" />
        <View style={[styles.card, { width: cardW, maxHeight: height - (wide ? 48 : 0), backgroundColor: c.surface, borderRadius: wide ? 22 : 0 }, !wide && { height }]}>
          {/* шапка */}
          <View style={styles.head}>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
              {titleFor(items)}
            </Text>
            <IconButton name="close" size={22} onPress={() => !busy && onClose()} color={c.textSecondary} accessibilityLabel="Отмена" />
          </View>

          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 4 }} keyboardShouldPersistTaps="handled">
            {/* большой предпросмотр */}
            <View style={[styles.stage, { height: stageH, backgroundColor: c.isDark ? "#0B0B14" : "#EEF0F6" }]}>
              {cur.kind === "image" && !broken[cur.localId] ? (
                <Image source={{ uri: cur.uri }} style={StyleSheet.absoluteFill as any} resizeMode="contain" onError={() => setBroken((b) => ({ ...b, [cur.localId]: true }))} />
              ) : cur.kind === "video" ? (
                <VideoSurface key={cur.localId} uri={cur.uri} poster={cur.poster} fit="contain" controls style={{ backgroundColor: "#000" }} />
              ) : (
                <View style={styles.fileBig}>
                  <View style={[styles.fileTile, { backgroundColor: fileTheme(cur.name, cur.mime).color }]}>
                    <Ionicons name={fileGlyph(cur.name, cur.mime)} size={38} color="#fff" />
                    <Text style={styles.fileExt}>{fileTheme(cur.name, cur.mime).label}</Text>
                  </View>
                  <Text style={[styles.fileName, { color: c.text }]} numberOfLines={2}>
                    {cur.name}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>
                    {formatFileSize(cur.size)}
                  </Text>
                </View>
              )}
              {/* порядок и удаление выбранного */}
              <View style={styles.tools}>
                {items.length > 1 && (
                  <>
                    <ToolBtn icon="arrow-back" label="Сдвинуть влево" disabled={sel === 0} onPress={() => move(-1)} />
                    <ToolBtn icon="arrow-forward" label="Сдвинуть вправо" disabled={sel >= items.length - 1} onPress={() => move(1)} />
                  </>
                )}
                <ToolBtn icon="trash-outline" label="Убрать из отправки" onPress={() => remove(cur.localId)} />
              </View>
            </View>

            {/* ленту миниатюр показываем всегда: через неё добавляют ещё файлы */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} keyboardShouldPersistTaps="handled">
              {items.map((a, i) => (
                <Pressable
                  key={a.localId}
                  onPress={() => setSel(i)}
                  accessibilityLabel={`Вложение ${i + 1}: ${a.name}`}
                  style={[styles.thumb, { borderColor: i === sel ? c.accent : "transparent" }]}
                >
                  {thumb(a, 54)}
                  {a.kind === "video" && (
                    <View style={styles.thumbPlay}>
                      <Ionicons name="play" size={11} color="#fff" />
                    </View>
                  )}
                </Pressable>
              ))}
              {items.length < MAX_ATTACHMENTS && (
                <PressableScale onPress={onAdd} scaleTo={0.92} accessibilityLabel="Добавить ещё" style={[styles.thumb, styles.addThumb, { borderColor: c.border, backgroundColor: c.surfaceAlt }]}>
                  <Ionicons name="add" size={24} color={c.accent} />
                </PressableScale>
              )}
            </ScrollView>

            {hasMedia && (
              <View style={[styles.opt, { borderColor: c.border }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>Сжать для быстрой отправки</Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    {compress
                      ? mediaCount > 1
                        ? "Фото и видео уйдут одним альбомом"
                        : "Фото уменьшится, видео не меняется"
                      : "Уйдёт файлами в оригинальном качестве"}
                  </Text>
                </View>
                <Switch value={compress} onValueChange={setCompress} trackColor={{ true: c.accent, false: c.badgeMuted }} thumbColor="#fff" />
              </View>
            )}

            <View style={[styles.captionBox, { backgroundColor: c.surfaceAlt, borderColor: c.glassBorder }]}>
              <TextInput
                ref={captionRef}
                value={caption}
                onChangeText={setCaption}
                placeholder="Добавить подпись…"
                placeholderTextColor={c.textMuted}
                multiline
                maxLength={1024}
                style={[styles.caption, { color: c.text }, Platform.OS === "web" && ({ outlineStyle: "none" } as object)]}
                onKeyPress={(e: any) => {
                  // Enter — отправить, Shift+Enter — новая строка
                  if (Platform.OS === "web" && e.nativeEvent?.key === "Enter" && !e.nativeEvent?.shiftKey) {
                    e.preventDefault?.();
                    send();
                  }
                }}
              />
            </View>
          </ScrollView>

          <View style={styles.foot}>
            <Text style={{ color: c.textSecondary, fontSize: 12.5, flex: 1 }} numberOfLines={1}>
              {[items.length > 1 ? `${items.length} шт.` : "", formatFileSize(total)].filter(Boolean).join(" · ")}
            </Text>
            <PressableScale onPress={() => !busy && onClose()} scaleTo={0.96} style={styles.cancel} accessibilityLabel="Отмена">
              <Text style={{ color: c.textSecondary, fontSize: 15, fontWeight: "600" }}>Отмена</Text>
            </PressableScale>
            <GradientButton title={busy ? "Подготовка…" : "Отправить"} icon={busy ? undefined : "send"} loading={busy} onPress={send} style={{ minWidth: 150 }} />
          </View>
          {busy && <ActivityIndicator style={{ position: "absolute", right: 16, top: 16 }} color={c.accent} />}
        </View>
      </View>
    </Modal>
  );
};

const ToolBtn: React.FC<{ icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; disabled?: boolean }> = ({ icon, label, onPress, disabled }) => (
  <Pressable
    onPress={disabled ? undefined : onPress}
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled }}
    style={({ hovered }: any) => [styles.tool, { opacity: disabled ? 0.35 : hovered ? 1 : 0.9 }]}
  >
    <Ionicons name={icon} size={18} color="#fff" />
  </Pressable>
);

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: { overflow: "hidden", boxShadow: "0 24px 70px rgba(0,0,0,0.5)" },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8, height: 56 },
  title: { flex: 1, fontSize: 18, fontWeight: "700" },
  stage: { marginHorizontal: 14, borderRadius: 16, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  tools: { position: "absolute", top: 8, right: 8, flexDirection: "row", gap: 6 },
  tool: { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(10,10,18,0.62)", alignItems: "center", justifyContent: "center" },
  fileBig: { alignItems: "center", paddingHorizontal: 24 },
  fileTile: { width: 84, height: 84, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  fileExt: { color: "rgba(255,255,255,0.92)", fontSize: 11, fontWeight: "800", marginTop: 2 },
  fileName: { fontSize: 16, fontWeight: "700", marginTop: 12, textAlign: "center" },
  strip: { paddingHorizontal: 14, paddingVertical: 12, gap: 8, alignItems: "center" },
  thumb: { width: 60, height: 60, borderRadius: 12, borderWidth: 2, padding: 2, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  addThumb: { borderStyle: "dashed" },
  thumbPlay: { position: "absolute", right: 5, bottom: 5, width: 18, height: 18, borderRadius: 9, backgroundColor: "rgba(10,10,18,0.62)", alignItems: "center", justifyContent: "center" },
  opt: { flexDirection: "row", alignItems: "center", marginHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  captionBox: { marginHorizontal: 14, marginTop: 12, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, minHeight: 46, justifyContent: "center" },
  caption: { fontSize: 16, lineHeight: 21, maxHeight: 110, paddingVertical: 10 },
  foot: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  cancel: { paddingHorizontal: 14, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
});
