import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "./Avatar";
import { IconButton } from "./IconButton";
import { VideoSurface } from "./VideoSurface";
import type { VideoSurfaceHandle } from "./VideoSurface.types";
import { useWatchRoom, WatchEmoji, WatchPeer } from "../lib/watchSync";
import { hapticTap } from "../lib/haptics";

interface Props {
  visible: boolean;
  /** номер комнаты: у всех, кто её открыл, видео идёт в такт */
  roomId?: string;
  url: string;
  title?: string;
  me: WatchPeer;
  onClose: () => void;
}

const EMOJIS = ["❤️", "😂", "😮", "👏", "🔥"];

const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

/** Смайлик всплывает над видео и растворяется. */
const FloatingEmoji: React.FC<{ e: WatchEmoji; width: number }> = ({ e, width }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== "web" }).start();
  }, [v]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: "absolute",
        bottom: 12,
        left: Math.max(8, e.x * width - 18),
        fontSize: 34,
        opacity: v.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -260] }) }, { scale: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.4, 1.15, 1] }) }],
      }}
    >
      {e.emoji}
    </Animated.Text>
  );
};

/**
 * Совместный просмотр на весь экран. Пауза, запуск и перемотка у любого зрителя действуют на всех.
 * Своих кнопок управления у видео нет: родные кнопки нельзя поймать и разослать, поэтому панель внизу наша.
 */
