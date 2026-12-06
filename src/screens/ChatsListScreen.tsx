import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useChat } from "../context/ChatContext";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { ChatListItem } from "../components/ChatListItem";
import { SearchBar } from "../components/SearchBar";
import { useUiEvent } from "../lib/hotkeys";
import { FolderTabs } from "../components/FolderTabs";
import { StoriesRow } from "../components/StoriesRow";
import { ScreenHeader } from "../components/ScreenHeader";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { IconButton } from "../components/IconButton";
import { PressableScale } from "../components/PressableScale";
import { BottomSheet } from "../components/BottomSheet";
import { GradientButton } from "../components/GradientButton";
import { useTheme } from "../theme/ThemeContext";
import { Chat, ChatFolder, Story, StoryMedia } from "../types";
import { MessageSearchResults } from "../components/MessageSearchResults";
import { GlobalSearchResults } from "../components/GlobalSearchResults";
import { SearchKind } from "../lib/api";
import { ND } from "../lib/anim";
import { TAB_BAR_SPACE } from "../components/BottomTabBar";
import { hapticHeavy } from "../lib/haptics";
import { pickPhotos, pickVideos } from "../lib/pickFiles";
import { downscaleJpegWeb } from "../lib/imageResize";
import { MAX_STORY_VIDEO_SEC, formatMinSec, videoDurationWeb } from "../lib/media";
import { uploadFile } from "../lib/upload";

/** Выбранное для истории фото или видео, ещё не загруженное. */
interface PickedStoryMedia {
  uri: string;
  type: "image" | "video";
  duration?: number;
  file?: Blob | null;
  base64?: string | null;
  mime?: string;
  name?: string;
}

/** Built-in + custom folder IDs (custom = UUID string) */
type Folder = "all" | "unread" | "direct" | "group" | "channel" | (string & {});

interface Props {
  selectedChatId?: string | null;
  onOpenChat: (chat: Chat) => void;
  onOpenNewChat: () => void;
  onOpenStory: (s: Story) => void;
}

