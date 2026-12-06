import React, { useRef, useState } from "react";
import { Animated, Pressable, StyleProp, StyleSheet, TextInput, View, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { ND } from "../lib/anim";

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
  /** чтобы снаружи (Ctrl+K) можно было поставить курсор в поле */
  inputRef?: React.Ref<TextInput>;
}

export const SearchBar: React.FC<SearchBarProps> = ({ value, onChangeText, placeholder = "Поиск", style, inputRef }) => {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const clear = useRef(new Animated.Value(value ? 1 : 0)).current;

  React.useEffect(() => {
    Animated.spring(clear, { toValue: value ? 1 : 0, useNativeDriver: ND, bounciness: 10 }).start();
  }, [value, clear]);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: c.surfaceAlt, borderColor: focused ? c.accent : "transparent" },
        style,
      ]}
    >
      <Ionicons name="search" size={18} color={focused ? c.accent : c.textSecondary} style={styles.icon} />
      <TextInput
        ref={inputRef}
        style={[styles.input, { color: c.text }, { outlineStyle: "none" } as object]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        returnKeyType="search"
      />
      <Animated.View style={{ opacity: clear, transform: [{ scale: clear }] }} pointerEvents={value ? "auto" : "none"}>
        <Pressable onPress={() => onChangeText("")} hitSlop={10} style={styles.clearBtn} accessibilityLabel="Очистить">
          <Ionicons name="close-circle" size={18} color={c.textSecondary} />
        </Pressable>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
    borderWidth: 1.5,
  },
  icon: { marginRight: 8 },
  input: { flex: 1, fontSize: 15.5, paddingVertical: 0, height: "100%" },
  clearBtn: { padding: 2 },
});
