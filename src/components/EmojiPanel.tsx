import React, { useState } from "react";
import { Image, ImageSourcePropType, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme/ThemeContext";
import { hapticTap } from "../lib/haptics";
import { EMOJI_CATEGORIES, STICKER_PACKS, makeStickerContent } from "../lib/stickers";
import { EFFECT_TIERS, EFFECT_TIER_TITLES, EMOJI_EFFECTS, EmojiEffect, canSendEffect, makeEffectContent, playEffect } from "../lib/emojiEffects";
import { tierAtLeast, UserTier } from "../types";
import { StickerView } from "./StickerView";
import { effectsSupported } from "./EffectPlayer";
import { EffectArt } from "./EffectArt";

interface Props {
  bottomInset: number;
  /** уровень доступа человека: без подписки, Premium или Pro */
  tier: UserTier;
  onEmoji: (emoji: string) => void;
  /** отправить стикер или эффект: оба — короткие сообщения со служебным текстом */
  onSticker: (content: string) => void;
  /** нажали на то, что открывается с подпиской; message — что сказать человеку */
  onLocked: (message: string) => void;
}

type Tab = "emoji" | "stickers" | "effects";

export const EmojiPanel: React.FC<Props> = ({ bottomInset, tier, onEmoji, onSticker, onLocked }) => {
  const { c } = useTheme();
  // наборы, помеченные «Premium», открыты любой подпиской; уровни Pro и Premium различаются только в эффектах
  const subscriber = tier !== "free";
  const [tab, setTab] = useState<Tab>("emoji");
  const [catId, setCatId] = useState(EMOJI_CATEGORIES[0].id);
  const [packId, setPackId] = useState(STICKER_PACKS[0].id);

  const cat = EMOJI_CATEGORIES.find((x) => x.id === catId) || EMOJI_CATEGORIES[0];
  const pack = STICKER_PACKS.find((x) => x.id === packId) || STICKER_PACKS[0];
  const locked = tab === "emoji" ? !!cat.premium && !subscriber : tab === "stickers" ? pack.premium && !subscriber : false;

  const tabs: [Tab, string][] = [
    ["emoji", "Эмодзи"],
    ["stickers", "Стикеры"],
    ...(effectsSupported() ? ([["effects", "Эффекты"]] as [Tab, string][]) : []),
  ];

  const pickEffect = (fx: EmojiEffect) => {
    hapticTap();
    // посмотреть можно любой эффект, в том числе закрытый, а отправить — только доступный по подписке
    playEffect(fx.id);
    if (!canSendEffect(tier, fx)) {
      return onLocked(fx.tier === "premium" ? "Этот эффект доступен только с AVYRON Premium" : "Этот эффект доступен с AVYRON Pro и Premium");
    }
    onSticker(makeEffectContent(fx.id));
  };

  const Chip = ({ active, label, image, lock, onPress }: { active: boolean; label: string; image?: ImageSourcePropType; lock?: boolean; onPress: () => void }) => (
    <Pressable
      onPress={() => {
        hapticTap();
        onPress();
      }}
      style={({ hovered }: any) => [
        styles.chip,
        { backgroundColor: active ? c.accentSoft : hovered ? c.pressed : "transparent", borderColor: active ? c.accent : "transparent" },
      ]}
    >
      {image ? <Image source={image} resizeMode="contain" style={styles.chipImage} /> : <Text allowFontScaling={false} style={{ fontSize: 21 }}>{label}</Text>}
      {lock && (
        <View style={[styles.lockDot, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="lock-closed" size={9} color={c.textMuted} />
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.tabs}>
        {tabs.map(([key, title]) => (
          <Pressable
            key={key}
            onPress={() => {
              hapticTap();
              setTab(key);
            }}
            style={[styles.tab, { borderBottomColor: tab === key ? c.accent : "transparent" }]}
          >
            <Text style={{ color: tab === key ? c.accent : c.textSecondary, fontWeight: "700", fontSize: 14 }}>{title}</Text>
          </Pressable>
        ))}
      </View>

      {tab !== "effects" && (
        <View style={{ height: 46 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} keyboardShouldPersistTaps="always">
            {tab === "emoji"
              ? EMOJI_CATEGORIES.map((x) => (
                  <Chip key={x.id} active={x.id === cat.id} label={x.icon} lock={!!x.premium && !subscriber} onPress={() => setCatId(x.id)} />
                ))
              : STICKER_PACKS.map((x) => (
                  <Chip key={x.id} active={x.id === pack.id} label={x.icon} image={x.iconImage} lock={x.premium && !subscriber} onPress={() => setPackId(x.id)} />
                ))}
          </ScrollView>
        </View>
      )}

      {locked && (
        <View style={[styles.banner, { backgroundColor: c.accentSoft }]}>
          <Ionicons name="star" size={14} color={c.accent} />
          <Text style={{ color: c.accent, fontWeight: "600", fontSize: 12.5, marginLeft: 6 }}>Откроется с AVYRON Premium</Text>
        </View>
      )}

      {tab === "effects" ? (
        <ScrollView key="effects" contentContainerStyle={{ paddingBottom: bottomInset + 12 }} keyboardShouldPersistTaps="always">
          <Text style={[styles.hint, { color: c.textMuted }]}>Нажми — эффект отправится и сыграет над чатом. Закрытые можно посмотреть.</Text>
          {EFFECT_TIERS.map((t) => {
            const open = tierAtLeast(tier, t);
            return (
              <View key={t}>
                <View style={styles.sectionHead}>
                  <Text style={{ color: open ? c.textSecondary : c.accent, fontWeight: "800", fontSize: 12, letterSpacing: 0.6 }}>
                    {EFFECT_TIER_TITLES[t].toUpperCase()}
                  </Text>
                  {!open && <Ionicons name="lock-closed" size={11} color={c.accent} style={{ marginLeft: 5 }} />}
                </View>
                <View style={styles.emojiGrid}>
                  {EMOJI_EFFECTS.filter((e) => e.tier === t).map((e) => (
                    <Pressable
                      key={e.id}
                      accessibilityLabel={`Эффект ${e.emoji}`}
                      onPress={() => pickEffect(e)}
                      style={({ pressed, hovered }: any) => [styles.fxBtn, { opacity: open ? 1 : 0.6 }, (pressed || hovered) && { backgroundColor: c.pressed }]}
                    >
                      <EffectArt fx={e} size={52} />
                      {!open && (
                        <View style={[styles.lockTop, { backgroundColor: c.surfaceAlt }]}>
                          <Ionicons name="lock-closed" size={9} color={c.textMuted} />
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <ScrollView
          key={`${tab}-${tab === "emoji" ? cat.id : pack.id}`}
          contentContainerStyle={[tab === "emoji" ? styles.emojiGrid : styles.stickerGrid, { paddingBottom: bottomInset + 12 }]}
          keyboardShouldPersistTaps="always"
        >
          {tab === "emoji"
            ? cat.emojis.map((e, i) => (
                <Pressable
                  key={`${e}-${i}`}
                  onPress={() => {
                    if (locked) return onLocked("Этот набор доступен с AVYRON Premium");
                    hapticTap();
                    onEmoji(e);
                  }}
                  style={({ pressed, hovered }: any) => [styles.emojiBtn, { opacity: locked ? 0.45 : 1 }, (pressed || hovered) && { backgroundColor: c.pressed }]}
                >
                  <Text allowFontScaling={false} style={styles.emoji}>{e}</Text>
                </Pressable>
              ))
            : pack.glyphs.map((g, i) => (
                <Pressable
                  key={`${pack.id}-${i}`}
                  onPress={() => {
                    if (locked) return onLocked("Этот набор доступен с AVYRON Premium");
                    hapticTap();
                    onSticker(makeStickerContent(pack.id, i));
                  }}
                  style={({ pressed, hovered }: any) => [styles.stickerBtn, { opacity: locked ? 0.45 : 1 }, (pressed || hovered) && { backgroundColor: c.pressed }]}
                >
                  <StickerView pack={pack} glyph={g} index={i} size={72} />
                </Pressable>
              ))}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", paddingHorizontal: 8 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 9, borderBottomWidth: 2 },
  strip: { paddingHorizontal: 8, alignItems: "center", gap: 4 },
  chip: { width: 42, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  chipImage: { width: 28, height: 28 },
  lockDot: { position: "absolute", right: 1, bottom: 1, width: 15, height: 15, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  banner: { flexDirection: "row", alignItems: "center", alignSelf: "center", paddingHorizontal: 12, height: 26, borderRadius: 13, marginBottom: 2 },
  hint: { fontSize: 12, textAlign: "center", paddingHorizontal: 16, paddingTop: 8 },
  sectionHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2 },
  emojiGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", paddingHorizontal: 8, paddingTop: 4 },
  emojiBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  fxBtn: { width: 58, height: 58, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  lockTop: { position: "absolute", right: 1, top: 1, width: 15, height: 15, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 28 },
  stickerGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", paddingHorizontal: 6, paddingTop: 6, gap: 6 },
  stickerBtn: { width: 82, height: 82, alignItems: "center", justifyContent: "center", borderRadius: 16 },
});
