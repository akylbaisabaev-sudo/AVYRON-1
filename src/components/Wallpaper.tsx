import React, { memo, useMemo, useState } from "react";
import { Image, LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { useLite, useWallpaper } from "../context/SettingsContext";
import { IconName } from "./IconButton";
import { Aurora } from "./Aurora";
import { wallpaperTheme, WALLPAPER_DOTS, WallpaperConfig, withAlpha } from "../lib/wallpapers";
import { WALLPAPER_IMAGES } from "../lib/wallpaperImages";

const ICONS: IconName[] = [
  "chatbubble-outline", "heart-outline", "star-outline", "musical-notes-outline",
  "camera-outline", "paper-plane-outline", "happy-outline", "planet-outline",
  "cafe-outline", "rocket-outline", "sparkles-outline", "moon-outline",
  "game-controller-outline", "leaf-outline", "headset-outline", "gift-outline",
];

const STEP = 66;

const CSS_ID = "nova-wallpaper-css";

/** Стили для веба: свечение и частицы рисует CSS, а не JS, поэтому почти ничего не стоят. */
const ensureCss = () => {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  if (document.getElementById(CSS_ID)) return;
  const el = document.createElement("style");
  el.id = CSS_ID;
  el.textContent = `
    .nova-wp { position:absolute; left:0; top:0; right:0; bottom:0; overflow:hidden; pointer-events:none; }
    .nova-wp .orb { position:absolute; border-radius:50%; will-change:transform;
      background:radial-gradient(circle, var(--c) 0%, transparent 66%); }
    .nova-wp .dot { position:absolute; border-radius:50%; background:var(--d); }
    .nova-wp.anim .orb { animation:nova-wp-drift 38s ease-in-out infinite alternate; }
    .nova-wp.anim .dot.tw { animation:nova-wp-twinkle 5.5s ease-in-out infinite; }
    @keyframes nova-wp-drift { from { transform:translate3d(0,0,0) scale(1); } to { transform:translate3d(4%,3%,0) scale(1.1); } }
    @keyframes nova-wp-twinkle { 0%,100% { opacity:var(--o); } 50% { opacity:calc(var(--o) * 0.25); } }
    @media (prefers-reduced-motion: reduce) { .nova-wp .orb, .nova-wp .dot { animation:none !important; } }
  `;
  document.head.appendChild(el);
};

/** Световые пятна и частицы поверх градиента или картинки. */
const Glow: React.FC<{ cfg: WallpaperConfig; animate: boolean; width: number }> = ({ cfg, animate, width }) => {
  const theme = wallpaperTheme(cfg.theme);
  if (!theme || cfg.glow <= 0.02) return null;
  const span = Math.min(width, 1000);
  const orbs = theme.orbs.map((o) => ({ ...o, px: Math.round((span * o.size) / 100), a: Math.min(0.9, o.alpha * cfg.glow * 1.25) }));
  const dots = theme.id === "minimal" || theme.particles === false ? [] : WALLPAPER_DOTS.slice(0, Math.round(4 + cfg.glow * 10));

  if (Platform.OS === "web") {
    ensureCss();
    return React.createElement(
      "div",
      { className: animate ? "nova-wp anim" : "nova-wp" },
      ...orbs.map((o, i) =>
        React.createElement("div", {
          key: `o${i}`,
          className: "orb",
          style: { left: `${o.x}%`, top: `${o.y}%`, width: o.px, height: o.px, marginLeft: -o.px / 2, marginTop: -o.px / 2, opacity: o.a, "--c": o.color, animationDelay: `-${i * 9}s` },
        })
      ),
      ...dots.map((d, i) => {
        const o = Math.round(d.a * (0.35 + 0.65 * cfg.glow) * 100) / 100;
        return React.createElement("div", {
          key: `d${i}`,
          className: i % 3 === 0 ? "dot tw" : "dot",
          style: { left: `${d.x}%`, top: `${d.y}%`, width: d.s, height: d.s, opacity: o, "--d": theme.dots, "--o": o, animationDelay: `-${d.d}ms` },
        });
      })
    );
  }

  // На телефоне радиальных градиентов нет — «мягкое» пятно собираем из трёх кругов
  return (
    <View style={StyleSheet.absoluteFill}>
      {orbs.map((o, i) => (
        <View key={`o${i}`} style={{ position: "absolute", left: `${o.x}%`, top: `${o.y}%`, width: o.px, height: o.px, marginLeft: -o.px / 2, marginTop: -o.px / 2, alignItems: "center", justifyContent: "center" }}>
          {[1, 0.7, 0.42].map((k, j) => (
            <View key={j} style={{ position: "absolute", width: o.px * k, height: o.px * k, borderRadius: (o.px * k) / 2, backgroundColor: o.color, opacity: o.a * 0.22 }} />
          ))}
        </View>
      ))}
      {dots.map((d, i) => (
        <View key={`d${i}`} style={{ position: "absolute", left: `${d.x}%`, top: `${d.y}%`, width: d.s, height: d.s, borderRadius: d.s / 2, backgroundColor: theme.dots, opacity: d.a * (0.35 + 0.65 * cfg.glow) }} />
      ))}
    </View>
  );
};

/** Светлая тема: мягкое сияние и узор из иконок, как раньше. */
const LightWallpaper: React.FC<{ minimal: boolean }> = ({ minimal }) => {
  const { c } = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 4 || Math.abs(height - size.h) > 4) setSize({ w: width, h: height });
  };
  const items = useMemo(() => {
    if (minimal) return [];
    const cols = Math.ceil(size.w / STEP) + 1;
    const rows = Math.ceil(size.h / STEP) + 1;
    const out: { key: string; x: number; y: number; icon: IconName; rot: number; s: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const i = r * 7 + col * 3;
        out.push({
          key: `${r}-${col}`,
          x: col * STEP + (r % 2 ? STEP / 2 : 0) - 10,
          y: r * STEP - 6,
          icon: ICONS[i % ICONS.length],
          rot: ((i * 37) % 60) - 30,
          s: 18 + ((i * 13) % 8),
        });
      }
    }
    return out;
  }, [size.w, size.h, minimal]);

  return (
    <View pointerEvents="none" onLayout={onLayout} style={[StyleSheet.absoluteFill, { backgroundColor: c.chatBg, overflow: "hidden" }]}>
      {!minimal && <Aurora intensity={0.7} base={c.chatBg} />}
      {items.map((it) => (
        <Ionicons key={it.key} name={it.icon} size={it.s} color={c.wallpaperIcon} style={{ position: "absolute", left: it.x, top: it.y, transform: [{ rotate: `${it.rot}deg` }] }} />
      ))}
    </View>
  );
};

