import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { BottomTabBar, TabKey } from "../components/BottomTabBar";
import { Aurora } from "../components/Aurora";
import { useChat } from "../context/ChatContext";
import { useCall } from "../context/CallContext";
import { useTheme } from "../theme/ThemeContext";
import { ND, SPRING } from "../lib/anim";

const ORDER: TabKey[] = ["chats", "calls", "contacts", "settings"];
import { CallLog, Chat, Profile, Story } from "../types";
import { ChatsListScreen } from "./ChatsListScreen";
import { CallsScreen } from "./CallsScreen";
import { ContactsScreen } from "./ContactsScreen";
import { ProfileScreen } from "./ProfileScreen";
import { SettingsSection } from "./SettingsScreens";

interface Props {
  tab: TabKey;
  onTabChange: (t: TabKey) => void;
  selectedChatId?: string | null;
  onOpenChat: (chat: Chat) => void;
  onOpenContact: (p: Profile) => void;
  onOpenNewChat: () => void;
  onOpenStory: (s: Story) => void;
  onCall: (log: CallLog, video: boolean) => void;
  onOpenAdmin: () => void;
  onOpenSettings: (s: SettingsSection) => void;
}

/** Вкладки: содержимое въезжает с той стороны, куда человек переключился. */
export const HomeScreen: React.FC<Props> = ({
  tab,
  onTabChange,
  selectedChatId,
  onOpenChat,
  onOpenContact,
  onOpenNewChat,
  onOpenStory,
  onCall,
  onOpenAdmin,
  onOpenSettings,
}) => {
  const { c } = useTheme();
  const { chats } = useChat();
  const { missedUnseen } = useCall();
  const a = useRef(new Animated.Value(1)).current;
  const prev = useRef(tab);
  const dir = useRef(1);

  if (prev.current !== tab) {
    dir.current = ORDER.indexOf(tab) > ORDER.indexOf(prev.current) ? 1 : -1;
    prev.current = tab;
  }

  useEffect(() => {
    a.setValue(0);
    Animated.spring(a, { toValue: 1, useNativeDriver: ND, ...SPRING.gentle }).start();
  }, [tab, a]);

  const unreadChats = chats.filter((x) => x.unread_count > 0 && !x.is_muted).length;

  return (
    <View style={[styles.root, { backgroundColor: c.surface }]}>
      <Aurora intensity={0.8} base={c.surface} />
      <Animated.View
        style={{
          flex: 1,
          opacity: a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [28 * dir.current, 0] }) },
            { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
          ],
        }}
      >
        {tab === "chats" && (
          <ChatsListScreen selectedChatId={selectedChatId} onOpenChat={onOpenChat} onOpenNewChat={onOpenNewChat} onOpenStory={onOpenStory} />
        )}
        {tab === "calls" && <CallsScreen onCall={onCall} />}
        {tab === "contacts" && <ContactsScreen onOpenContact={onOpenContact} />}
        {tab === "settings" && <ProfileScreen onOpenAdmin={onOpenAdmin} onOpenSettings={onOpenSettings} />}
      </Animated.View>
      <BottomTabBar active={tab} onChange={onTabChange} badges={{ chats: unreadChats, calls: missedUnseen }} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
});
