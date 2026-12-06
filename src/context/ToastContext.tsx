import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeContext";
import { easeOut, ND } from "../lib/anim";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface ToastContextType {
  showToast: (text: string, icon?: IconName) => void;
}

const ToastContext = createContext<ToastContextType>({ showToast: () => {} });

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ text: string; icon: IconName } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (text: string, icon: IconName = "information-circle") => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ text, icon });
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: ND, damping: 16, stiffness: 220, mass: 0.8 }).start();
      timer.current = setTimeout(() => {
        Animated.timing(anim, { toValue: 0, duration: 220, easing: easeOut, useNativeDriver: ND }).start(() =>
          setToast(null)
        );
      }, 2200);
    },
    [anim]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center" }]}>
          <Animated.View
            style={[
              styles.toast,
              {
                top: insets.top + 12,
                backgroundColor: c.isDark ? "rgba(30,41,64,0.96)" : "rgba(15,23,42,0.92)",
                opacity: anim,
                transform: [
                  { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
                  { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
                ],
              },
            ]}
          >
            <Ionicons name={toast.icon} size={18} color="#fff" />
            <Text style={styles.text} numberOfLines={2}>
              {toast.text}
            </Text>
          </Animated.View>
        </View>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 16,
    maxWidth: 420,
    marginHorizontal: 16,
    boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
  },
  text: { color: "#fff", fontSize: 14, fontWeight: "500", flexShrink: 1 },
});
