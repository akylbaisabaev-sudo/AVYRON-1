import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, BackHandler, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "./theme/ThemeContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ChatProvider, useChat } from "./context/ChatContext";
import { ToastProvider, useToast } from "./context/ToastContext";
import { SettingsProvider, useLite, useSettings } from "./context/SettingsContext";
import { CallProvider, useCall } from "./context/CallContext";
import { AuthScreen } from "./screens/AuthScreen";
import { ProfileSetupScreen } from "./screens/ProfileSetupScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { ChatDetailScreen } from "./screens/ChatDetailScreen";
import { ChatInfoScreen } from "./screens/ChatInfoScreen";
import { NewChatModal } from "./screens/NewChatModal";
import { AdminScreen } from "./screens/AdminScreen";
import { CallScreen } from "./screens/CallScreen";
import { BlockedScreen } from "./screens/BlockedScreen";
import { SettingsDetail, SettingsSection } from "./screens/SettingsScreens";
import { EmptyChatPane } from "./screens/EmptyChatPane";
import { SlideOver } from "./components/SlideOver";
import { StoryViewer } from "./components/StoryViewer";
import { TabKey } from "./components/BottomTabBar";
import { Chat, hasPremium, Profile, Story } from "./types";
import { ND, WIDE_BREAKPOINT, easeOut } from "./lib/anim";
import { bootReady } from "./lib/boot";
import { TooltipHost } from "./components/TooltipHost";
import { useHotkey, useUiEvent, emitUi } from "./lib/hotkeys";
import { onPushOpen } from "./lib/push";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { IosInstallHint } from "./components/IosInstallHint";
import { installIosViewportFix } from "./lib/iosViewport";
import { useTourneyHeartbeat } from "./lib/tourneyHeartbeat";
import { gameMeta } from "./lib/games";

const WebGlobalStyles: React.FC = () => {
  const { c } = useTheme();
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const id = "nova-global-css";
    let el = document.getElementById(id) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = `
      * { -webkit-tap-highlight-color: transparent; }
      html, body, #root { height: 100%; overscroll-behavior: none; }
      html { touch-action: manipulation; -webkit-text-size-adjust: 100%; }
      @supports (-webkit-touch-callout: none) { input, textarea, select { font-size: 16px !important; } }
      html.nova-ios { height: var(--nova-vh, 100%); }
      html.nova-ios body { position: fixed; left: 0; right: 0; top: var(--nova-vtop, 0px); height: var(--nova-vh, 100%); overflow: hidden; }
      html.nova-ios #root { height: 100%; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
      input, textarea { outline: none !important; }
      textarea { resize: none; }
      ::-webkit-scrollbar { width: 8px; height: 8px; }
      ::-webkit-scrollbar-thumb { background: ${c.isDark ? "rgba(148,163,184,0.25)" : "rgba(15,23,42,0.18)"}; border-radius: 8px; }
      ::-webkit-scrollbar-thumb:hover { background: ${c.isDark ? "rgba(148,163,184,0.4)" : "rgba(15,23,42,0.3)"}; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::selection { background: rgba(124,92,255,0.35); }
      body { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
      [role="button"], [role="tab"], a { transition: background-color .18s ease, opacity .18s ease; }
      [role="button"]:focus-visible, [role="tab"]:focus-visible, [role="switch"]:focus-visible, [role="slider"]:focus-visible, a:focus-visible, [tabindex="0"]:focus-visible {
        outline: 2px solid ${c.accent} !important; outline-offset: 2px; border-radius: 10px;
      }
      @keyframes nova-tip-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: translateY(0); } }
      @media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
      @keyframes nova-pulse-ring { 0% { transform: scale(1); opacity: .55; } 100% { transform: scale(2.1); opacity: 0; } }
      @keyframes nova-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
    `;
  }, [c]);
  // айфон: страница подстраивается под клавиатуру
  useEffect(() => installIosViewportFix(), []);
  return null;
};

