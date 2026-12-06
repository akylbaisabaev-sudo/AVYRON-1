import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { hapticTap } from "../lib/haptics";

interface Props {
  att: Attachment;
  isMine: boolean;
  myId?: string;
  /** открыть личный чат с этим человеком */
  onWrite?: (att: Attachment) => void;
}

/** Контакт в сообщении: аватарка, имя, @username или телефон и кнопка «Написать». */
export const ContactCard: React.FC<Props> = ({ att, isMine, myId, onWrite }) => {
  const { c } = useTheme();
  const sub = isMine ? "rgba(255,255,255,0.78)" : c.textSecondary;
  const line = att.username ? `@${att.username}` : att.phone || "Контакт AVYRON";
  const canWrite = !!att.user_id && att.user_id !== myId && !!onWrite;
  return (
    <View style={[styles.card, { backgroundColor: isMine ? "rgba(255,255,255,0.12)" : c.surfaceAlt }]}>
      <View style={styles.row}>
        <Avatar url={att.avatar_url} name={att.name || "Контакт"} size={46} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.name, { color: isMine ? "#fff" : c.text }]} numberOfLines={1}>
            {att.name || "Контакт"}
          </Text>
          <Text style={{ color: sub, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>
            {line}
          </Text>
          {!!att.phone && !!att.username && (
            <Text style={{ color: sub, fontSize: 12.5 }} numberOfLines={1}>
              {att.phone}
            </Text>
          )}
        </View>
      </View>
      {canWrite && (
        <PressableScale
          onPress={() => {
            hapticTap();
            onWrite!(att);
          }}
          scaleTo={0.97}
          accessibilityLabel={`Написать ${att.name || ""}`}
          style={[styles.btn, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : c.accentSoft }]}
        >
          <Text style={{ color: isMine ? "#fff" : c.accent, fontWeight: "700", fontSize: 14 }}>Написать</Text>
        </PressableScale>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 10, minWidth: 230, maxWidth: 280, marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  name: { fontSize: 15, fontWeight: "700" },
  btn: { marginTop: 10, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
