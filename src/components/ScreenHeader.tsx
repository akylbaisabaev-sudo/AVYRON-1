import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeContext";
import { FONT_DISPLAY } from "../lib/anim";

interface Props {
  title: string;
  right?: React.ReactNode;
  showLogo?: boolean;
  children?: React.ReactNode;
}

export const ScreenHeader: React.FC<Props> = ({ title, right, showLogo, children }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={styles.row}>
        <View style={styles.left}>
          {showLogo && <Image source={require("../../assets/logo-small.png")} style={styles.logo} />}
          <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        </View>
        <View style={styles.right}>{right}</View>
      </View>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 16, paddingRight: 8 },
  left: { flexDirection: "row", alignItems: "center", flex: 1 },
  logo: { width: 34, height: 34, borderRadius: 11, marginRight: 11 },
  title: { fontSize: 21, fontFamily: FONT_DISPLAY, fontWeight: "700", letterSpacing: -0.2 },
  right: { flexDirection: "row", alignItems: "center" },
});
