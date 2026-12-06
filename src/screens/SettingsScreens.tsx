import React, { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { useSettings, FolderKey, FontSize, PowerSaving } from "../context/SettingsContext";
import { useToast } from "../context/ToastContext";
import { ActionRow, ChoiceRow, Section, SettingsPage, ToggleRow } from "../components/SettingsUI";
import { PressableScale } from "../components/PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { formatCallTime } from "../lib/format";
import { askNotifyPermission, NotifyPermission, notifyPermission, showNotice } from "../lib/notify";
import { disablePush, enablePush, hasPushSubscription, iosNeedsInstall, pushUnavailableReason } from "../lib/push";
import { folderLimit, hasPremium } from "../types";
import { LinearGradient } from "expo-linear-gradient";
import { BUBBLE_PRESETS, useOutGradient } from "../lib/bubbleColors";
import { PremiumScreen } from "./PremiumScreen";
import { AccountScreen } from "./AccountScreens";
import { FolderEditorSheet } from "../components/FolderEditorSheet";
import { WallpaperSheet } from "../components/WallpaperSheet";
import { wallpaperTheme } from "../lib/wallpapers";

export type SettingsSection = "notifications" | "privacy" | "chats" | "folders" | "storage" | "devices" | "premium" | "account";

// ────────────────────────────── Уведомления ─────────────────────────────────

const isWeb = Platform.OS === "web";

const NotificationsScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user, updateProfile } = useAuth();
  const { settings, update } = useSettings();
  const { showToast } = useToast();
  const { c } = useTheme();

  const [permission, setPermission] = useState<NotifyPermission>(() => notifyPermission());
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    hasPushSubscription().then(setPushOn);
  }, []);

  const blocked = pushUnavailableReason();

  const ask = async () => {
    // на телефоне после отказа система больше не спрашивает — ведём человека в настройки
    if (!isWeb && permission === "denied") {
      Linking.openSettings().catch(() => {});
      return;
    }
    const res = await askNotifyPermission();
    setPermission(res);
    if (res === "granted") {
      showToast("Уведомления разрешены", "checkmark-circle");
      await showNotice({ title: "AVYRON", body: "Вот так будут выглядеть уведомления." });
    } else if (res === "denied") {
      showToast(isWeb ? "Браузер запретил уведомления для этого сайта" : "Уведомления запрещены в настройках телефона", "alert-circle");
    }
  };

  const togglePush = async (want: boolean) => {
    setBusy(true);
    try {
      if (!want) {
        await disablePush();
        setPushOn(false);
        showToast("Уведомления при закрытом приложении выключены", "notifications-off");
        return;
      }
      if (notifyPermission() !== "granted") {
        const res = await askNotifyPermission();
        setPermission(res);
        if (res !== "granted") {
          showToast("Без разрешения уведомления не придут", "alert-circle");
          return;
        }
      }
      const err = await enablePush();
      if (err) {
        showToast(err, "alert-circle");
        return;
      }
      setPushOn(true);
      showToast("Готово — уведомления будут приходить и при закрытом приложении", "checkmark-circle");
    } finally {
      setBusy(false);
    }
  };

  const setPref = async (key: "push_messages" | "push_calls" | "push_preview", value: boolean) => {
    try {
      await updateProfile({ [key]: value });
    } catch (err: any) {
      showToast(err?.message || "Не удалось сохранить", "alert-circle");
    }
  };

  return (
    <SettingsPage title="Уведомления" subtitle="Чтобы не пропустить сообщение или звонок" onClose={onClose}>
      {permission !== "granted" && permission !== "unsupported" && (
        <View style={{ paddingHorizontal: 12, paddingTop: 12 }}>
          <PressableScale
            onPress={ask}
            scaleTo={0.98}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              backgroundColor: c.accentSoft,
              borderRadius: 16,
              padding: 16,
            }}
          >
            <Ionicons name="notifications" size={22} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15 }}>Разрешить уведомления</Text>
              <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2, lineHeight: 18 }}>
                {permission === "denied"
                  ? isWeb
                    ? "Сейчас запрещены. Нажмите на замок слева от адреса сайта и разрешите их."
                    : "Сейчас запрещены. Нажмите сюда, откроются настройки телефона — разрешите уведомления для AVYRON."
                  : isWeb
                  ? "Браузер спросит разрешение — нажмите «Разрешить»."
                  : "Телефон спросит разрешение — нажмите «Разрешить»."}
              </Text>
            </View>
          </PressableScale>
        </View>
      )}

      <Section title="Когда приложение закрыто" hint={blocked || (isWeb ? "Уведомление придёт, даже если вкладка закрыта." : "Уведомление придёт, даже если приложение закрыто.")}>
        <ToggleRow
          icon="phone-portrait"
          color="#22C55E"
          title="Присылать на это устройство"
          description={busy ? "Минутку…" : "Сообщения и звонки будут приходить в фоне"}
          value={pushOn}
          onChange={togglePush}
          last
        />
      </Section>

      <Section title="Что присылать">
        <ToggleRow
          icon="chatbubble-ellipses"
          color="#3B82F6"
          title="Сообщения"
          value={user?.push_messages !== false}
          onChange={(v) => setPref("push_messages", v)}
        />
        <ToggleRow
          icon="call"
          color="#22C55E"
          title="Звонки"
          value={user?.push_calls !== false}
          onChange={(v) => setPref("push_calls", v)}
        />
        <ToggleRow
          icon="eye-off"
          color="#8B5CF6"
          title="Показывать текст сообщения"
          description="Если выключить, придёт только «Новое сообщение» — удобно, когда экран видят другие"
          value={user?.push_preview !== false}
          onChange={(v) => setPref("push_preview", v)}
          last
        />
      </Section>

      <Section title="Звук" hint={isWeb ? "Звук включается после первого касания страницы — так устроены браузеры." : undefined}>
        <ToggleRow
          icon="volume-high"
          color="#F59E0B"
          title="Звуки сообщений и звонков"
          value={settings.sound}
          onChange={(v) => update("sound", v)}
          last
        />
      </Section>

      {iosNeedsInstall() && (
        <Section title="Айфон" hint="Это требование Apple, обойти его нельзя.">
          <ActionRow
            icon="add-circle"
            color="#0EA5E9"
            title="Добавьте AVYRON на домашний экран"
            description="Поделиться → «На экран Домой». Потом откройте AVYRON с иконки — и уведомления заработают."
            chevron={false}
            last
          />
        </Section>
      )}
    </SettingsPage>
  );
};

