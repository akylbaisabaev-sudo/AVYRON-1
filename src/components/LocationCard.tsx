import React from "react";
import { Image, Platform, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { openInBrowser } from "../lib/download";
import { hapticTap } from "../lib/haptics";

const TILE = 256;
const ZOOM = 15;

/** Дробные номера плиток OpenStreetMap для точки. */
const toTile = (lat: number, lng: number, z: number) => {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
};

export const mapLink = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

/** Картинка карты вокруг точки из плиток OpenStreetMap (без ключей и сторонних библиотек). */
export const MapPreview: React.FC<{ lat: number; lng: number; width: number; height: number }> = ({ lat, lng, width, height }) => {
  const t = toTile(lat, lng, ZOOM);
  const cx = t.x * TILE;
  const cy = t.y * TILE;
  const left = cx - width / 2;
  const top = cy - height / 2;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + height) / TILE); y++) tiles.push({ x, y });
  return (
    <View style={{ width, height, overflow: "hidden", backgroundColor: "#DDE3EA" }}>
      {tiles.map((tl) => (
        <Image
          key={`${tl.x}-${tl.y}`}
          source={{ uri: `https://tile.openstreetmap.org/${ZOOM}/${tl.x}/${tl.y}.png` }}
          style={{ position: "absolute", left: tl.x * TILE - left, top: tl.y * TILE - top, width: TILE, height: TILE }}
        />
      ))}
      <View pointerEvents="none" style={styles.pinWrap}>
        <Ionicons name="location" size={38} color="#E5484D" style={Platform.OS === "web" ? ({ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.4))" } as any) : undefined} />
      </View>
      <Text style={styles.attr}>© OpenStreetMap</Text>
    </View>
  );
};

/** Геопозиция в сообщении: карта, координаты и переход в полноценную карту. */
export const LocationCard: React.FC<{ att: Attachment; isMine: boolean }> = ({ att, isMine }) => {
  const { c } = useTheme();
  if (typeof att.lat !== "number" || typeof att.lng !== "number") return null;
  const W = 250;
  return (
    <PressableScale
      onPress={() => {
        hapticTap();
        openInBrowser(mapLink(att.lat!, att.lng!));
      }}
      scaleTo={0.985}
      accessibilityLabel="Открыть геопозицию на карте"
      style={[styles.card, { width: W, backgroundColor: isMine ? "rgba(255,255,255,0.12)" : c.surfaceAlt }]}
    >
      <MapPreview lat={att.lat} lng={att.lng} width={W} height={140} />
      <View style={styles.info}>
        <Text style={[styles.title, { color: isMine ? "#fff" : c.text }]}>Геопозиция</Text>
        <Text style={{ color: isMine ? "rgba(255,255,255,0.78)" : c.textSecondary, fontSize: 12.5, marginTop: 1 }}>
          {att.lat.toFixed(5)}, {att.lng.toFixed(5)} · открыть на карте
        </Text>
      </View>
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 14, overflow: "hidden", marginBottom: 2 },
  info: { paddingHorizontal: 10, paddingVertical: 8 },
  title: { fontSize: 14.5, fontWeight: "700" },
  pinWrap: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingBottom: 38 },
  attr: { position: "absolute", right: 4, bottom: 2, fontSize: 9.5, color: "rgba(0,0,0,0.62)", backgroundColor: "rgba(255,255,255,0.7)", paddingHorizontal: 3, borderRadius: 3 },
});
