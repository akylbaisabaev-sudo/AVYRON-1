import React, { useState } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { useSettings, useWallpaper } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PressableScale } from "./PressableScale";
import { Slider } from "./Slider";
import { Wallpaper } from "./Wallpaper";
import { pickPhotos } from "../lib/pickFiles";
import { uploadFile } from "../lib/upload";
import { isSupabaseConfigured } from "../lib/supabase";
import { radius } from "../theme/tokens";
import { WALLPAPER_LIMITS, WALLPAPER_THEMES, WallpaperConfig, WallpaperId, withAlpha } from "../lib/wallpapers";
import { WALLPAPER_IMAGES } from "../lib/wallpaperImages";
import { useOutGradient } from "../lib/bubbleColors";

/** Две «сообщения» на выбранном фоне — видно, как будет выглядеть переписка. */
const Preview: React.FC<{ chatId: string | null }> = ({ chatId }) => {
  const { c } = useTheme();
  const cfg = useWallpaper(chatId);
  const out = useOutGradient();
  const grad = [withAlpha(out[0], cfg.bubbleOpacity), withAlpha(out[out.length - 1], cfg.bubbleOpacity)] as const;
  return (
    <View style={[styles.preview, { borderColor: c.glassBorder }]}>
      <Wallpaper chatId={chatId} />
      <View style={styles.previewRows}>
        <View style={[styles.pBubble, { alignSelf: "flex-start", backgroundColor: withAlpha(c.bubbleIn, cfg.bubbleOpacity), borderColor: c.glassBorder, borderWidth: 1 }]}>
          <Text style={{ color: c.bubbleInText, fontSize: 14.5 }}>Как вам такой фон?</Text>
        </View>
        <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.pBubble, { alignSelf: "flex-end", boxShadow: `0 8px 22px -10px ${withAlpha(c.glow, 0.3 + cfg.glow * 0.7)}` } as object]}>
          <Text style={{ color: "#fff", fontSize: 14.5 }}>Красиво, текст читается</Text>
        </LinearGradient>
      </View>
    </View>
  );
};

const TILE_GAP = 12;

const Row: React.FC<{ label: string; value: string; children: React.ReactNode }> = ({ label, value, children }) => {
  const { c } = useTheme();
  return (
    <View style={{ marginTop: 10 }}>
      <View style={styles.rowHead}>
        <Text style={{ color: c.text, fontSize: 14.5, fontWeight: "600" }}>{label}</Text>
        <Text style={{ color: c.textSecondary, fontSize: 13, fontVariant: ["tabular-nums"] }}>{value}</Text>
      </View>
      {children}
    </View>
  );
};

/**
 * Редактор фона: темы, своё изображение и пять настроек. chatId = null — общие обои для всех чатов,
 * иначе обои только этой переписки.
 */