const MainNavigator: React.FC = () => {
  const { c } = useTheme();
  const { user, isBooting, ban } = useAuth();
  const { activeChat, setActiveChat, createDirectChat, markStorySeen, refreshStories, openChatById } = useChat();
  const { settings: appSettings } = useSettings();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;

  const [tab, setTab] = useState<TabKey>("chats");
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [story, setStory] = useState<Story | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const { startCall, call } = useCall();
  const { showToast } = useToast();
  // соревнование: сверяем сроки и просим выбрать другую игру, если выбранная отменена
  useTourneyHeartbeat(user?.id, (kind) => showToast(`Игра «${gameMeta(kind).title}» в соревновании не состоится. Выберите другую в разделе «Играть» → «Рейтинг»`, "trophy"));
  const lastChat = useRef<Chat | null>(null);
  if (activeChat) lastChat.current = activeChat;
  /** насколько открыт чат (0→1): список под ним уезжает влево вместе с ним */
  const chatProgress = useRef(new Animated.Value(0)).current;
  const lastSection = useRef<SettingsSection | null>(null);
  if (settingsSection) lastSection.current = settingsSection;

  // вход проверен — можно убирать заставку страницы
  useEffect(() => {
    if (!isBooting) bootReady("auth");
  }, [isBooting]);

  // fade between auth and app
  const authFade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    authFade.setValue(0);
    Animated.timing(authFade, { toValue: 1, duration: 450, easing: easeOut, useNativeDriver: ND }).start();
  }, [!!user, authFade]);

  useEffect(() => {
    if (!activeChat) setInfoOpen(false);
  }, [activeChat]);

  // Нажали на уведомление о сообщении — открываем этот чат (на телефоне; в браузере это не используется)
  const openChatRef = useRef(openChatById);
  openChatRef.current = openChatById;
  useEffect(() => {
    if (!user) return;
    return onPushOpen((chatId) => {
      setTab("chats");
      setSettingsSection(null);
      setAdminOpen(false);
      setNewChatOpen(false);
      openChatRef.current(chatId).catch(() => {});
    });
  }, [user?.id]);

  // Android hardware back
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (call) return true; // во время звонка назад не выходит
      if (settingsSection) return setSettingsSection(null), true;
      if (adminOpen) return setAdminOpen(false), true;
      if (story) return setStory(null), true;
      if (newChatOpen) return setNewChatOpen(false), true;
      if (infoOpen) return setInfoOpen(false), true;
      if (activeChat) return setActiveChat(null), true;
      if (tab !== "chats") return setTab("chats"), true;
      return false;
    });
    return () => sub.remove();
  }, [call, story, newChatOpen, infoOpen, adminOpen, settingsSection, activeChat, tab, setActiveChat]);

  // «Нужен Premium» из любого места приложения (например, «Голос в текст» без подписки)
  useUiEvent("openPremium", () => setSettingsSection("premium"));
  // Ctrl+K — быстрый поиск: возвращаемся к списку чатов и ставим курсор в строку поиска
  useHotkey("mod+k", () => {
    if (!user || ban?.blocked || user.setup_done === false || call) return false;
    setTab("chats");
    setNewChatOpen(false);
    setInfoOpen(false);
    setSettingsSection(null);
    setAdminOpen(false);
    if (!wide && activeChat) setActiveChat(null);
    setTimeout(() => emitUi("focusSearch"), 80);
  });

  if (isBooting) return <BootScreen />;

  if (!user) {
    return (
      <Animated.View style={{ flex: 1, opacity: authFade }}>
        <AuthScreen />
      </Animated.View>
    );
  }

  if (ban?.blocked) {
    return (
      <Animated.View style={{ flex: 1, opacity: authFade }}>
        <BlockedScreen />
      </Animated.View>
    );
  }

  if (user.setup_done === false) {
    return (
      <Animated.View style={{ flex: 1, opacity: authFade }}>
        <ProfileSetupScreen />
      </Animated.View>
    );
  }

  const openChat = (chat: Chat) => {
    setInfoOpen(false);
    setActiveChat(chat);
  };
  const openContact = async (p: Profile) => {
    setNewChatOpen(false);
    setTab("chats");
    setInfoOpen(false);
    await createDirectChat(p);
  };
  const callFromChat = (chat: Chat, video: boolean) => {
    if (chat.type === "direct" && chat.other_user) {
      startCall(chat.other_user, video ? "video" : "audio");
    } else {
      showToast("Звонить можно только в личных чатах", "information-circle");
    }
  };

  const home = (
    <HomeScreen
      tab={tab}
      onTabChange={setTab}
      selectedChatId={wide ? activeChat?.id : null}
      onOpenChat={openChat}
      onOpenContact={openContact}
      onOpenNewChat={() => setNewChatOpen(true)}
      onOpenStory={(s) => {
        if (s.isMine) {
          // у своей истории подтягиваем свежий список просмотров перед показом
          refreshStories()
            .then((list) => setStory(list.find((x) => x.id === s.id) ?? s))
            .catch(() => setStory(s));
        } else {
          setStory(s);
        }
        // анонимный просмотр (Premium): чужую историю не отмечаем просмотренной — автор не увидит вас
        if (s.isMine || !(appSettings.storiesIncognito && hasPremium(user))) markStorySeen(s.id);
      }}
      onCall={(log, video) => startCall(log.user, video ? "video" : "audio")}
      onOpenAdmin={() => setAdminOpen(true)}
      onOpenSettings={setSettingsSection}
    />
  );

  const chatView = (chat: Chat) => (
    <ChatDetailScreen
      key={chat.id}
      chat={chat}
      showBack={!wide}
      onBack={() => setActiveChat(null)}
      onOpenInfo={() => setInfoOpen(true)}
      onCall={(video) => callFromChat(chat, video)}
    />
  );

  const infoView = (chat: Chat) => (
    <ChatInfoScreen chat={chat} onClose={() => setInfoOpen(false)} onCall={(video) => callFromChat(chat, video)} />
  );

  return (
    <Animated.View style={{ flex: 1, opacity: authFade, backgroundColor: c.bg }}>
      {wide ? (
        <View style={styles.split}>
          <View style={[styles.sidebar, { borderRightColor: c.border }]}>{home}</View>
          <View style={styles.pane}>
            {activeChat ? chatView(activeChat) : <EmptyChatPane />}
            <SlideOver visible={infoOpen && !!activeChat} onRequestClose={() => setInfoOpen(false)} swipeBack={false}>
              {lastChat.current ? infoView(lastChat.current) : null}
            </SlideOver>
          </View>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <Animated.View
            style={{
              flex: 1,
              transform: [
                { translateX: chatProgress.interpolate({ inputRange: [0, 1], outputRange: [0, -width * 0.28] }) },
                { scale: chatProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) },
              ],
            }}
          >
            {home}
          </Animated.View>
          <SlideOver visible={!!activeChat} onRequestClose={() => setActiveChat(null)} driver={chatProgress}>
            {lastChat.current ? chatView(lastChat.current) : null}
          </SlideOver>
          <SlideOver visible={infoOpen && !!activeChat} onRequestClose={() => setInfoOpen(false)}>
            {lastChat.current ? infoView(lastChat.current) : null}
          </SlideOver>
        </View>
      )}

      <SlideOver visible={adminOpen} onRequestClose={() => setAdminOpen(false)}>
        <AdminScreen onClose={() => setAdminOpen(false)} />
      </SlideOver>

      <NewChatModal visible={newChatOpen} onClose={() => setNewChatOpen(false)} onSelectContact={openContact} />
      <SlideOver visible={!!settingsSection} onRequestClose={() => setSettingsSection(null)}>
        <SettingsDetail section={lastSection.current} onClose={() => setSettingsSection(null)} />
      </SlideOver>

      <StoryViewer story={story} onClose={() => setStory(null)} />
      <CallScreen />
    </Animated.View>
  );
};