// ─────────────────────────────── Приватность ────────────────────────────────

const PrivacyScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user, updateProfile } = useAuth();
  const { settings, update } = useSettings();
  const { showToast } = useToast();
  const premium = hasPremium(user);
  const [busy, setBusy] = useState(false);

  const set = async (key: "show_last_seen" | "allow_calls" | "show_avatar" | "restrict_incoming", value: boolean) => {
    setBusy(true);
    try {
      await updateProfile({ [key]: value });
    } catch (err: any) {
      showToast(err?.message || "Не удалось сохранить", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPage title="Конфиденциальность" subtitle="Что видят о вас другие" onClose={onClose}>
      <Section title="Профиль" hint="Эти настройки действуют для всех, кроме вас самих.">
        <ToggleRow
          icon="time-outline"
          color="#3B82F6"
          title="Время последнего захода"
          description={
            premium
              ? "Если выключить, вас не будет видно в сети, а вы по-прежнему увидите всех — режим невидимки AVYRON Premium"
              : "Если выключить, собеседники увидят «был(а) недавно», но и вы перестанете видеть статус других. Без этого ограничения — с AVYRON Premium"
          }
          value={user?.show_last_seen !== false}
          onChange={(v) => set("show_last_seen", v)}
        />
        <ToggleRow
          icon="image-outline"
          color="#8B5CF6"
          title="Фото профиля"
          description="Когда выключено, вместо фото показываются ваши инициалы"
          value={user?.show_avatar !== false}
          onChange={(v) => set("show_avatar", v)}
        />
        <ToggleRow
          icon="call-outline"
          color="#22C55E"
          title="Входящие звонки"
          description="Если выключить, вам нельзя будет позвонить"
          value={user?.allow_calls !== false}
          onChange={(v) => set("allow_calls", v)}
          last
        />
      </Section>

      <Section
        title="Входящие сообщения"
        hint={premium ? "Работает на сервере: чужие сообщения просто не будут доставлены." : "Эта настройка есть только у владельцев AVYRON Premium."}
      >
        <ToggleRow
          icon="shield-half-outline"
          color="#F59E0B"
          title="Писать мне могут только контакты"
          description="Остальные не смогут написать вам первыми. Если вы сами написали человеку или добавили его в контакты, он сможет ответить"
          value={premium && !!user?.restrict_incoming}
          onChange={(v) => {
            if (!premium) {
              showToast("Доступно в AVYRON Premium", "star");
              return;
            }
            set("restrict_incoming", v);
          }}
          last
        />
      </Section>

      <Section
        title="Истории"
        hint={premium ? "В режиме инкогнито истории не отмечаются просмотренными, и их авторы не видят вас в списке просмотров." : "Анонимный просмотр историй есть только у владельцев AVYRON Premium."}
      >
        <ToggleRow
          icon="eye-off-outline"
          color="#8B5CF6"
          title="Смотреть истории анонимно"
          description="Автор не узнает, что вы посмотрели его историю"
          value={premium && settings.storiesIncognito}
          onChange={(v) => {
            if (!premium) {
              showToast("Доступно в AVYRON Premium", "star");
              return;
            }
            update("storiesIncognito", v);
          }}
          last
        />
      </Section>

      <Section title="Данные" hint="Сообщения хранятся в базе данных приложения в открытом виде. Сквозного шифрования здесь нет — не пересылайте пароли и документы.">
        <ActionRow
          icon="information-circle-outline"
          color="#64748B"
          title="Как хранятся сообщения"
          description="Переписка лежит на сервере Supabase. Доступ к чужим чатам закрыт правилами базы."
          chevron={false}
          last
        />
      </Section>

      {busy && <ActivityIndicator style={{ marginTop: 20 }} />}
    </SettingsPage>
  );
};

// ───────────────────────────── Настройки чатов ──────────────────────────────

const ChatSettingsScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { c } = useTheme();
  const { settings, update, fontScale, autoLite, wallpaperFor } = useSettings();
  const { user } = useAuth();
  const { showToast } = useToast();
  const premium = hasPremium(user);
  const outGradient = useOutGradient();
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const wp = wallpaperFor(null);

  return (
    <View style={{ flex: 1 }}>
    <SettingsPage title="Настройки чатов" subtitle="Как выглядит переписка" onClose={onClose}>
      {/* живой пример */}
      <View style={[styles.preview, { backgroundColor: c.chatBg }]}>
        <View style={[styles.bubbleIn, { backgroundColor: c.bubbleIn }]}>
          <Text style={{ color: c.bubbleInText, fontSize: 15.5 * fontScale, lineHeight: 21 * fontScale }}>
            Так выглядит входящее сообщение
          </Text>
        </View>
        <LinearGradient colors={outGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.bubbleOut}>
          <Text style={{ color: "#fff", fontSize: 15.5 * fontScale, lineHeight: 21 * fontScale }}>А так — ваше</Text>
        </LinearGradient>
      </View>

      <Section
        title="Цвет ваших сообщений"
        hint={premium ? "Цвет видите только вы — у собеседников ваши сообщения остаются обычными." : "Свой цвет сообщений — функция AVYRON Premium."}
      >
        <View style={styles.swatches}>
          {BUBBLE_PRESETS.map((p) => {
            const on = (settings.bubbleColor || "nova") === p.id;
            const locked = !premium && p.id !== "nova";
            return (
              <PressableScale
                key={p.id}
                onPress={() => {
                  if (locked) {
                    showToast("Свой цвет сообщений — в AVYRON Premium", "star");
                    return;
                  }
                  update("bubbleColor", p.id);
                }}
                scaleTo={0.92}
                style={styles.swatchWrap}
              >
                <LinearGradient
                  colors={p.colors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[styles.swatch, { borderColor: on ? c.text : "transparent" }]}
                >
                  {on ? <Ionicons name="checkmark" size={20} color="#fff" /> : locked ? <Ionicons name="lock-closed" size={14} color="rgba(255,255,255,0.85)" /> : null}
                </LinearGradient>
                <Text style={{ color: c.textSecondary, fontSize: 11.5, marginTop: 5 }} numberOfLines={1}>
                  {p.name}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      </Section>

      <Section title="Размер текста">
        <ChoiceRow<FontSize>
          options={[
            { key: "small", label: "Мелкий" },
            { key: "normal", label: "Обычный" },
            { key: "large", label: "Крупный" },
          ]}
          value={settings.fontSize}
          onChange={(v) => update("fontSize", v)}
        />
      </Section>

      <Section title="Оформление">
        <ActionRow
          icon="color-palette-outline"
          color="#EC4899"
          title="Фон чатов"
          description="Тема, яркость, свечение, своё изображение. Для отдельного чата — в его меню «Фон чата»"
          value={wp.theme === "custom" ? "Своё фото" : wallpaperTheme(wp.theme)?.name.replace("AVYRON ", "") ?? ""}
          onPress={() => setWallpaperOpen(true)}
        />
        <ToggleRow
          icon="sparkles-outline"
          color="#F59E0B"
          title="Истории"
          description="Полоса с историями над списком чатов"
          value={settings.showStories}
          onChange={(v) => update("showStories", v)}
          last
        />
      </Section>

      <Section
        title="Экономия ресурсов"
        hint={
          settings.powerSaving === "auto"
            ? autoLite
              ? "Устройство работает медленнее обычного, поэтому упрощённое оформление включено автоматически."
              : "Если устройство не справляется, AVYRON сама отключит размытие, живой фон и лишние анимации."
            : "Без размытия, живого фона и бесконечных анимаций — приложение работает плавнее и меньше греет телефон."
        }
      >
        <ChoiceRow<PowerSaving>
          options={[
            { key: "auto", label: "Авто" },
            { key: "on", label: "Включена" },
            { key: "off", label: "Выключена" },
          ]}
          value={settings.powerSaving}
          onChange={(v) => update("powerSaving", v)}
        />
      </Section>

      <Section title="Ввод и загрузка">
        <ToggleRow
          icon="return-down-back-outline"
          color="#3B82F6"
          title="Enter отправляет сообщение"
          description="Если выключить, Enter будет переносить строку, а отправка — только по кнопке"
          value={settings.enterToSend}
          onChange={(v) => update("enterToSend", v)}
        />
        <ToggleRow
          icon="cloud-download-outline"
          color="#22C55E"
          title="Загружать картинки сразу"
          description="Выключите, если интернет медленный"
          value={settings.autoLoadMedia}
          onChange={(v) => update("autoLoadMedia", v)}
          last
        />
      </Section>
    </SettingsPage>
    <WallpaperSheet visible={wallpaperOpen} chatId={null} onClose={() => setWallpaperOpen(false)} />
    </View>
  );
};

// ──────────────────────────────── Папки ─────────────────────────────────────

const FOLDER_LABELS: { key: FolderKey; label: string; icon: string }[] = [
  { key: "all", label: "Все", icon: "albums-outline" },
  { key: "unread", label: "Непрочитанные", icon: "mail-unread-outline" },
  { key: "direct", label: "Личные", icon: "person-outline" },
  { key: "group", label: "Группы", icon: "people-outline" },
  { key: "channel", label: "Каналы", icon: "megaphone-outline" },
];

const FoldersScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { c } = useTheme();
  const { settings, update } = useSettings();
  const { showToast } = useToast();
  const { customFolders, deleteCustomFolder } = useChat();
  const { user } = useAuth();
  const limit = folderLimit(user);
  const premium = hasPremium(user);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingFolder, setEditingFolder] = useState<import("../types").ChatFolder | null>(null);

  const toggle = (key: FolderKey) => {
    if (key === "all") return; // «Все» убрать нельзя
    const has = settings.folders.includes(key);
    const next = has ? settings.folders.filter((f) => f !== key) : [...settings.folders, key];
    if (next.length < 1) {
      showToast("Хотя бы одна папка должна остаться", "alert-circle");
      return;
    }
    // сохраняем исходный порядок
    update(
      "folders",
      FOLDER_LABELS.map((f) => f.key).filter((k) => next.includes(k))
    );
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCustomFolder(id);
      showToast("Папка удалена", "trash");
    } catch {
      showToast("Ошибка удаления", "alert-circle");
    }
  };

  return (
    <SettingsPage title="Папки с чатами" subtitle="Что показывать над списком" onClose={onClose}>
      <Section hint="Папки — это быстрые фильтры над списком чатов. Папка «Все» убрать нельзя.">
        {FOLDER_LABELS.map((f, i) => {
          const on = settings.folders.includes(f.key);
          const locked = f.key === "all";
          return (
            <PressableScale
              key={f.key}
              onPress={() => toggle(f.key)}
              scaleTo={0.99}
              style={styles.folderRow}
              hoverStyle={{ backgroundColor: c.hover }}
            >
              <Ionicons name={f.icon as never} size={21} color={on ? c.accent : c.textMuted} />
              <Text style={{ flex: 1, marginLeft: 14, fontSize: 16, color: on ? c.text : c.textSecondary }}>{f.label}</Text>
              {locked ? (
                <Ionicons name="lock-closed" size={16} color={c.textMuted} />
              ) : (
                <View style={[styles.check, { borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accent : "transparent" }]}>
                  {on && <Ionicons name="checkmark" size={15} color="#fff" />}
                </View>
              )}
              {i < FOLDER_LABELS.length - 1 && <View style={[styles.sep, { backgroundColor: c.border }]} />}
            </PressableScale>
          );
        })}
      </Section>

      <Section
        title={`Пользовательские папки · ${customFolders.length} из ${limit}`}
        hint={premium ? "С AVYRON Premium можно создать до 30 папок." : "Без подписки — до 5 папок, с AVYRON Premium — до 30."}
      >
        {customFolders.map((f, i) => (
          <PressableScale
            key={f.id}
            onPress={() => { setEditingFolder(f); setEditorVisible(true); }}
            scaleTo={0.99}
            style={styles.folderRow}
            hoverStyle={{ backgroundColor: c.hover }}
          >
            <View style={[styles.customFolderIcon, { backgroundColor: f.color + "22" }]}>
              <Ionicons name={f.icon as never} size={18} color={f.color} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: c.text }}>{f.name}</Text>
              <Text style={{ fontSize: 13, color: c.textSecondary, marginTop: 2 }}>
                {f.chat_ids.length} чат{f.chat_ids.length === 1 ? "" : f.chat_ids.length < 5 ? "а" : "ов"}
              </Text>
            </View>
            <PressableScale onPress={() => handleDelete(f.id)} scaleTo={0.9}>
              <Ionicons name="trash-outline" size={19} color={c.danger} />
            </PressableScale>
            <Ionicons name="chevron-forward" size={18} color={c.textMuted} style={{ marginLeft: 10 }} />
            {i < customFolders.length - 1 && <View style={[styles.sep, { backgroundColor: c.border }]} />}
          </PressableScale>
        ))}
        {customFolders.length === 0 && (
          <Text style={{ color: c.textSecondary, fontSize: 14, padding: 16, textAlign: "center" }}>
            У вас пока нет пользовательских папок
          </Text>
        )}
        <PressableScale
          onPress={() => {
            if (customFolders.length >= limit) {
              showToast(premium ? `Максимум ${limit} папок` : `Больше ${limit} папок — в AVYRON Premium`, premium ? "alert-circle" : "star");
              return;
            }
            setEditingFolder(null);
            setEditorVisible(true);
          }}
          scaleTo={0.98}
          style={[styles.addFolderBtn, { borderColor: c.border, opacity: customFolders.length >= limit ? 0.6 : 1 }]}
          hoverStyle={{ backgroundColor: c.hover }}
        >
          <Ionicons name="add-circle" size={22} color={c.accent} />
          <Text style={{ color: c.accent, fontWeight: "700", fontSize: 15, marginLeft: 8 }}>Создать папку</Text>
        </PressableScale>
      </Section>

      <FolderEditorSheet
        visible={editorVisible}
        onClose={() => setEditorVisible(false)}
        folder={editingFolder}
      />
    </SettingsPage>
  );
};

