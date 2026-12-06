import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "./BottomSheet";
import { PressableScale } from "./PressableScale";
import { useTheme } from "../theme/ThemeContext";
import { FONT_DISPLAY } from "../lib/anim";
import * as api from "../lib/api";
import { emitUi } from "../lib/hotkeys";
import { hapticTap } from "../lib/haptics";
import { getTargetLang, langName } from "../lib/translate";

interface Props {
  visible: boolean;
  chatId: string;
  title: string;
  /** номер последнего сообщения: пока он тот же, сводка берётся из памяти без запроса */
  lastKey: string | null;
  onClose: () => void;
  onCopy: (text: string) => void;
}

interface Result {
  text: string;
  count: number;
  lang: string;
}

const memory = new Map<string, Result>();

/** Сводка чата: ИИ коротко пересказывает последние сообщения. */
export const ChatSummarySheet: React.FC<Props> = ({ visible, chatId, title, lastKey, onClose, onCopy }) => {
  const { c } = useTheme();
  const [phase, setPhase] = useState<"loading" | "done" | "error">("loading");
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [premium, setPremium] = useState(false);
  const token = useRef(0);

  const load = useCallback(async () => {
    const lang = getTargetLang();
    const key = lastKey ? `${chatId}:${lang}:${lastKey}` : "";
    const hit = key ? memory.get(key) : undefined;
    if (hit) {
      setRes(hit);
      setPhase("done");
      return;
    }
    const mine = ++token.current;
    setPhase("loading");
    setErr("");
    setPremium(false);
    try {
      const r = await api.summarizeChat(chatId, lang);
      if (mine !== token.current) return;
      const out = { ...r, lang };
      if (key) memory.set(key, out);
      setRes(out);
      setPhase("done");
    } catch (e: any) {
      if (mine !== token.current) return;
      setPremium(e instanceof api.PremiumRequiredError);
      setErr(e?.message || "Не удалось составить сводку");
      setPhase("error");
    }
  }, [chatId, lastKey]);

  useEffect(() => {
    if (visible) load();
    else token.current++;
  }, [visible, load]);

  const lines = (res?.text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <BottomSheet visible={visible} onClose={onClose} heightRatio={0.78}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: c.accentSoft }]}>
          <Ionicons name="sparkles" size={20} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontFamily: FONT_DISPLAY, fontSize: 22 }}>
            Сводка чата
          </Text>
          <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.textSecondary, fontSize: 13.5, marginTop: 2 }}>
            {phase === "done" && res ? `${title} · последние ${res.count} сообщ. · ${langName(res.lang)}` : title}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {phase === "loading" && (
          <View style={styles.center}>
            <ActivityIndicator color={c.accent} />
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, fontSize: 15, marginTop: 14, textAlign: "center" }}>
              ИИ читает последние сообщения…
            </Text>
          </View>
        )}

        {phase === "error" && (
          <View style={styles.center}>
            <Ionicons name={premium ? "star" : "alert-circle-outline"} size={38} color={premium ? "#F59E0B" : c.textMuted} />
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.text, fontSize: 16, fontWeight: "600", marginTop: 10, textAlign: "center" }}>
              {err}
            </Text>
            <PressableScale
              scaleTo={0.97}
              accessibilityRole="button"
              accessibilityLabel={premium ? "Открыть Premium" : "Повторить"}
              onPress={() => {
                hapticTap();
                if (premium) {
                  onClose();
                  emitUi("openPremium");
                } else load();
              }}
              style={[styles.btn, { backgroundColor: c.accent, marginTop: 16 }]}
            >
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>{premium ? "Что даёт Premium" : "Повторить"}</Text>
            </PressableScale>
          </View>
        )}

        {phase === "done" && res && (
          <>
            {lines.map((l, i) => {
              const bullet = /^[•\-*]\s*/.test(l);
              const text = bullet ? l.replace(/^[•\-*]\s*/, "") : l;
              return bullet ? (
                <View key={i} style={styles.bulletRow}>
                  <Text style={{ color: c.accent, fontSize: 17, lineHeight: 24, fontWeight: "800" }}>•</Text>
                  <Text selectable maxFontSizeMultiplier={1.25} style={{ color: c.text, fontSize: 16, lineHeight: 24, flex: 1 }}>
                    {text}
                  </Text>
                </View>
              ) : (
                <Text key={i} selectable maxFontSizeMultiplier={1.25} style={{ color: c.text, fontSize: 17, lineHeight: 25, fontWeight: "600", marginBottom: 10 }}>
                  {text}
                </Text>
              );
            })}
            <View style={styles.actions}>
              <PressableScale
                scaleTo={0.97}
                accessibilityRole="button"
                accessibilityLabel="Скопировать сводку"
                onPress={() => {
                  hapticTap();
                  onCopy(res.text);
                }}
                style={[styles.btn, { backgroundColor: c.surfaceAlt }]}
              >
                <Ionicons name="copy-outline" size={18} color={c.text} />
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Скопировать</Text>
              </PressableScale>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 14 }}>
              Сводку составляет ИИ, в ней могут быть неточности. Чтобы её сделать, текст последних сообщений отправляется во внешний ИИ-сервис.
            </Text>
          </>
        )}
      </ScrollView>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  badge: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28 },
  center: { alignItems: "center", paddingVertical: 36 },
  bulletRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  actions: { flexDirection: "row", gap: 10, marginTop: 10 },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 46, paddingHorizontal: 20, borderRadius: 23 },
});
