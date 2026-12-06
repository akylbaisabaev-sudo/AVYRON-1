import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Platform, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { avatarGradients, brandGradient, hashString, storyGradient } from "../theme/colors";
import { useTheme } from "../theme/ThemeContext";
import { ND } from "../lib/anim";

interface AvatarProps {
  url?: string | null;
  name: string;
  size?: number;
  isOnline?: boolean;
  /** "story" draws a gradient ring, "seen" a grey ring */
  ring?: "story" | "seen" | null;
  variant?: "default" | "saved";
  /** background behind the online dot border */
  borderColor?: string;
  /** зацикленное видео поверх фото (AVYRON Premium) — только в браузере и только для крупных аватарок */
  videoUrl?: string | null;
}

const getInitials = (text: string) => {
  // keep Latin/Cyrillic letters & digits (avoid \p{..} — not every JS engine supports it)
  const clean = text.replace(/[^A-Za-zÀ-ɏЀ-ӿ0-9\s]/g, "").trim();
  if (!clean) return "N";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.substring(0, 2).toUpperCase();
};

export const Avatar: React.FC<AvatarProps> = ({
  url,
  name,
  size = 52,
  isOnline = false,
  ring = null,
  variant = "default",
  borderColor,
  videoUrl,
}) => {
  const { c } = useTheme();
  const [failed, setFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const dot = useRef(new Animated.Value(isOnline ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(dot, { toValue: isOnline ? 1 : 0, useNativeDriver: ND, bounciness: 12 }).start();
  }, [isOnline, dot]);

  const inner = ring ? size - 6 : size;
  const radius = inner / 2;

  let content: React.ReactNode;
  if (variant === "saved") {
    content = (
      <LinearGradient colors={brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.center, { width: inner, height: inner, borderRadius: radius }]}>
        <Ionicons name="bookmark" size={inner * 0.42} color="#fff" />
      </LinearGradient>
    );
  } else if (url && !failed) {
    content = (
      <Image
        source={{ uri: url }}
        onError={() => setFailed(true)}
        style={{ width: inner, height: inner, borderRadius: radius, backgroundColor: c.surfaceAlt }}
      />
    );
  } else {
    const grad = avatarGradients[hashString(name) % avatarGradients.length];
    content = (
      <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.center, { width: inner, height: inner, borderRadius: radius }]}>
        <Text style={[styles.initials, { fontSize: inner * 0.38 }]}>{getInitials(name)}</Text>
      </LinearGradient>
    );
  }

  if (videoUrl && !videoFailed && Platform.OS === "web" && variant !== "saved") {
    content = (
      <View style={{ width: inner, height: inner, borderRadius: radius, overflow: "hidden" }}>
        {content}
        {React.createElement("video", {
          key: videoUrl,
          src: videoUrl,
          autoPlay: true,
          loop: true,
          muted: true,
          playsInline: true,
          onError: () => setVideoFailed(true),
          style: { position: "absolute", top: 0, left: 0, width: inner, height: inner, objectFit: "cover" },
        })}
      </View>
    );
  }

  const dotSize = Math.max(11, size * 0.26);

  return (
    <View style={{ width: size, height: size }}>
      {ring ? (
        ring === "story" ? (
          <LinearGradient colors={storyGradient} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={[styles.center, { width: size, height: size, borderRadius: size / 2 }]}>
            <View style={[styles.center, { width: size - 3, height: size - 3, borderRadius: size / 2, backgroundColor: borderColor || c.surface }]}>
              {content}
            </View>
          </LinearGradient>
        ) : (
          <View style={[styles.center, { width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: c.textMuted }]}>
            {content}
          </View>
        )
      ) : (
        content
      )}
      {variant !== "saved" && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.dot,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: c.online,
              borderColor: borderColor || c.surface,
              borderWidth: Math.max(2, size * 0.05),
              opacity: dot,
              transform: [{ scale: dot }],
            },
          ]}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  initials: { color: "#fff", fontWeight: "700", letterSpacing: 0.3 },
  dot: { position: "absolute", right: 0, bottom: 0 },
});
