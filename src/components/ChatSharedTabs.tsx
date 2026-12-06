import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, LayoutChangeEvent, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { useToast } from "../context/ToastContext";
import { Attachment, Chat } from "../types";
import * as api from "../lib/api";
import { splitLinks } from "../lib/linkify";
import { isDocAtt, isImageAtt, isVideoAtt } from "../lib/attachKinds";
import { formatDayLabel, formatFileSize } from "../lib/format";
import { downloadAttachment, openInBrowser, viewableInBrowser } from "../lib/download";
import { hapticTap } from "../lib/haptics";
import { PressableScale } from "./PressableScale";
import { MediaTile } from "./MediaTile";
import { MediaViewer, ViewerItem } from "./MediaViewer";
import { fileTheme } from "./FileChip";
import { Avatar } from "./Avatar";

type Tab = "media" | "files" | "links" | "groups";

interface MediaEntry {
  key: string;
  att: Attachment;
  author: string;
  when: string;
}
interface FileEntry extends MediaEntry {}
interface LinkEntry {
  key: string;
  url: string;
  host: string;
  snippet: string;
  when: string;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
};

const PAGE = 30;

interface Props {
  chat: Chat;
  myId?: string;
  /** мои чаты — для «общих групп» */
  chats: Chat[];
  onOpenChat: (chat: Chat) => void;
}

/**
 * Общее с собеседником: медиа, файлы, ссылки и (в личном чате) общие группы.
 * Данные берём с сервера (последние 200 сообщений с вложениями и 200 со ссылками), поэтому видно и то, что не подгружено в окно чата.
 */