/**
 * Фон чата. Девять тем AVYRON (пять с картинкой) или своё изображение; яркость, свечение, размытие и контраст
 * настраиваются и у каждого чата могут быть свои. Тяжёлое (движение, фильтры) отключается
 * в режиме экономии и при «уменьшить движение» в системе.
 */
export const Wallpaper: React.FC<{ chatId?: string | null }> = memo(({ chatId }) => {
  const { c } = useTheme();
  const cfg = useWallpaper(chatId);
  const lite = useLite();
  const win = useWindowDimensions();
  const theme = wallpaperTheme(cfg.theme);
  const isCustom = cfg.theme === "custom" && !!cfg.customUrl;
  const images = isCustom ? undefined : WALLPAPER_IMAGES[cfg.theme];

  // Светлая тема: свои картинки работают, остальные темы — мягкий светлый фон
  if (!c.isDark && !isCustom) return <LightWallpaper minimal={cfg.theme === "minimal"} />;

  const web = Platform.OS === "web";
  const filter = web && !lite ? [cfg.contrast !== 1 ? `contrast(${cfg.contrast})` : "", isCustom && cfg.blur > 0 ? `blur(${cfg.blur}px)` : ""].filter(Boolean).join(" ") : "";
  const bright = cfg.brightness;
  const base = theme?.base ?? (["#0C0725", "#150B3F", "#080620"] as const);

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: base[0], overflow: "hidden" }]}>
      <View style={[StyleSheet.absoluteFill, filter ? ({ filter, transform: isCustom && cfg.blur > 0 ? [{ scale: 1.08 }] : undefined } as object) : null]}>
        {isCustom ? (
          <Image source={{ uri: cfg.customUrl! }} resizeMode="cover" blurRadius={!web ? cfg.blur : undefined} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} />
        ) : images ? (
          // width/height обязательны: иначе веб берёт натуральный размер файла и картинка не подгоняется под чат
          <Image source={win.height > win.width ? images.tall : images.wide} resizeMode="cover" style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} />
        ) : (
          <LinearGradient colors={base} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
        )}
        {!isCustom && <Glow cfg={cfg} animate={!lite} width={win.width} />}
      </View>

      {/* Свой снимок всегда лежит под затемняющей вуалью, чтобы текст оставался читаемым */}
      {isCustom && <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(4,4,12,0.3)" }]} />}

      {/* Яркость: чуть темнее или чуть светлее, в пределах безопасного */}
      {bright < 1 && <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${Math.round((1 - bright) * 100) / 100})` }]} />}
      {bright > 1 && <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(255,255,255,${Math.round((bright - 1) * 60) / 100})` }]} />}

      {/* Едва заметный знак на темах без картинки */}
      {theme?.symbol && !images && (
        <View style={styles.symbol}>
          <Ionicons name="sparkles" size={220} color={withAlpha("#FFFFFF", 0.035)} />
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  symbol: { position: "absolute", right: -30, bottom: 70 },
});
