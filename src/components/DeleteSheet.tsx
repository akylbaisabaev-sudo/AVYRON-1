import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { DeleteScope } from "../context/ChatContext";
import { radius } from "../theme/tokens";

interface Props {
  visible: boolean;
  /** сколько сообщений удаляем */
  count: number;
  /** можно ли удалить у всех: только если все выбранные — мои */
  canDeleteForAll: boolean;
  onDelete: (scope: DeleteScope) => void;
  onClose: () => void;
}

const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "сообщение" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "сообщения" : "сообщений");

/** Подтверждение удаления: показывает, кто потеряет сообщение, и предупреждает, что это необратимо. */
export const DeleteSheet: React.FC<Props> = ({ visible, count, canDeleteForAll, onDelete, onClose }) => {
  const { c } = useTheme();
  const title = count === 1 ? "Удалить сообщение?" : `Удалить ${count} ${plural(count)}?`;
  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.42} compact scroll>
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: "rgba(239,68,68,0.14)" }]}>
          <Ionicons name="trash-outline" size={24} color={c.danger} />
        </View>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        <Text style={[styles.text, { color: c.textSecondary }]}>
          {canDeleteForAll
            ? "«Удалить у всех» уберёт сообщение у всех участников чата, это нельзя отменить. «Удалить у меня» скроет его только у вас."
            : "Сообщение исчезнет только у вас. Остальные участники продолжат его видеть."}
        </Text>
        {canDeleteForAll && (
          <PressableScale onPress={() => onDelete("all")} scaleTo={0.97} style={[styles.btn, { backgroundColor: c.danger }]} accessibilityLabel="Удалить у всех">
            <Text style={styles.btnDanger}>Удалить у всех</Text>
          </PressableScale>
        )}
        <PressableScale
          onPress={() => onDelete("me")}
          scaleTo={0.97}
          style={[styles.btn, canDeleteForAll ? { backgroundColor: c.pressed } : { backgroundColor: c.danger }]}
          accessibilityLabel="Удалить у меня"
        >
          <Text style={canDeleteForAll ? [styles.btnText, { color: c.danger }] : styles.btnDanger}>Удалить у меня</Text>
        </PressableScale>
        <PressableScale onPress={onClose} scaleTo={0.97} style={[styles.btn, { backgroundColor: "transparent" }]} accessibilityLabel="Отмена">
          <Text style={[styles.btnText, { color: c.textSecondary }]}>Отмена</Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: { padding: 20, alignItems: "center", gap: 10 },
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  title: { fontSize: 18, fontWeight: "800" },
  text: { fontSize: 14, lineHeight: 20, textAlign: "center", marginBottom: 6 },
  btn: { alignSelf: "stretch", height: 46, borderRadius: radius.input, alignItems: "center", justifyContent: "center" },
  btnDanger: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
  btnText: { fontSize: 15.5, fontWeight: "700" },
});