export const ChatSharedTabs: React.FC<Props> = ({ chat, myId, chats, onOpenChat }) => {
  const { c } = useTheme();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>("media");
  const [rows, setRows] = useState<{ withFiles: api.SharedRow[]; withLinks: api.SharedRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [innerW, setInnerW] = useState(0);
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);

  const load = useCallback(() => {
    // свои (ещё не отправленные) сообщения на сервере не лежат, поэтому берём только то, что есть у сервера
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    api
      .fetchChatShared(chat.id)
      .then((r) => !cancelled && setRows(r))
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [chat.id]);
  useEffect(() => load(), [load]);
  useEffect(() => setLimit(PAGE), [tab]);

  const authorOf = useCallback(
    (senderId: string) => {
      if (senderId === myId) return "Вы";
      if (chat.type === "direct") return chat.title;
      return (chat.members || []).find((p) => p.id === senderId)?.display_name || chat.title;
    },
    [chat, myId]
  );

  const { media, files, links } = useMemo(() => {
    const media: MediaEntry[] = [];
    const files: FileEntry[] = [];
    const links: LinkEntry[] = [];
    for (const r of rows?.withFiles || []) {
      for (const a of r.attachments || []) {
        if (!a?.url) continue;
        const e = { key: `${r.id}:${a.id}`, att: a as Attachment, author: authorOf(r.sender_id), when: formatDayLabel(r.created_at) };
        if (isImageAtt(a) || isVideoAtt(a)) media.push(e);
        else if (isDocAtt(a)) files.push(e);
      }
    }
    const seen = new Set<string>();
    for (const r of rows?.withLinks || []) {
      for (const s of splitLinks(r.content || "")) {
        if (!s.url) continue;
        const key = `${r.id}:${s.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ key, url: s.url, host: hostOf(s.url), snippet: (r.content || "").replace(/\s+/g, " ").trim().slice(0, 140), when: formatDayLabel(r.created_at) });
      }
    }
    return { media, files, links };
  }, [rows, authorOf]);

  // общие группы: мои группы, в которых есть этот человек (участников чата мы уже знаем)
  const otherId = chat.type === "direct" ? chat.other_user?.id : undefined;
  const groups = useMemo(
    () => (otherId ? chats.filter((g) => g.type === "group" && (g.members || []).some((m) => m.id === otherId)) : []),
    [chats, otherId]
  );

  const viewerItems = useMemo<ViewerItem[]>(
    () => media.map((e) => ({ id: e.key, type: isVideoAtt(e.att) ? "video" : "image", url: e.att.url, name: e.att.name, author: e.author, time: e.when })),
    [media]
  );

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "media", label: "Медиа", n: media.length },
    { id: "files", label: "Файлы", n: files.length },
    { id: "links", label: "Ссылки", n: links.length },
    ...(otherId ? [{ id: "groups" as Tab, label: "Группы", n: groups.length }] : []),
  ];

  const cols = innerW >= 520 ? 4 : 3;
  const gap = 4;
  const tile = innerW > 0 ? Math.floor((innerW - gap * (cols - 1)) / cols) : 96;
  const onLayout = (e: LayoutChangeEvent) => setInnerW(Math.round(e.nativeEvent.layout.width));

  const openFile = (a: Attachment) => {
    hapticTap();
    if (viewableInBrowser(a.name, a.mime)) {
      if (!openInBrowser(a.url)) showToast("Не удалось открыть файл", "alert-circle");
    } else if (!downloadAttachment(a.url, a.name)) showToast("Не удалось скачать файл", "alert-circle");
  };

  const empty = (icon: React.ComponentProps<typeof Ionicons>["name"], text: string) => (
    <View style={styles.empty}>
      <Ionicons name={icon} size={30} color={c.textMuted} />
      <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 8, textAlign: "center" }}>{text}</Text>
    </View>
  );

  const more = (total: number) =>
    total > limit ? (
      <PressableScale onPress={() => setLimit((l) => l + PAGE)} scaleTo={0.97} style={styles.more} hoverStyle={{ backgroundColor: c.hover }} accessibilityLabel="Показать ещё">
        <Text style={{ color: c.accent, fontWeight: "600", fontSize: 14.5 }}>Показать ещё ({total - limit})</Text>
      </PressableScale>
    ) : null;

  let body: React.ReactNode;
  if (tab !== "groups" && loading && !rows) {
    body = (
      <View style={styles.empty}>
        <ActivityIndicator color={c.accent} />
      </View>
    );
  } else if (tab !== "groups" && failed && !rows) {
    body = (
      <View style={styles.empty}>
        <Ionicons name="cloud-offline-outline" size={30} color={c.textMuted} />
        <Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 8 }}>Не удалось загрузить</Text>
        <PressableScale onPress={load} scaleTo={0.96} style={[styles.retry, { backgroundColor: c.accentSoft }]} accessibilityLabel="Повторить">
          <Text style={{ color: c.accent, fontWeight: "600" }}>Повторить</Text>
        </PressableScale>
      </View>
    );
  } else if (tab === "media") {
    body = media.length ? (
      <>
        <View style={[styles.grid, { gap }]}>
          {media.slice(0, limit).map((e, i) => (
            <MediaTile key={e.key} att={e.att} width={tile} height={tile} radius={{ borderRadius: 10 }} onOpen={() => setViewerIdx(i)} />
          ))}
        </View>
        {more(media.length)}
      </>
    ) : (
      empty("images-outline", "Здесь появятся фото и видео из чата")
    );
  } else if (tab === "files") {
    body = files.length ? (
      <>
        {files.slice(0, limit).map((e) => {
          const th = fileTheme(e.att.name, e.att.mime);
          return (
            <PressableScale
              key={e.key}
              onPress={() => openFile(e.att)}
              scaleTo={0.985}
              hoverStyle={{ backgroundColor: c.hover }}
              style={styles.row}
              accessibilityLabel={`${e.att.name || "Файл"}, ${th.label}`}
            >
              <View style={[styles.fileIcon, { backgroundColor: th.color }]}>
                <Text style={styles.fileExt} numberOfLines={1}>
                  {th.label}
                </Text>
              </View>
              <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }} numberOfLines={1}>
                  {e.att.name || "Файл"}
                </Text>
                <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
                  {[formatFileSize(e.att.size), e.author, e.when].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Ionicons name={viewableInBrowser(e.att.name, e.att.mime) ? "open-outline" : "download-outline"} size={20} color={c.textMuted} />
            </PressableScale>
          );
        })}
        {more(files.length)}
      </>
    ) : (
      empty("document-outline", "Здесь появятся документы из чата")
    );
  } else if (tab === "links") {
    body = links.length ? (
      <>
        {links.slice(0, limit).map((e) => (
          <PressableScale
            key={e.key}
            onPress={() => {
              hapticTap();
              if (!openInBrowser(e.url)) showToast("Не удалось открыть ссылку", "alert-circle");
            }}
            scaleTo={0.985}
            hoverStyle={{ backgroundColor: c.hover }}
            style={styles.row}
            accessibilityLabel={`Ссылка ${e.host}`}
          >
            <View style={[styles.fileIcon, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="link" size={20} color={c.accent} />
            </View>
            <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
              <Text style={{ color: c.accent, fontSize: 15, fontWeight: "600" }} numberOfLines={1}>
                {e.host}
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }} numberOfLines={2}>
                {e.snippet}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>{e.when}</Text>
            </View>
          </PressableScale>
        ))}
        {more(links.length)}
      </>
    ) : (
      empty("link-outline", "Здесь появятся ссылки из чата")
    );
  } else {
    body = groups.length
      ? groups.map((g) => (
          <PressableScale key={g.id} onPress={() => onOpenChat(g)} scaleTo={0.985} hoverStyle={{ backgroundColor: c.hover }} style={styles.row} accessibilityLabel={`Группа ${g.title}`}>
            <Avatar url={g.avatar_url} name={g.title} size={42} />
            <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
              <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }} numberOfLines={1}>
                {g.title}
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>{(g.members?.length || 0) + 1} участн.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
          </PressableScale>
        ))
      : empty("people-outline", "Общих групп с этим человеком нет");
  }

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.tabs}>
        {tabs.map((t) => {
          const on = t.id === tab;
          return (
            <PressableScale
              key={t.id}
              onPress={() => setTab(t.id)}
              scaleTo={0.95}
              hoverStyle={on ? undefined : { backgroundColor: c.hover }}
              style={[styles.tab, on && { backgroundColor: c.accentSoft }]}
              accessibilityLabel={`${t.label}: ${t.n}`}
            >
              <Text style={{ color: on ? c.accent : c.textSecondary, fontSize: 13.5, fontWeight: "700" }} numberOfLines={1}>
                {t.label}
                {rows || t.id === "groups" ? ` ${t.n}` : ""}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      <View onLayout={onLayout} style={{ paddingBottom: 8 }}>
        {body}
      </View>
      <MediaViewer items={viewerItems} index={viewerIdx} onIndex={setViewerIdx} onClose={() => setViewerIdx(null)} />
    </View>
  );
};

const styles = StyleSheet.create({
  card: { marginTop: 12, marginHorizontal: 12, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10 },
  tabs: { flexDirection: "row", gap: 6, paddingBottom: 10 },
  tab: { paddingHorizontal: 12, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 9, paddingHorizontal: 4, borderRadius: 12 },
  fileIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  fileExt: { color: "#fff", fontSize: 10.5, fontWeight: "800" },
  empty: { alignItems: "center", justifyContent: "center", paddingVertical: 28 },
  more: { alignItems: "center", justifyContent: "center", height: 40, borderRadius: 12, marginTop: 8 },
  retry: { marginTop: 12, paddingHorizontal: 16, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