// ───────────────────────────── Данные и память ──────────────────────────────

const formatBytes = (n: number) => {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
  return `${(n / 1048576).toFixed(1)} МБ`;
};

const StorageScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { messagesByChat, chats } = useChat();
  const { settings, update, reset } = useSettings();
  const { showToast } = useToast();
  const [used, setUsed] = useState<number | null>(null);

  const measure = async () => {
    try {
      if (Platform.OS === "web") {
        let total = 0;
        const ls = globalThis.localStorage;
        if (ls) {
          for (let i = 0; i < ls.length; i++) {
            const k = ls.key(i);
            if (k) total += k.length + (ls.getItem(k)?.length || 0);
          }
        }
        setUsed(total * 2); // UTF-16
      } else {
        const keys = await AsyncStorage.getAllKeys();
        const pairs = await AsyncStorage.multiGet(keys);
        setUsed(pairs.reduce((a, [k, v]) => a + k.length + (v?.length || 0), 0) * 2);
      }
    } catch {
      setUsed(null);
    }
  };

  useEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const messageCount = Object.values(messagesByChat).reduce((a, list) => a + list.length, 0);
  const mediaCount = Object.values(messagesByChat).reduce(
    (a, list) => a + list.reduce((b, m) => b + (m.attachments?.length || 0), 0),
    0
  );

  return (
    <SettingsPage title="Данные и память" subtitle="Что хранится на этом устройстве" onClose={onClose}>
      <Section title="На устройстве">
        <ActionRow icon="save-outline" color="#3B82F6" title="Занято памяти" value={used === null ? "—" : formatBytes(used)} chevron={false} />
        <ActionRow icon="chatbubbles-outline" color="#8B5CF6" title="Загружено сообщений" value={String(messageCount)} chevron={false} />
        <ActionRow icon="images-outline" color="#EC4899" title="Картинок в чатах" value={String(mediaCount)} chevron={false} />
        <ActionRow icon="albums-outline" color="#22C55E" title="Чатов" value={String(chats.length)} chevron={false} last />
      </Section>

      <Section title="Экономия трафика">
        <ToggleRow
          icon="cloud-download-outline"
          color="#F59E0B"
          title="Загружать картинки сразу"
          description="Выключите, чтобы экономить мобильный интернет"
          value={settings.autoLoadMedia}
          onChange={(v) => update("autoLoadMedia", v)}
          last
        />
      </Section>

      <Section
        title="Очистка"
        hint="Сообщения хранятся на сервере — после очистки они загрузятся заново. Из аккаунта вас не выкинет."
      >
        <ActionRow
          icon="trash-outline"
          color="#64748B"
          title="Очистить сохранённые настройки"
          description="Сбросит размер текста, папки и прочие настройки оформления"
          onPress={() => {
            reset();
            measure();
            showToast("Настройки сброшены", "refresh");
          }}
          chevron={false}
          last
        />
      </Section>
    </SettingsPage>
  );
};

