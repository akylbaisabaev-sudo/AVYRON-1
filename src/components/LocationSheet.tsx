import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { BottomSheet } from "./BottomSheet";
import { GradientButton } from "./GradientButton";
import { PressableScale } from "./PressableScale";
import { MapPreview } from "./LocationCard";
import { getCurrentFix } from "../lib/geo";
import { Fix, GeoError, geoErrorText } from "../lib/geoCommon";

interface Props {
  visible: boolean;
  onClose: () => void;
  onSend: (lat: number, lng: number) => void;
}

/** Отправка текущей геопозиции: запрашиваем доступ, показываем карту и точность, отправляем по кнопке. */
export const LocationSheet: React.FC<Props> = ({ visible, onClose, onSend }) => {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);

  const locate = useCallback(() => {
    setFix(null);
    setError(null);
    setLoading(true);
    getCurrentFix()
      .then((f) => {
        if (!alive.current) return;
        setLoading(false);
        setFix(f);
      })
      .catch((err) => {
        if (!alive.current) return;
        setLoading(false);
        setError(geoErrorText(err instanceof GeoError ? err.code : 2));
      });
  }, []);

  useEffect(() => {
    alive.current = true;
    if (visible) locate();
    return () => {
      alive.current = false;
    };
  }, [visible, locate]);

  const mapW = Math.max(220, Math.min(420, width - 64));

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.66} compact scroll>
      <Text style={[styles.title, { color: c.text }]}>Отправить геопозицию</Text>
      <View style={styles.body}>
        {loading && (
          <View style={styles.center}>
            <ActivityIndicator color={c.accent} />
            <Text style={{ color: c.textSecondary, marginTop: 10 }}>Определяем, где вы находитесь…</Text>
          </View>
        )}
        {!loading && error && (
          <View style={styles.center}>
            <Ionicons name="location-outline" size={34} color={c.danger} />
            <Text style={{ color: c.text, textAlign: "center", marginTop: 8, lineHeight: 20 }}>{error}</Text>
            <PressableScale onPress={locate} scaleTo={0.96} style={[styles.retry, { backgroundColor: c.accentSoft }]}>
              <Text style={{ color: c.accent, fontWeight: "700" }}>Повторить</Text>
            </PressableScale>
          </View>
        )}
        {!loading && fix && (
          <>
            <View style={{ borderRadius: 16, overflow: "hidden" }}>
              <MapPreview lat={fix.lat} lng={fix.lng} width={mapW} height={190} />
            </View>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: "600", marginTop: 12 }}>
              {fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}
            </Text>
            {!!fix.accuracy && (
              <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>Точность около {Math.round(fix.accuracy)} м</Text>
            )}
            <GradientButton title="Отправить эту геопозицию" icon="location" onPress={() => onSend(fix.lat, fix.lng)} style={{ marginTop: 16, alignSelf: "stretch" }} />
          </>
        )}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: "700", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  body: { paddingHorizontal: 20, paddingBottom: 22, alignItems: "center", minHeight: 160, justifyContent: "center" },
  center: { alignItems: "center", paddingVertical: 24, paddingHorizontal: 8 },
  retry: { marginTop: 14, paddingHorizontal: 20, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
