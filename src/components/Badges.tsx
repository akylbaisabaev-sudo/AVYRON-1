import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { activeEmojiStatus, hasPremium, PremiumTier, Profile } from "../types";
import { EmojiStatusIcon } from "./EmojiStatus";
import { ND, easeInOut } from "../lib/anim";
import { useLite } from "../context/SettingsContext";

/** Галочка проверенного аккаунта — как в Telegram. */
export const VerifiedBadge: React.FC<{ size?: number; style?: any }> = ({ size = 15, style }) => {
  const { c } = useTheme();
  return <Ionicons name="checkmark-circle" size={size} color={c.accent} style={[{ marginLeft: 4 }, style]} />;
};

export const tierColors = (tier?: PremiumTier | null): readonly [string, string] =>
  tier === "pro" ? ["#22D3EE", "#8B5CF6"] : ["#FBBF24", "#F59E0B"];

/** Значок подписки: камень с мягким переливом. */
export const PremiumBadge: React.FC<{ tier?: PremiumTier | null; size?: number; animated?: boolean; style?: any }> = ({
  tier,
  size = 15,
  animated = true,
  style,
}) => {
  const shine = useRef(new Animated.Value(0)).current;
  const lite = useLite();
  animated = animated && !lite;

  useEffect(() => {
    if (!animated) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shine, { toValue: 1, duration: 1600, easing: easeInOut, useNativeDriver: ND }),
        Animated.timing(shine, { toValue: 0, duration: 1600, easing: easeInOut, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [animated, shine]);

  const [from] = tierColors(tier);
  return (
    <Animated.View
      style={[
        { marginLeft: 4 },
        animated && {
          opacity: shine.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }),
          transform: [{ scale: shine.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.06] }) }],
        },
        style,
      ]}
    >
      <Ionicons name={tier === "pro" ? "diamond" : "diamond-outline"} size={size} color={from} />
    </Animated.View>
  );
};

/** Галочка + подписка рядом с именем. */
export const ProfileBadges: React.FC<{ profile?: Profile | null; size?: number; animated?: boolean }> = ({
  profile,
  size = 15,
  animated = true,
}) => {
  if (!profile) return null;
  const premium = hasPremium(profile);
  if (!profile.is_verified && !premium) return null;
  const status = activeEmojiStatus(profile);
  return (
    <>
      {profile.is_verified && <VerifiedBadge size={size} />}
      {/* эмодзи-статус занимает место значка подписки — как в Telegram */}
      {premium && (status ? <EmojiStatusIcon emoji={status} size={size + 1} animated={animated} /> : <PremiumBadge tier={profile.premium_tier} size={size} animated={animated} />)}
    </>
  );
};

/** Крупная плашка тарифа — для профиля и админки. */
export const TierPill: React.FC<{ tier?: PremiumTier | null; label?: string }> = ({ tier, label }) => (
  <LinearGradient colors={tierColors(tier)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.pill}>
    <Ionicons name={tier === "pro" ? "diamond-outline" : "diamond"} size={13} color="#fff" />
    <Text style={styles.pillText}>{label || (tier === "pro" ? "AVYRON Pro" : "AVYRON Premium")}</Text>
  </LinearGradient>
);

/** Метка роли в админке. */
export const RolePill: React.FC<{ role?: string }> = ({ role }) => {
  const { c } = useTheme();
  if (role !== "admin" && role !== "owner") return null;
  const owner = role === "owner";
  return (
    <View style={[styles.role, { backgroundColor: owner ? "rgba(251,191,36,0.16)" : c.accentSoft }]}>
      <Ionicons name={owner ? "shield-checkmark" : "shield-half"} size={11} color={owner ? "#F59E0B" : c.accent} />
      <Text style={[styles.roleText, { color: owner ? "#F59E0B" : c.accent }]}>{owner ? "Владелец" : "Админ"}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, height: 24, borderRadius: 12, alignSelf: "flex-start" },
  pillText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  role: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, height: 20, borderRadius: 10, alignSelf: "flex-start" },
  roleText: { fontSize: 11, fontWeight: "800" },
});
