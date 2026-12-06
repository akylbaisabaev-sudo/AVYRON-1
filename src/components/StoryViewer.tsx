import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "./Avatar";
import { Story } from "../types";
import { ND, easeOut } from "../lib/anim";
import { formatClock } from "../lib/format";
import { STORY_PHOTO_MS } from "../lib/media";
import { VideoSurface } from "./VideoSurface";

interface Props {
  story: Story | null;
  onClose: () => void;
}

const DURATION = STORY_PHOTO_MS;

export const StoryViewer: React.FC<Props> = ({ story, onClose }) => {
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<Story | null>(story);
  const appear = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const emoji = useRef(new Animated.Value(0)).current;
  /** длина видео, когда плеер её сообщил: по ней идёт полоска */
  const videoLen = useRef(0);

  useEffect(() => {
    if (story) {
      setShown(story);
      appear.setValue(0);
      progress.setValue(0);
      emoji.setValue(0);
      Animated.parallel([
        Animated.spring(appear, { toValue: 1, useNativeDriver: ND, damping: 20, stiffness: 200 }),
        Animated.spring(emoji, { toValue: 1, useNativeDriver: ND, bounciness: 14, speed: 6 }),
      ]).start();
      // видео: полоска и закрытие идут от самого видео (см. ниже), таймер не нужен
      if (story.media_type === "video" && story.media_url) {
        videoLen.current = story.duration || 0;
        return;
      }
      const p = Animated.timing(progress, { toValue: 1, duration: DURATION, useNativeDriver: false });
      p.start(({ finished }) => finished && onClose());
      return () => p.stop();
    } else if (shown) {
      Animated.timing(appear, { toValue: 0, duration: 200, easing: easeOut, useNativeDriver: ND }).start(() => setShown(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story]);

  if (!shown) return null;

  const hasMedia = !!shown.media_url;
  let mediaLayer: React.ReactNode = null;
  if (hasMedia && shown.media_type === "video") {
    mediaLayer = (
      <VideoSurface
        key={shown.id}
        uri={shown.media_url}
        fit="contain"
        autoPlay
        onDuration={(d) => (videoLen.current = d)}
        onTime={(t) => {
          if (videoLen.current > 0) progress.setValue(Math.min(1, t / videoLen.current));
        }}
        onEnded={onClose}
        onError={onClose}
      />
    );
  } else if (hasMedia) {
    mediaLayer = <Image source={{ uri: shown.media_url as string }} resizeMode="contain" style={StyleSheet.absoluteFill} />;
  }

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: appear,
          transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
        },
      ]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
        <LinearGradient colors={shown.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        {hasMedia && (
          <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }]}>{mediaLayer}</View>
            <LinearGradient colors={["rgba(0,0,0,0.55)", "transparent"]} style={{ position: "absolute", top: 0, left: 0, right: 0, height: 140 }} />
            {!!shown.text && (
              <LinearGradient colors={["transparent", "rgba(0,0,0,0.65)"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 220 }} />
            )}
          </>
        )}
        <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
          <View style={styles.track}>
            <Animated.View
              style={[styles.bar, { width: progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]}
            />
          </View>
          <View style={styles.header}>
            <Avatar url={shown.user.avatar_url} name={shown.user.display_name} size={40} borderColor="transparent" />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.name}>{shown.user.display_name}</Text>
              <Text style={styles.time}>{formatClock(shown.created_at)}</Text>
            </View>
            <Ionicons name="close" size={28} color="#fff" />
          </View>
        </View>
        {hasMedia ? (
          <View style={[styles.body, { justifyContent: "flex-end", paddingBottom: insets.bottom + (shown.isMine ? 76 : 28) }]}>
            {!!shown.text && <Text style={[styles.text, { fontSize: 20 }]}>{shown.text}</Text>}
          </View>
        ) : (
        <View style={styles.body}>
          <Animated.Text style={[styles.emoji, { transform: [{ scale: emoji }, { rotate: emoji.interpolate({ inputRange: [0, 1], outputRange: ["-30deg", "0deg"] }) }] }]}>
            {shown.emoji}
          </Animated.Text>
          <Text style={styles.text}>{shown.text}</Text>
        </View>
        )}
        {shown.isMine && (
          <View style={[styles.views, { bottom: insets.bottom + 18 }]}>
            <Ionicons name="eye-outline" size={20} color="#fff" />
            <Text style={styles.viewsText} numberOfLines={1}>
              {(shown.viewers?.length ?? 0) === 0
                ? "Пока никто не посмотрел"
                : `${shown.viewers!.length} · ${shown.viewers!
                    .slice(0, 3)
                    .map((v) => v.display_name.split(" ")[0])
                    .join(", ")}${shown.viewers!.length > 3 ? ` и ещё ${shown.viewers!.length - 3}` : ""}`}
            </Text>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  top: { paddingHorizontal: 12 },
  track: { height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)", overflow: "hidden" },
  bar: { height: 3, backgroundColor: "#fff" },
  header: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  name: { color: "#fff", fontWeight: "700", fontSize: 15 },
  time: { color: "rgba(255,255,255,0.8)", fontSize: 12 },
  body: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  views: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", alignSelf: "center", justifyContent: "center", paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.45)" },
  viewsText: { color: "#fff", fontSize: 14, fontWeight: "600", marginLeft: 8, flexShrink: 1 },
  emoji: { fontSize: 96, marginBottom: 20 },
  text: { color: "#fff", fontSize: 28, fontWeight: "800", textAlign: "center", textShadowColor: "rgba(0,0,0,0.25)", textShadowRadius: 12 },
});