/** Пока проверяется сохранённая сессия — логотип вместо пустого экрана. */
const BootScreen: React.FC = () => {
  const { c } = useTheme();
  const pulse = useRef(new Animated.Value(0)).current;
  const lite = useLite();
  useEffect(() => {
    if (lite) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: ND }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, lite]);
  return (
    <View style={[styles.boot, { backgroundColor: c.bg }]}>
      <Animated.Image
        source={require("../assets/logo-small.png")}
        style={[
          styles.bootLogo,
          {
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.03] }) }],
          },
        ]}
      />
      <ActivityIndicator color={c.accent} style={{ marginTop: 28 }} />
    </View>
  );
};

const ThemedRoot: React.FC = () => {
  const { c } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: c.bg }]}>
      <StatusBar style={c.isDark ? "light" : "dark"} />
      <WebGlobalStyles />
      <TooltipHost />
      <IosInstallHint />
      <ToastProvider>
        <AuthProvider>
          <ChatProvider>
            <CallProvider>
              <MainNavigator />
            </CallProvider>
          </ChatProvider>
        </AuthProvider>
      </ToastProvider>
    </View>
  );
};

export default function App() {
  // Шрифт заголовков. Заставка страницы держится, пока он не загрузится (см. build-web.js), поэтому смены шрифта на глазах нет.
  const [fontsLoaded, fontError] = useFonts({ Unbounded: require("../assets/fonts/Unbounded-Bold.ttf") });
  useEffect(() => {
    if (fontsLoaded || fontError) bootReady("fonts");
  }, [fontsLoaded, fontError]);
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <SettingsProvider>
            <ThemedRoot />
          </SettingsProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  split: { flex: 1, flexDirection: "row" },
  sidebar: { width: 400, borderRightWidth: StyleSheet.hairlineWidth },
  boot: { flex: 1, alignItems: "center", justifyContent: "center" },
  bootLogo: { width: 110, height: 110, borderRadius: 28 },
  pane: { flex: 1, overflow: "hidden" },
});