export const WallpaperEditor: React.FC<{ chatId: string | null }> = ({ chatId }) => {
  const { c } = useTheme();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { setWallpaper, resetWallpaper, hasChatWallpaper } = useSettings();
  const cfg = useWallpaper(chatId);
  const [busy, setBusy] = useState(false);
  // Плитки темы считаем по ширине экрана: на телефоне три в ряд, на широком окне больше
  const [gridW, setGridW] = useState(0);
  const cols = gridW >= 600 ? 5 : gridW >= 420 ? 4 : 3;
  const colW = gridW > 0 ? Math.floor((gridW - TILE_GAP * (cols - 1)) / cols) : 96;
  const L = WALLPAPER_LIMITS;
  const set = (patch: Partial<WallpaperConfig>) => setWallpaper(chatId, patch);
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const pickCustom = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await pickPhotos();
      const it = res.items[0];
      if (!it) return;
      let url = it.uri;
      if (isSupabaseConfigured && user) {
        url = await uploadFile({ bucket: "chat-media", userId: user.id, uri: it.uri, base64: it.base64, mimeType: it.mime, file: it.file, name: it.name, folder: "wallpapers" });
      }
      set({ theme: "custom", customUrl: url });
    } catch (err: any) {
      showToast(err?.message || "Не удалось загрузить изображение", "alert-circle");
    } finally {
      setBusy(false);
    }
  };

  const choose = (id: WallpaperId) => {
    if (id === "custom" && !cfg.customUrl) {
      pickCustom();
      return;
    }
    set({ theme: id });
  };

  const tiles: { id: WallpaperId; name: string }[] = [...WALLPAPER_THEMES.map((t) => ({ id: t.id as WallpaperId, name: t.name.replace("AVYRON ", "") })), { id: "custom", name: "Своё фото" }];
  const canReset = chatId ? hasChatWallpaper(chatId) : true;

  return (
    <View>
      <Preview chatId={chatId} />

      <Text style={[styles.title, { color: c.textSecondary }]}>ТЕМА</Text>
      <View style={styles.tiles} onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 0 && w !== gridW) setGridW(w); }}>
        {tiles.map((t) => {
          const on = cfg.theme === t.id;
          const theme = WALLPAPER_THEMES.find((x) => x.id === t.id);
          return (
            <PressableScale key={t.id} onPress={() => choose(t.id)} scaleTo={0.94} style={{ width: colW }} accessibilityLabel={`Фон ${t.name}`}>
              <View style={[styles.tile, { height: Math.round(colW * 1.38), borderColor: on ? c.accent : c.glassBorder, borderWidth: on ? 2 : 1 }]}>
                {t.id === "custom" ? (
                  cfg.customUrl ? (
                    <Image source={{ uri: cfg.customUrl }} style={StyleSheet.absoluteFill as any} resizeMode="cover" />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.surfaceAlt, alignItems: "center", justifyContent: "center" }]}>
                      {busy ? <ActivityIndicator color={c.accent} /> : <Ionicons name="image-outline" size={24} color={c.textSecondary} />}
                    </View>
                  )
                ) : WALLPAPER_IMAGES[t.id] ? (
                  <Image source={WALLPAPER_IMAGES[t.id]!.thumb} style={StyleSheet.absoluteFill as any} resizeMode="cover" />
                ) : (
                  <LinearGradient colors={[theme!.base[0], theme!.orbs[0]?.color ?? theme!.base[1], theme!.base[2]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                )}
                {on && (
                  <View style={[styles.check, { backgroundColor: c.accent }]}>
                    <Ionicons name="checkmark" size={13} color="#0B0B14" />
                  </View>
                )}
              </View>
              <Text style={{ color: on ? c.text : c.textSecondary, fontSize: 12.5, fontWeight: on ? "700" : "500", marginTop: 6 }} numberOfLines={1}>
                {t.name}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      {cfg.theme === "custom" && (
        <PressableScale onPress={pickCustom} scaleTo={0.97} style={[styles.linkBtn, { backgroundColor: c.accentSoft }]}>
          {busy ? <ActivityIndicator size="small" color={c.accent} /> : <Ionicons name="swap-horizontal" size={16} color={c.accent} />}
          <Text style={{ color: c.accent, fontWeight: "700", fontSize: 13.5, marginLeft: 8 }}>Выбрать другое изображение</Text>
        </PressableScale>
      )}

      <Text style={[styles.title, { color: c.textSecondary, marginTop: 18 }]}>НАСТРОЙКИ</Text>
      <Row label="Яркость фона" value={pct(cfg.brightness)}>
        <Slider value={cfg.brightness} min={L.brightness.min} max={L.brightness.max} step={0.01} onChange={(v) => set({ brightness: v })} />
      </Row>
      <Row label="Прозрачность пузырьков" value={pct(cfg.bubbleOpacity)}>
        <Slider value={cfg.bubbleOpacity} min={L.bubbleOpacity.min} max={L.bubbleOpacity.max} step={0.01} onChange={(v) => set({ bubbleOpacity: v })} />
      </Row>
      <Row label="Свечение" value={pct(cfg.glow)}>
        <Slider value={cfg.glow} min={L.glow.min} max={L.glow.max} step={0.01} onChange={(v) => set({ glow: v })} />
      </Row>
      <Row label="Контрастность" value={pct(cfg.contrast)}>
        <Slider value={cfg.contrast} min={L.contrast.min} max={L.contrast.max} step={0.01} onChange={(v) => set({ contrast: v })} />
      </Row>
      <Row label="Размытие своего изображения" value={cfg.theme === "custom" ? `${Math.round(cfg.blur)} px` : "только для своего фото"}>
        <Slider value={cfg.blur} min={L.blur.min} max={L.blur.max} step={1} disabled={cfg.theme !== "custom"} onChange={(v) => set({ blur: v })} />
      </Row>

      <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 17, marginTop: 12 }}>
        Пределы подобраны так, чтобы текст всегда читался: пузырьки не становятся слишком прозрачными, а своё фото затемняется.
      </Text>

      {canReset && (
        <PressableScale onPress={() => resetWallpaper(chatId)} scaleTo={0.97} style={[styles.reset, { borderColor: c.glassBorder }]}>
          <Ionicons name="refresh" size={16} color={c.textSecondary} />
          <Text style={{ color: c.textSecondary, fontWeight: "600", fontSize: 14, marginLeft: 8 }}>
            {chatId ? "Как у всех чатов" : "Сбросить к стандартным"}
          </Text>
        </PressableScale>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  preview: { height: 190, borderRadius: radius.card, overflow: "hidden", borderWidth: 1 },
  previewRows: { flex: 1, justifyContent: "center", paddingHorizontal: 12, gap: 8 },
  pBubble: { borderRadius: radius.bubble, paddingHorizontal: 13, paddingVertical: 9, maxWidth: "78%" },
  title: { fontSize: 12, fontWeight: "700", letterSpacing: 0.6, marginTop: 16, marginBottom: 8 },
  tiles: { flexDirection: "row", flexWrap: "wrap", columnGap: TILE_GAP, rowGap: 14 },
  tile: { borderRadius: 14, overflow: "hidden" },
  check: { position: "absolute", right: 5, top: 5, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  linkBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 40, borderRadius: 20, marginTop: 12 },
  reset: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 44, borderRadius: 22, borderWidth: 1, marginTop: 16 },
});