export const ChatsListScreen: React.FC<Props> = ({ selectedChatId, onOpenChat, onOpenNewChat, onOpenStory }) => {
  const { c } = useTheme();
  const { settings } = useSettings();
  const { chats, typing, refreshChats, stories, togglePin, publishStory, isLoadingChats, connection, customFolders } = useChat();
  const [storyOpen, setStoryOpen] = useState(false);
  const [storyText, setStoryText] = useState("");
  const [storyEmoji, setStoryEmoji] = useState("🚀");
  const [storyGrad, setStoryGrad] = useState(0);
  const [posting, setPosting] = useState(false);
  const [storyMedia, setStoryMedia] = useState<PickedStoryMedia | null>(null);

  const STORY_EMOJI = ["🚀", "🔥", "❤️", "😎", "🌙", "☕", "🏔️", "🎉", "✨", "🌈"];
  const STORY_GRADS: [string, string][] = [
    ["#22D3EE", "#2563EB"],
    ["#F472B6", "#7C3AED"],
    ["#FBBF24", "#EF4444"],
    ["#34D399", "#0EA5E9"],
    ["#A3E635", "#16A34A"],
  ];

  const openStoryComposer = () => {
    setStoryText("");
    setStoryEmoji("🚀");
    setStoryGrad(0);
    setStoryMedia(null);
    setStoryOpen(true);
  };

  const pickStoryMedia = async (kind: "image" | "video") => {
    try {
      const res = kind === "image" ? await pickPhotos() : await pickVideos();
      if (res.tooBig.length) {
        showToast("Файл больше 50 МБ — выберите поменьше или сожмите", "alert-circle");
        return;
      }
      const item = res.items[0];
      if (!item) return;
      if (kind === "image") {
        if (Platform.OS === "web") {
          // уменьшаем до 1280 px: фото грузится быстро и не занимает лишнего места
          const blob = await downscaleJpegWeb(item.uri);
          setStoryMedia({ uri: (globalThis as any).URL.createObjectURL(blob), type: "image", file: blob, mime: "image/jpeg", name: "story.jpg" });
        } else {
          setStoryMedia({ uri: item.uri, type: "image", base64: item.base64, mime: item.mime, name: item.name });
        }
        return;
      }
      const duration = item.duration ?? (Platform.OS === "web" ? await videoDurationWeb(item.uri) : undefined);
      if (duration && duration > MAX_STORY_VIDEO_SEC) {
        showToast(`Видео длиннее 3:30 (у вас ${formatMinSec(duration)}) — обрежьте его`, "alert-circle");
        return;
      }
      setStoryMedia({ uri: item.uri, type: "video", duration, file: item.file, base64: item.base64, mime: item.mime, name: item.name });
    } catch (err: any) {
      showToast(err?.message || "Не удалось выбрать файл", "alert-circle");
    }
  };

  const submitStory = async () => {
    if (!storyText.trim() && !storyMedia) return;
    setPosting(true);
    try {
      let media: StoryMedia | undefined;
      if (storyMedia) {
        let url = storyMedia.uri;
        if (!isDemoMode && user) {
          url = await uploadFile({
            bucket: "chat-media",
            userId: user.id,
            uri: storyMedia.uri,
            base64: storyMedia.base64,
            file: storyMedia.file,
            mimeType: storyMedia.mime,
            name: storyMedia.name,
            folder: "stories",
          });
        }
        media = { url, type: storyMedia.type, duration: storyMedia.duration };
      }
      await publishStory(storyText.trim(), storyEmoji, STORY_GRADS[storyGrad], media);
      setStoryOpen(false);
      showToast("История опубликована на 24 часа", "sparkles");
    } catch (err: any) {
      showToast(err?.message || "Не удалось опубликовать", "alert-circle");
    } finally {
      setPosting(false);
    }
  };
  const { user, isDemoMode } = useAuth();
  const { showToast } = useToast();
  const [folder, setFolder] = useState<Folder>("all");
  const [query, setQuery] = useState("");
  const searchRef = useRef<TextInput>(null);
  useUiEvent("focusSearch", () => searchRef.current?.focus());
  const [searchKind, setSearchKind] = useState<SearchKind | "global">("all");
  const [refreshing, setRefreshing] = useState(false);

  // Режим поиска: когда что-то введено или выбран фильтр по типу.
  const searching = query.trim().length > 0 || searchKind !== "all";
  const chatsById = useMemo(() => Object.fromEntries(chats.map((c) => [c.id, c])), [chats]);
  const chatMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return chats.filter((ch) => ch.title.toLowerCase().includes(q)).slice(0, 8);
  }, [chats, query]);

  const SEARCH_FILTERS: { key: SearchKind | "global"; label: string; icon: any }[] = [
    { key: "all", label: "Всё", icon: "apps" },
    { key: "media", label: "Фото·видео", icon: "image" },
    { key: "file", label: "Файлы", icon: "document" },
    { key: "link", label: "Ссылки", icon: "link" },
    { key: "global", label: "Глобальный", icon: "globe-outline" },
  ];
  const scrollY = useRef(new Animated.Value(0)).current;
  const firstRender = useRef(true);
  const animateIn = firstRender.current;
  firstRender.current = false;

  const unreadOf = (list: Chat[]) => list.filter((ch) => ch.unread_count > 0 && !ch.is_muted).length;

  const allTabs = useMemo(
    () => [
      { key: "all" as Folder, label: "Все", badge: unreadOf(chats) },
      { key: "unread" as Folder, label: "Непрочитанные" },
      { key: "direct" as Folder, label: "Личные", badge: unreadOf(chats.filter((x) => x.type === "direct")) },
      { key: "group" as Folder, label: "Группы", badge: unreadOf(chats.filter((x) => x.type === "group")) },
      { key: "channel" as Folder, label: "Каналы", badge: unreadOf(chats.filter((x) => x.type === "channel")) },
    ],
    [chats]
  );

  const tabs = useMemo(() => {
    const builtIn = allTabs.filter((t) => settings.folders.includes(t.key as any));
    const custom = customFolders.map((f) => {
      const chatSet = new Set(f.chat_ids);
      return {
        key: f.id as Folder,
        label: f.name,
        icon: f.icon,
        color: f.color,
        badge: unreadOf(chats.filter((ch) => chatSet.has(ch.id))),
      };
    });
    return [...builtIn, ...custom];
  }, [allTabs, settings.folders, customFolders, chats]);

  // Find chat_ids set for custom folders
  const customFolderMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const f of customFolders) map.set(f.id, new Set(f.chat_ids));
    return map;
  }, [customFolders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const customSet = customFolderMap.get(folder);
    return chats.filter((ch) => {
      // Custom folder filter
      if (customSet) {
        if (!customSet.has(ch.id)) return false;
      } else {
        // Built-in filters
        if (folder === "unread" && ch.unread_count === 0) return false;
        if (folder !== "all" && folder !== "unread" && ch.type !== folder) return false;
      }
      if (!q) return true;
      return ch.title.toLowerCase().includes(q) || (ch.last_message?.content || "").toLowerCase().includes(q);
    });
  }, [chats, folder, query, customFolderMap]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshChats();
    setRefreshing(false);
  };

  const fabScale = scrollY.interpolate({ inputRange: [0, 80], outputRange: [1, 0.9], extrapolate: "clamp" });

  const header = (
    <View>
      {!query && settings.showStories && (
        <StoriesRow
          me={user}
          stories={stories}
          onOpen={onOpenStory}
          onAddMine={openStoryComposer}
        />
      )}
      <FolderTabs tabs={tabs} active={folder} onChange={setFolder} />
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Чаты"
        showLogo
        right={
          <>
            <IconButton name="camera-outline" onPress={openStoryComposer} accessibilityLabel="Новая история" />
            <IconButton name="create-outline" onPress={onOpenNewChat} accessibilityLabel="Новый чат" />
          </>
        }
      >
        <View style={styles.searchWrap}>
          <SearchBar value={query} onChangeText={setQuery} placeholder="Поиск чатов и сообщений" inputRef={searchRef} />
        </View>
      </ScreenHeader>
      <ConnectionBanner state={connection} />

      {searching && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          style={styles.filterScroll}
          keyboardShouldPersistTaps="always"
        >
          {SEARCH_FILTERS.map((f) => {
            const active = searchKind === f.key;
            return (
              <PressableScale
                key={f.key}
                onPress={() => setSearchKind(f.key)}
                scaleTo={0.95}
                style={[styles.filterChip, { backgroundColor: active ? c.accent : c.surfaceAlt, borderColor: active ? c.accent : c.glassBorder }]}
              >
                <Ionicons name={f.icon} size={15} color={active ? "#fff" : c.textSecondary} />
                <Text style={{ color: active ? "#fff" : c.textSecondary, fontWeight: "600", fontSize: 13.5 }}>{f.label}</Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      )}

      {searching && searchKind === "global" ? (
        <GlobalSearchResults query={query} chatsById={chatsById} />
      ) : searching ? (
        <MessageSearchResults
          query={query}
          kind={searchKind as SearchKind}
          chatsById={chatsById}
          chatMatches={chatMatches}
          onOpenChat={onOpenChat}
        />
      ) : (
      <Animated.FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          <ChatListItem
            chat={item}
            index={index}
            animateIn={animateIn}
            currentUserId={user?.id}
            typingName={typing[item.id]}
            selected={selectedChatId === item.id}
            onPress={() => onOpenChat(item)}
            onLongPress={() => {
              hapticHeavy();
              togglePin(item.id);
              showToast(item.is_pinned ? "Чат откреплён" : "Чат закреплён", "pin");
            }}
          />
        )}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: ND })}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={c.accent} colors={[c.accent]} progressBackgroundColor={c.surface} />}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + 76, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          isLoadingChats ? (
            <ActivityIndicator color={c.accent} style={{ marginTop: 50 }} />
          ) : (
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: c.accentSoft }]}>
              <Ionicons name={query ? "search" : "chatbubbles-outline"} size={36} color={c.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: c.text }]}>{query ? "Ничего не найдено" : "Здесь пока пусто"}</Text>
            <Text style={[styles.emptyText, { color: c.textSecondary }]}>
              {query ? "Попробуйте другой запрос" : "Начните новый диалог — нажмите на кнопку внизу"}
            </Text>
          </View>
          )
        }
      />
      )}

      <BottomSheet visible={storyOpen} onClose={() => setStoryOpen(false)} heightRatio={0.82} scroll>
        <View style={{ padding: 20 }}>
          <Text style={[styles.storyTitle, { color: c.text }]}>Новая история</Text>
          <Text style={{ color: c.textSecondary, fontSize: 13.5, textAlign: "center", marginTop: 4 }}>
            Её увидят все в AVYRON в течение 24 часов
          </Text>

          {storyMedia ? (
            <View style={[styles.storyPreview, { backgroundColor: "#000", overflow: "hidden" }]}>
              {storyMedia.type === "image" ? (
                <Image source={{ uri: storyMedia.uri }} resizeMode="contain" style={StyleSheet.absoluteFill} />
              ) : (
                <View style={{ alignItems: "center" }}>
                  <Ionicons name="videocam" size={40} color="#fff" />
                  <Text style={styles.storyPreviewText}>Видео · {formatMinSec(storyMedia.duration) || "—"}</Text>
                </View>
              )}
              <Pressable onPress={() => setStoryMedia(null)} style={styles.storyMediaRemove} accessibilityLabel="Убрать">
                <Ionicons name="close" size={18} color="#fff" />
              </Pressable>
            </View>
          ) : (
            <LinearGradient
              colors={STORY_GRADS[storyGrad]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.storyPreview}
            >
              <Text style={{ fontSize: 46 }}>{storyEmoji}</Text>
              <Text style={styles.storyPreviewText} numberOfLines={3}>
                {storyText || "О чём расскажете?"}
              </Text>
            </LinearGradient>
          )}

          <View style={styles.storyRow}>
            <PressableScale onPress={() => pickStoryMedia("image")} scaleTo={0.95} style={[styles.storyMediaBtn, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="image" size={18} color={c.accent} />
              <Text style={{ color: c.accent, fontWeight: "700", marginLeft: 6 }}>Фото · 5 сек</Text>
            </PressableScale>
            <PressableScale onPress={() => pickStoryMedia("video")} scaleTo={0.95} style={[styles.storyMediaBtn, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="videocam" size={18} color={c.accent} />
              <Text style={{ color: c.accent, fontWeight: "700", marginLeft: 6 }}>Видео · до 3:30</Text>
            </PressableScale>
          </View>

          <TextInput
            value={storyText}
            onChangeText={setStoryText}
            placeholder={storyMedia ? "Подпись (необязательно)" : "Текст истории"}
            placeholderTextColor={c.textMuted}
            maxLength={90}
            style={[styles.storyInput, { backgroundColor: c.surfaceAlt, color: c.text }, { outlineStyle: "none" } as object]}
          />

          {!storyMedia && (
            <>
          <View style={styles.storyRow}>
            {STORY_EMOJI.map((e) => (
              <Pressable
                key={e}
                onPress={() => setStoryEmoji(e)}
                style={[styles.storyEmojiBtn, storyEmoji === e && { backgroundColor: c.accentSoft }]}
              >
                <Text style={{ fontSize: 22 }}>{e}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.storyRow}>
            {STORY_GRADS.map((g, i) => (
              <Pressable key={i} onPress={() => setStoryGrad(i)}>
                <LinearGradient
                  colors={g}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[styles.storyGrad, storyGrad === i && { borderWidth: 3, borderColor: c.text }]}
                />
              </Pressable>
            ))}
          </View>
            </>
          )}

          <GradientButton title="Опубликовать" icon="sparkles" loading={posting} onPress={submitStory} style={{ marginTop: 18 }} />
        </View>
      </BottomSheet>

      <Animated.View style={[styles.fabWrap, { transform: [{ scale: fabScale }] }]}>
        <PressableScale onPress={onOpenNewChat} scaleTo={0.88} style={styles.fab} accessibilityLabel="Новый чат">
          <LinearGradient colors={c.outGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fabGrad}>
            <Ionicons name="pencil" size={24} color="#fff" />
          </LinearGradient>
        </PressableScale>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  searchWrap: { paddingHorizontal: 12, paddingBottom: 6 },
  filterScroll: { flexGrow: 0, flexShrink: 0 },
  filterRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  filterChip: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, borderRadius: 17, borderWidth: 1, paddingHorizontal: 13 },
  empty: { alignItems: "center", paddingHorizontal: 32, paddingTop: 60 },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 18, fontWeight: "700", marginTop: 16 },
  emptyText: { fontSize: 14, textAlign: "center", marginTop: 6, lineHeight: 20 },
  fabWrap: { position: "absolute", right: 18, bottom: TAB_BAR_SPACE - 2 },
  fab: { width: 60, height: 60, borderRadius: 20, overflow: "hidden", boxShadow: "0 8px 24px rgba(124,92,255,0.45)" },
  fabGrad: { flex: 1, alignItems: "center", justifyContent: "center" },
  storyTitle: { fontSize: 19, fontWeight: "800", textAlign: "center" },
  storyPreview: { height: 150, borderRadius: 20, alignItems: "center", justifyContent: "center", marginTop: 16, paddingHorizontal: 20 },
  storyPreviewText: { color: "#fff", fontSize: 18, fontWeight: "700", textAlign: "center", marginTop: 10 },
  storyInput: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, marginTop: 14 },
  storyRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 14 },
  storyEmojiBtn: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  storyGrad: { width: 38, height: 38, borderRadius: 19 },
  storyMediaBtn: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, height: 42, borderRadius: 14 },
  storyMediaRemove: { position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
});