// ─────────────────────────────── Устройства ─────────────────────────────────

const deviceName = () => {
  if (Platform.OS !== "web") return Platform.OS === "ios" ? "iPhone или iPad" : "Телефон на Android";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "Браузер";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
};

const DevicesScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { c } = useTheme();
  const { signOut } = useAuth();
  const { showToast } = useToast();
  const [lastSignIn, setLastSignIn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getUser().then(({ data }) => setLastSignIn(data.user?.last_sign_in_at || null)).catch(() => {});
  }, []);

  const signOutEverywhere = async () => {
    setBusy(true);
    try {
      if (isSupabaseConfigured) await supabase.auth.signOut({ scope: "global" });
      await signOut();
      showToast("Вы вышли на всех устройствах", "log-out");
    } catch (err: any) {
      showToast(err?.message || "Не получилось", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPage title="Устройства" subtitle="Где открыт ваш аккаунт" onClose={onClose}>
      <Section title="Это устройство">
        <View style={styles.device}>
          <View style={[styles.deviceIcon, { backgroundColor: c.accentSoft }]}>
            <Ionicons name={Platform.OS === "web" ? "laptop-outline" : "phone-portrait-outline"} size={24} color={c.accent} />
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{deviceName()}</Text>
            <Text style={{ color: c.online, fontSize: 13, marginTop: 2 }}>активно сейчас</Text>
            {!!lastSignIn && (
              <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>Вход: {formatCallTime(lastSignIn)}</Text>
            )}
          </View>
        </View>
      </Section>

      <Section
        title="Безопасность"
        hint="Список всех активных устройств Supabase не отдаёт приложению, поэтому показываем только текущее. Если боитесь, что кто-то вошёл в ваш аккаунт — выйдите везде и смените пароль."
      >
        <ActionRow
          icon="log-out-outline"
          title="Выйти на всех устройствах"
          description="Все сессии завершатся, войти придётся заново"
          onPress={signOutEverywhere}
          danger
          chevron={false}
          last
        />
      </Section>

      {busy && <ActivityIndicator style={{ marginTop: 20 }} color={c.accent} />}
    </SettingsPage>
  );
};

// ─────────────────────────────── Переключатель ──────────────────────────────

export const SettingsDetail: React.FC<{ section: SettingsSection | null; onClose: () => void }> = ({ section, onClose }) => {
  switch (section) {
    case "notifications":
      return <NotificationsScreen onClose={onClose} />;
    case "privacy":
      return <PrivacyScreen onClose={onClose} />;
    case "chats":
      return <ChatSettingsScreen onClose={onClose} />;
    case "folders":
      return <FoldersScreen onClose={onClose} />;
    case "storage":
      return <StorageScreen onClose={onClose} />;
    case "devices":
      return <DevicesScreen onClose={onClose} />;
    case "premium":
      return <PremiumScreen onClose={onClose} />;
    case "account":
      return <AccountScreen onClose={onClose} />;
    default:
      return null;
  }
};

const styles = StyleSheet.create({
  preview: { margin: 12, marginTop: 16, borderRadius: 18, padding: 14, gap: 8 },
  bubbleIn: { alignSelf: "flex-start", maxWidth: "85%", borderRadius: 16, borderBottomLeftRadius: 5, paddingHorizontal: 12, paddingVertical: 9 },
  swatches: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 10, paddingVertical: 12 },
  swatchWrap: { width: "20%", alignItems: "center", paddingVertical: 6 },
  swatch: { width: 46, height: 46, borderRadius: 23, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  bubbleOut: { alignSelf: "flex-end", maxWidth: "85%", borderRadius: 16, borderBottomRightRadius: 5, paddingHorizontal: 12, paddingVertical: 9 },
  folderRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  sep: { position: "absolute", left: 50, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  device: { flexDirection: "row", alignItems: "center", padding: 14 },
  deviceIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  customFolderIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  addFolderBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
});