export const WatchTogether: React.FC<Props> = ({ visible, roomId, url, title, me, onClose }) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const videoRef = useRef<VideoSurfaceHandle>(null);
  const posRef = useRef(0);
  const durRef = useRef(0);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** палец на полосе перемотки: показываем, куда перемотаем */
  const [scrub, setScrub] = useState<number | null>(null);
  const [barW, setBarW] = useState(0);

  const room = useWatchRoom({
    roomId: visible ? roomId : null,
    me,
    video: videoRef,
    getPos: () => posRef.current,
    getDur: () => durRef.current,
    onSoundBlocked: () => setMuted(true),
  });

  // новое видео или повторная попытка — начинаем с нуля
  useEffect(() => {
    posRef.current = 0;
    durRef.current = 0;
    setPos(0);
    setDur(0);
    setError(false);
  }, [url, attempt, visible]);

  const others = room.peers.filter((p) => p.id !== me.id);
  const status = useMemo(() => {
    if (error) return "";
    if (!room.online) return "Подключаемся…";
    if (others.length === 0) return "Вы пока одни. Собеседник присоединится по карточке в чате";
    return `Смотрят вместе: ${[me.name, ...others.map((p) => p.name)].join(", ")}`;
  }, [error, room.online, others, me.name]);

  if (!visible) return null;

  const shown = scrub ?? pos;
  const frac = dur > 0 ? Math.min(1, Math.max(0, shown / dur)) : 0;
  const fromX = (x: number) => (barW > 0 && dur > 0 ? Math.min(dur, Math.max(0, (x / barW) * dur)) : 0);

  const toggleSound = () => {
    hapticTap();
    const next = !muted;
    setMuted(next);
    // звук включаем прямо в нажатии: иначе браузер его не разрешит
    videoRef.current?.setMuted(next);
  };
  const skip = (d: number) => {
    hapticTap();
    room.seekTo(Math.min(Math.max(0, posRef.current + d), durRef.current || posRef.current + d));
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {/* видео */}
        <View style={styles.stage}>
          <VideoSurface
            key={`${url}:${attempt}`}
            ref={videoRef}
            uri={url}
            fit="contain"
            muted={muted}
            onTime={(t) => {
              posRef.current = t;
              setPos(t);
            }}
            onDuration={(d) => {
              durRef.current = d;
              setDur(d);
              room.onReady();
            }}
            onEnded={room.onEnded}
            onError={() => setError(true)}
          />
          {!error && (
            <Pressable style={StyleSheet.absoluteFill} onPress={room.toggle} accessibilityLabel={room.playing ? "Пауза" : "Играть"}>
              {!room.playing && dur > 0 && (
                <View style={styles.bigPlayWrap} pointerEvents="none">
                  <View style={styles.bigPlay}>
                    <Ionicons name="play" size={38} color="#fff" style={{ marginLeft: 4 }} />
                  </View>
                </View>
              )}
            </Pressable>
          )}
          {dur === 0 && !error && (
            <View style={styles.center} pointerEvents="none">
              <ActivityIndicator color="#fff" />
            </View>
          )}
          {error && (
            <View style={styles.center}>
              <Ionicons name="videocam-off-outline" size={44} color="rgba(255,255,255,0.55)" />
              <Text style={styles.errTitle}>Не удалось загрузить видео</Text>
              <Pressable onPress={() => setAttempt((a) => a + 1)} style={styles.errBtn} accessibilityLabel="Повторить">
                <Text style={{ color: "#fff", fontWeight: "700" }}>Повторить</Text>
              </Pressable>
            </View>
          )}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {room.emojis.map((e) => (
              <FloatingEmoji key={e.key} e={e} width={Math.min(width, 900)} />
            ))}
          </View>
        </View>

        {/* верхняя панель */}
        <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <IconButton name="chevron-down" size={28} color="#fff" onPress={onClose} accessibilityLabel="Выйти из просмотра" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              Смотрим вместе
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {title || "Видео"}
            </Text>
          </View>
          <View style={styles.peers}>
            {room.peers.slice(0, 4).map((p, i) => (
              <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -10 }}>
                <Avatar url={p.avatar} name={p.name} size={32} borderColor="#0B0B12" />
              </View>
            ))}
            {room.peers.length > 4 && <Text style={styles.more}>+{room.peers.length - 4}</Text>}
          </View>
        </View>

        {/* нижняя панель */}
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
          {!!status && (
            <Text style={styles.status} numberOfLines={2}>
              {status}
            </Text>
          )}

          <View style={styles.timeRow}>
            <Text style={styles.time}>{clock(shown)}</Text>
            <Text style={styles.time}>{dur > 0 ? clock(dur) : "—:——"}</Text>
          </View>
          <View
            style={styles.bar}
            onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => dur > 0}
            onMoveShouldSetResponder={() => dur > 0}
            onResponderGrant={(e) => setScrub(fromX(e.nativeEvent.locationX))}
            onResponderMove={(e) => setScrub(fromX(e.nativeEvent.locationX))}
            onResponderRelease={(e) => {
              const t = fromX(e.nativeEvent.locationX);
              setScrub(null);
              room.seekTo(t);
            }}
            onResponderTerminate={() => setScrub(null)}
            accessibilityRole="adjustable"
            accessibilityLabel="Перемотка"
          >
            <View style={styles.track} pointerEvents="none">
              <View style={[styles.fill, { width: `${frac * 100}%` }]} />
            </View>
            <View pointerEvents="none" style={[styles.thumb, { left: `${frac * 100}%` }]} />
          </View>

          <View style={styles.controls}>
            <Pressable onPress={toggleSound} style={styles.side} accessibilityLabel={muted ? "Включить звук" : "Выключить звук"}>
              <Ionicons name={muted ? "volume-mute" : "volume-high"} size={24} color="#fff" />
            </Pressable>
            <Pressable onPress={() => skip(-10)} style={styles.side} accessibilityLabel="Назад на 10 секунд">
              <Ionicons name="play-back" size={24} color="#fff" />
              <Text style={styles.skip}>10</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                hapticTap();
                room.toggle();
              }}
              style={styles.playBtn}
              accessibilityLabel={room.playing ? "Пауза" : "Играть"}
            >
              <Ionicons name={room.playing ? "pause" : "play"} size={30} color="#111" style={room.playing ? undefined : { marginLeft: 3 }} />
            </Pressable>
            <Pressable onPress={() => skip(10)} style={styles.side} accessibilityLabel="Вперёд на 10 секунд">
              <Ionicons name="play-forward" size={24} color="#fff" />
              <Text style={styles.skip}>10</Text>
            </Pressable>
            <View style={styles.side} />
          </View>

          <View style={styles.emojiRow}>
            {EMOJIS.map((e) => (
              <Pressable
                key={e}
                onPress={() => {
                  hapticTap();
                  room.sendEmoji(e);
                }}
                style={styles.emojiBtn}
                accessibilityLabel={`Отправить ${e}`}
              >
                <Text style={{ fontSize: 22 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#07070D", alignItems: "stretch" },
  stage: { flex: 1, backgroundColor: "#000", marginTop: 0, overflow: "hidden" },
  center: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  bigPlayWrap: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  bigPlay: { width: 76, height: 76, borderRadius: 38, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  errTitle: { color: "#fff", fontSize: 16, fontWeight: "700", marginTop: 12, textAlign: "center" },
  errBtn: { marginTop: 16, paddingHorizontal: 20, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingBottom: 10, paddingRight: 14, gap: 4, backgroundColor: "rgba(0,0,0,0.42)" },
  title: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
  sub: { color: "rgba(255,255,255,0.72)", fontSize: 12.5, marginTop: 1 },
  peers: { flexDirection: "row", alignItems: "center" },
  more: { color: "#fff", fontWeight: "700", fontSize: 12.5, marginLeft: 6 },
  bottom: { backgroundColor: "#0B0B12", paddingHorizontal: 18, paddingTop: 12 },
  status: { color: "rgba(255,255,255,0.7)", fontSize: 13, textAlign: "center", marginBottom: 8 },
  timeRow: { flexDirection: "row", justifyContent: "space-between" },
  time: { color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontVariant: ["tabular-nums"] },
  bar: { height: 30, justifyContent: "center" },
  track: { height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.22)", overflow: "hidden" },
  fill: { height: 5, backgroundColor: "#8B7CFF" },
  thumb: { position: "absolute", width: 16, height: 16, borderRadius: 8, marginLeft: -8, top: 7, backgroundColor: "#fff" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  side: { width: 56, height: 52, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 2 },
  skip: { color: "#fff", fontSize: 12, fontWeight: "700" },
  playBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  emojiRow: { flexDirection: "row", justifyContent: "center", gap: 10, marginTop: 10 },
  emojiBtn: { width: 46, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
});
