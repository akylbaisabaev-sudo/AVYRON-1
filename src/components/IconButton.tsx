import React from "react";
import { StyleProp, StyleSheet, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface Props {
  name: IconName;
  onPress?: () => void;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  box?: number;
  accessibilityLabel?: string;
  /** сочетание клавиш для подсказки, например "mod+f" */
  shortcut?: string;
  /** подсказка; по умолчанию берётся из accessibilityLabel, false — без подсказки */
  tooltip?: string | false;
  disabled?: boolean;
}

export const IconButton: React.FC<Props> = ({ name, onPress, size = 22, color, style, box = 40, accessibilityLabel, shortcut, tooltip, disabled }) => {
  const { c } = useTheme();
  return (
    <PressableScale
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      scaleTo={0.88}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      tooltip={disabled || tooltip === false ? undefined : tooltip || accessibilityLabel}
      tooltipShortcut={shortcut}
      hitSlop={6}
      style={[styles.btn, { width: box, height: box, borderRadius: box / 2 }, disabled && { opacity: 0.38 }, style]}
      hoverStyle={disabled ? undefined : { backgroundColor: c.hover }}
      pressedStyle={disabled ? undefined : { backgroundColor: c.pressed }}
    >
      <Ionicons name={name} size={size} color={color || c.text} />
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  btn: { alignItems: "center", justifyContent: "center" },
});
