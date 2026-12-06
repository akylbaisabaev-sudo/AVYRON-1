import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BottomSheet } from "./BottomSheet";
import { IconButton } from "./IconButton";
import { WallpaperEditor } from "./WallpaperEditor";
import { useTheme } from "../theme/ThemeContext";

/** Шторка «Фон чата»: chatId = null — общие обои, иначе только для одного чата. */
export const WallpaperSheet: React.FC<{ visible: boolean; chatId: string | null; onClose: () => void }> = ({ visible, chatId, onClose }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.92}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: "700" }}>{chatId ? "Фон этого чата" : "Фон чатов по умолчанию"}</Text>
          <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
            {chatId ? "Только для этой переписки" : "Для всех чатов, где не выбран свой фон"}
          </Text>
        </View>
        <IconButton name="close" size={22} color={c.textSecondary} onPress={onClose} accessibilityLabel="Закрыть" />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <WallpaperEditor chatId={chatId} />
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
});
