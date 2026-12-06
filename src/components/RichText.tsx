import React, { useState } from "react";
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Block, Inline, parseBlocks } from "../lib/richText";

interface Props {
  text: string;
  color: string;
  linkColor: string;
  /** цвет полоски у цитаты и рамок таблицы */
  lineColor: string;
  /** фон кода и шапки таблицы */
  tint: string;
  fontSize: number;
  lineHeight: number;
  /** максимальная ширина содержимого (для картинок) */
  maxWidth: number;
}

const MONO = Platform.select({ web: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", default: "monospace" });

/** Картинка по ссылке: сама не загружается — адрес автора не должен узнавать, что вы открыли чат. */
const EmbeddedImage: React.FC<{ url: string; alt: string; color: string; tint: string; maxWidth: number }> = ({ url, alt, color, tint, maxWidth }) => {
  const [loaded, setLoaded] = useState(false);
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {}
  const w = Math.max(160, Math.min(maxWidth, 300));
  if (!loaded) {
    return (
      <Pressable onPress={() => setLoaded(true)} style={[styles.imgPlaceholder, { backgroundColor: tint, width: w }]}>
        <Ionicons name="image-outline" size={26} color={color} />
        <Text style={{ color, fontWeight: "700", marginTop: 6, fontSize: 14 }}>{alt || "Картинка"}</Text>
        <Text style={{ color, opacity: 0.75, fontSize: 12.5, marginTop: 2 }}>Нажмите, чтобы загрузить с {host}</Text>
      </Pressable>
    );
  }
  return <Image source={{ uri: url }} accessibilityLabel={alt} style={{ width: w, height: Math.round(w * 0.7), borderRadius: 10, backgroundColor: tint }} resizeMode="cover" />;
};

export const RichText: React.FC<Props> = ({ text, color, linkColor, lineColor, tint, fontSize, lineHeight, maxWidth }) => {
  const base = { color, fontSize, lineHeight };

  const inline = (segs: Inline[], extra?: object) => (
    <Text style={[base, extra]}>
      {segs.map((s, i) => {
        if (s.url) {
          return (
            <Text
              key={i}
              accessibilityRole="link"
              onPress={() => Linking.openURL(s.url!).catch(() => {})}
              style={[{ color: linkColor, textDecorationLine: "underline" }, { cursor: "pointer" } as object]}
            >
              {s.text}
            </Text>
          );
        }
        const st: any = {};
        if (s.bold) st.fontWeight = "700";
        if (s.italic) st.fontStyle = "italic";
        if (s.strike) st.textDecorationLine = "line-through";
        if (s.code) Object.assign(st, { fontFamily: MONO, backgroundColor: tint, fontSize: fontSize * 0.93 });
        return (
          <Text key={i} style={st}>
            {s.text}
          </Text>
        );
      })}
    </Text>
  );

  const renderBlock = (b: Block, i: number) => {
    switch (b.kind) {
      case "p":
        return <View key={i}>{inline(b.inline)}</View>;
      case "h":
        return (
          <View key={i} style={{ marginTop: i === 0 ? 0 : 4 }}>
            {inline(b.inline, { fontWeight: "800", fontSize: fontSize * (b.level === 1 ? 1.45 : b.level === 2 ? 1.25 : 1.1), lineHeight: lineHeight * (b.level === 1 ? 1.35 : 1.2) })}
          </View>
        );
      case "quote":
        return (
          <View key={i} style={[styles.quote, { borderLeftColor: lineColor }]}>
            {inline(b.inline, { opacity: 0.92 })}
          </View>
        );
      case "list":
        return (
          <View key={i} style={{ gap: 2 }}>
            {b.items.map((it, j) => (
              <View key={j} style={styles.li}>
                <Text style={[base, { width: b.ordered ? 24 : 16 }]}>{b.ordered ? `${j + 1}.` : "•"}</Text>
                <View style={{ flex: 1 }}>{inline(it)}</View>
              </View>
            ))}
          </View>
        );
      case "code":
        return (
          <View key={i} style={[styles.codeBox, { backgroundColor: tint }]}>
            <Text style={{ color, fontFamily: MONO, fontSize: fontSize * 0.9, lineHeight: lineHeight * 0.95 }}>{b.text}</Text>
          </View>
        );
      case "table":
        return (
          <View key={i} style={[styles.table, { borderColor: lineColor }]}>
            <View style={[styles.tr, { backgroundColor: tint }]}>
              {b.header.map((cell, j) => (
                <View key={j} style={[styles.td, j > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: lineColor }]}>
                  {inline(cell, { fontWeight: "800", fontSize: fontSize * 0.93 })}
                </View>
              ))}
            </View>
            {b.rows.map((row, r) => (
              <View key={r} style={[styles.tr, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: lineColor }]}>
                {b.header.map((_, j) => (
                  <View key={j} style={[styles.td, j > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: lineColor }]}>
                    {inline(row[j] || [], { fontSize: fontSize * 0.93 })}
                  </View>
                ))}
              </View>
            ))}
          </View>
        );
      case "image":
        return <EmbeddedImage key={i} url={b.url} alt={b.alt} color={color} tint={tint} maxWidth={maxWidth} />;
    }
  };

  return <View style={{ gap: 5 }}>{parseBlocks(text).map(renderBlock)}</View>;
};

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3, paddingLeft: 9, paddingVertical: 1 },
  li: { flexDirection: "row", alignItems: "flex-start" },
  codeBox: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: "hidden" },
  tr: { flexDirection: "row" },
  td: { flex: 1, paddingHorizontal: 8, paddingVertical: 6, minWidth: 0 },
  imgPlaceholder: { borderRadius: 10, paddingVertical: 18, paddingHorizontal: 12, alignItems: "center" },
});
