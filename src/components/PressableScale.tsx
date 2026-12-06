import React, { useRef, useState } from "react";
import { Animated, Pressable, PressableProps, StyleProp, ViewStyle } from "react-native";
import { ND } from "../lib/anim";
import { hideTip, showTipSoon } from "../lib/tooltip";

interface Props extends Omit<PressableProps, "style" | "children"> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** style for the outer Pressable (e.g. flex: 1) */
  containerStyle?: StyleProp<ViewStyle>;
  hoverStyle?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  /** подсказка при наведении мыши (после небольшой паузы) */
  tooltip?: string;
  /** сочетание клавиш, которое покажем в подсказке, например "mod+f" */
  tooltipShortcut?: string;
}

/** Pressable with a springy scale + hover state (hover works on web). */
export const PressableScale: React.FC<Props> = ({
  children,
  style,
  containerStyle,
  hoverStyle,
  pressedStyle,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  tooltip,
  tooltipShortcut,
  ...rest
}) => {
  const scale = useRef(new Animated.Value(1)).current;
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: ND, speed: 40, bounciness: v === 1 ? 8 : 0 }).start();

  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={(e) => {
        setPressed(true);
        if (tooltip) hideTip();
        to(scaleTo);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        to(1);
        onPressOut?.(e);
      }}
      onHoverIn={(e) => {
        setHovered(true);
        if (tooltip) showTipSoon(e, tooltip, tooltipShortcut);
        onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        setHovered(false);
        if (tooltip) hideTip();
        onHoverOut?.(e);
      }}
    >
      <Animated.View style={[style, hovered && hoverStyle, pressed && pressedStyle, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
};
