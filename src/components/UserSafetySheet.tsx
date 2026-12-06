import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { useChat } from "../context/ChatContext";
import { useTheme } from "../theme/ThemeContext";
import { Profile } from "../types";

interface Props {
  /** о ком речь; null — окно закрыто */
  profile: Profile | null;
  onClose: () => void;
  /** открыть окно жалобы на этого человека */
  onReport: (p: Profile) => void;
}

/** Действия с другим человеком: заблокировать или разблокировать, пожаловаться. */
export const UserSafetySheet: React.FC<Props> = ({ profile, onClose, onReport }) => {
  const { c } = useTheme();
  const { blockedIds, blockUser, unblockUser } = useChat();
  const [shown, setShown] = React.useState<Profile | null>(profile);
  React.useEffect(() => {
    if (profile) setShown(profile);
  }, [profile]);

  const p = shown;
  const blocked = !!p && blockedIds.has(p.id);

  return (
    <BottomSheet visible={!!profile} onClose={onClose} heightRatio={0.46} compact scroll>
      {p && (
        <View style={styles.body}>
          <Avatar url={p.avatar_url} name={p.display_name} size={64} />
          <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
            {p.display_name}
          </Text>
          <Text style={{ color: c.textSecondary, fontSize: 14 }}>@{p.username}</Text>

          <PressableScale
            onPress={async () => {
              onClose();
              if (blocked) await unblockUser(p.id);
              else await blockUser(p);
            }}
            scaleTo={0.97}
            style={[styles.btn, { backgroundColor: c.pressed }]}
            accessibilityLabel={blocked ? "Разблокировать" : "Заблокировать"}
          >
            <Ionicons name={blocked ? "lock-open-outline" : "hand-left-outline"} size={20} color={blocked ? c.accent : c.danger} />
            <Text style={[styles.btnText, { color: blocked ? c.accent : c.danger }]}>{blocked ? "Разблокировать" : "Заблокировать"}</Text>
          </PressableScale>
          <PressableScale
            onPress={() => {
              onClose();
              onReport(p);
            }}
            scaleTo={0.97}
            style={[styles.btn, { backgroundColor: c.pressed }]}
            accessibilityLabel="Пожаловаться"
          >
            <Ionicons name="flag-outline" size={20} color={c.danger} />
            <Text style={[styles.btnText, { color: c.danger }]}>Пожаловаться</Text>
          </PressableScale>
          <PressableScale onPress={onClose} scaleTo={0.97} style={styles.btn} accessibilityLabel="Отмена">
            <Text style={[styles.btnText, { color: c.textSecondary }]}>Отмена</Text>
          </PressableScale>
        </View>
      )}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { padding: 20, alignItems: "center", gap: 6 },
  name: { fontSize: 18, fontWeight: "800", marginTop: 6 },
  btn: { alignSelf: "stretch", height: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 6 },
  btnText: { fontSize: 15.5, fontWeight: "700" },
});
