import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { hasPremium, Profile, Story } from "../types";

interface Props {
  me: Profile | null;
  stories: Story[];
  onOpen: (story: Story) => void;
  onAddMine: () => void;
}

export const StoriesRow: React.FC<Props> = ({ me, stories, onOpen, onAddMine }) => {
  const { c } = useTheme();
  // непросмотренные вперёд; среди равных — истории владельцев Premium (приоритет)
  const sorted = [...stories].sort(
    (a, b) => Number(a.seen) - Number(b.seen) || Number(hasPremium(b.user)) - Number(hasPremium(a.user))
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      <PressableScale onPress={onAddMine} style={styles.item} scaleTo={0.92}>
        <View>
          <Avatar url={me?.avatar_url} name={me?.display_name || "Я"} size={60} />
          <View style={[styles.plus, { backgroundColor: c.accent, borderColor: c.surface }]}>
            <Ionicons name="add" size={14} color="#fff" />
          </View>
        </View>
        <Text style={[styles.name, { color: c.textSecondary }]} numberOfLines={1}>
          Моя история
        </Text>
      </PressableScale>
      {sorted.map((s) => (
        <PressableScale key={s.id} onPress={() => onOpen(s)} style={styles.item} scaleTo={0.92}>
          <Avatar url={s.user.avatar_url} name={s.user.display_name} size={60} ring={s.seen ? "seen" : "story"} />
          <Text style={[styles.name, { color: s.seen ? c.textMuted : c.text }]} numberOfLines={1}>
            {s.user.display_name.split(" ")[0]}
          </Text>
        </PressableScale>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  row: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4, gap: 4 },
  item: { width: 72, alignItems: "center" },
  name: { fontSize: 12, marginTop: 6, fontWeight: "500", maxWidth: 70 },
  plus: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
