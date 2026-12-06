import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../components/Avatar";
import { PressableScale } from "../components/PressableScale";
import { ProfileBadges } from "../components/Badges";
import { VideoStream } from "../components/VideoStream";
import { IconName } from "../components/IconButton";
import { useCall } from "../context/CallContext";
import { ND, easeOut } from "../lib/anim";
import { useLite } from "../context/SettingsContext";

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

/** Расходящиеся круги вокруг аватара, пока идёт вызов. */
const Ripple: React.FC<{ delay: number }> = ({ delay }) => {
  const a = useRef(new Animated.Value(0)).current;
  const lite = useLite();
  useEffect(() => {
    if (lite) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(a, { toValue: 1, duration: 2200, easing: easeOut, useNativeDriver: ND }),
        Animated.timing(a, { toValue: 0, duration: 0, useNativeDriver: ND }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [a, delay, lite]);
  if (lite) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ripple,
        {
          opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }) }],
        },
      ]}
    />
  );
};

const RoundButton: React.FC<{
  icon: IconName;
  label: string;
  onPress: () => void;
  background?: string;
  tint?: string;
  big?: boolean;
}> = ({ icon, label, onPress, background, tint, big }) => {
  const size = big ? 68 : 60;
  return (
    <View style={{ alignItems: "center", width: 80 }}>
      <PressableScale
        onPress={onPress}
        scaleTo={0.86}
        accessibilityLabel={label}
        style={[
          styles.round,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: background || "rgba(255,255,255,0.18)" },
        ]}
      >
        <Ionicons name={icon} size={big ? 30 : 26} color={tint || "#fff"} />
      </PressableScale>
      <Text style={styles.btnLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export const CallScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { call, localStream, remoteStream, micOn, camOn, seconds, acceptCall, declineCall, endCall, toggleMic, toggleCam, canSwitchCamera, switchCam } = useCall();

  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (call) {
      appear.setValue(0);
      Animated.spring(appear, { toValue: 1, useNativeDriver: ND, damping: 20, stiffness: 190 }).start();
    }
  }, [call?.id, appear]);

  if (!call) return null;

  const isVideo = call.kind === "video";
  const isIncoming = call.phase === "incoming";
  const isActive = call.phase === "active";
  const hasRemoteVideo = isVideo && isActive && !!remoteStream?.getVideoTracks().length;

  const status =
    call.phase === "outgoing"
      ? isVideo
        ? "Видеозвонок…"
        : "Вызов…"
      : call.phase === "incoming"
        ? isVideo
          ? "Входящий видеозвонок"
          : "Входящий звонок"
        : call.phase === "connecting"
          ? "Соединение…"
          : call.phase === "ended"
            ? call.endReason || "Звонок завершён"
            : clock(seconds);

  const smallVideo = Math.min(width * 0.3, 150);

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        styles.root,
        { opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [50, 0] }) }] },
      ]}
    >
      <LinearGradient colors={["#13306B", "#3B1D7A", "#0A0F1A"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />

      {/* видео собеседника на весь экран */}
      {hasRemoteVideo && <VideoStream stream={remoteStream} style={StyleSheet.absoluteFill} />}
      {hasRemoteVideo && (
        <LinearGradient
          colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0)", "rgba(0,0,0,0.6)"]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}

      {/* звук собеседника в обычном звонке */}
      {!isVideo && <VideoStream stream={remoteStream} style={styles.hidden} />}

      {/* шапка */}
      <View style={[styles.top, { paddingTop: insets.top + (hasRemoteVideo ? 16 : 56) }]}>
        {!hasRemoteVideo && (
          <View style={styles.avatarWrap}>
            {(call.phase === "outgoing" || call.phase === "incoming") && (
              <>
                <Ripple delay={0} />
                <Ripple delay={730} />
                <Ripple delay={1460} />
              </>
            )}
            <Avatar url={call.peer.avatar_url} name={call.peer.display_name} size={128} borderColor="transparent" />
          </View>
        )}

        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {call.peer.display_name}
          </Text>
          <ProfileBadges profile={call.peer} size={18} />
        </View>

        <View style={styles.statusRow}>
          {isActive && <View style={styles.liveDot} />}
          <Text style={styles.status}>{status}</Text>
        </View>

        {call.phase === "outgoing" && (
          <Text style={styles.hint}>Собеседник увидит звонок, если у него открыта AVYRON</Text>
        )}
      </View>

      {/* своё видео в углу */}
      {isVideo && localStream && camOn && call.phase !== "ended" && (
        <View
          style={[
            styles.selfVideo,
            { width: smallVideo, height: smallVideo * 1.35, bottom: insets.bottom + 128, right: 14 },
          ]}
        >
          <VideoStream stream={localStream} muted mirror overlay style={StyleSheet.absoluteFill} />
        </View>
      )}

      {/* кнопки */}
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 36 }]}>
        {isIncoming ? (
          <View style={styles.answerRow}>
            <RoundButton icon="close" label="Отклонить" onPress={declineCall} background="#EF4444" big />
            <RoundButton icon={isVideo ? "videocam" : "call"} label="Ответить" onPress={acceptCall} background="#22C55E" big />
          </View>
        ) : call.phase === "ended" ? (
          <Text style={styles.endedText}>{call.endReason || "Звонок завершён"}</Text>
        ) : (
          <View style={styles.controls}>
            <RoundButton
              icon={micOn ? "mic" : "mic-off"}
              label={micOn ? "Микрофон" : "Выключен"}
              onPress={toggleMic}
              background={micOn ? undefined : "#fff"}
              tint={micOn ? "#fff" : "#1E293B"}
            />
            {isVideo && (
              <RoundButton
                icon={camOn ? "videocam" : "videocam-off"}
                label={camOn ? "Камера" : "Выключена"}
                onPress={toggleCam}
                background={camOn ? undefined : "#fff"}
                tint={camOn ? "#fff" : "#1E293B"}
              />
            )}
            {canSwitchCamera && camOn && <RoundButton icon="camera-reverse" label="Камера" onPress={switchCam} />}
            <RoundButton icon="call" label="Завершить" onPress={endCall} background="#EF4444" big />
          </View>
        )}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  root: { zIndex: 100, overflow: "hidden" },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
  top: { alignItems: "center", paddingHorizontal: 24 },
  avatarWrap: { width: 128, height: 128, alignItems: "center", justifyContent: "center", marginBottom: 26 },
  ripple: { position: "absolute", width: 128, height: 128, borderRadius: 64, backgroundColor: "rgba(255,255,255,0.45)" },
  nameRow: { flexDirection: "row", alignItems: "center", maxWidth: "100%", paddingHorizontal: 8 },
  name: { color: "#fff", fontSize: 28, fontWeight: "800", textShadowColor: "rgba(0,0,0,0.45)", textShadowRadius: 10, flexShrink: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#22C55E" },
  status: { color: "rgba(255,255,255,0.88)", fontSize: 17, fontVariant: ["tabular-nums"] },
  hint: { color: "rgba(255,255,255,0.55)", fontSize: 13, marginTop: 14, textAlign: "center", lineHeight: 18 },
  selfVideo: {
    position: "absolute",
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#0A0F1A",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.25)",
    boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
  },
  bottom: { marginTop: "auto", paddingHorizontal: 12 },
  controls: { flexDirection: "row", justifyContent: "center", alignItems: "flex-start", flexWrap: "wrap" },
  answerRow: { flexDirection: "row", justifyContent: "space-evenly", paddingHorizontal: 20 },
  round: { alignItems: "center", justifyContent: "center" },
  btnLabel: { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 8, textAlign: "center" },
  endedText: { color: "rgba(255,255,255,0.8)", fontSize: 16, textAlign: "center", paddingVertical: 20 },
});
