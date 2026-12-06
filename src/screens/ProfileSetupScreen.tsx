import React, { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../theme/ThemeContext";
import { GradientButton } from "../components/GradientButton";
import { Aurora } from "../components/Aurora";
import { ErrorBox, Field } from "./AuthScreen";
import { formatPhone } from "../lib/phone";
import { FONT_DISPLAY } from "../lib/anim";

/** Показывается один раз: человек вошёл по номеру и ещё не назвал себя. */
export const ProfileSetupScreen: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, accountPhone, completeSetup, signOut } = useAuth();
  const [name, setName] = useState("");
  const [username, setUsername] = useState(user?.username || "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    const n = name.trim();
    const u = username.replace(/^@/, "").trim().toLowerCase();
    if (!n) return setError("Напишите, как вас зовут");
    if (!/^[a-z0-9_]{3,24}$/.test(u)) return setError("Username: 3–24 символа — латиница, цифры и _");
    setBusy(true);
    const res = await completeSetup(n, u);
    setBusy(false);
    if (res.error) setError(res.error);
  };

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <Aurora />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 30, paddingBottom: insets.bottom + 30 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.inner}>
            <View style={styles.header}>
              <Image source={require("../../assets/logo-small.png")} style={styles.logo} />
              <Text style={[styles.title, { color: c.text }]}>AVYRON</Text>
            </View>
            <Text style={[styles.h, { color: c.text }]}>Как вас зовут?</Text>
            <Text style={[styles.sub, { color: c.textSecondary }]}>Так вас увидят друзья. Номер {accountPhone ? formatPhone(accountPhone) : ""} подтверждён.</Text>

            <Field icon="person-outline" label="Ваше имя" placeholder="Иван Иванов" autoFocus maxLength={40} value={name} onChangeText={setName} />
            <Field icon="at" label="Username" placeholder="username" autoCapitalize="none" maxLength={24} value={username} onChangeText={setUsername} onSubmitEditing={submit} />
            {error && <ErrorBox text={error} />}
            <GradientButton title="Продолжить" onPress={submit} loading={busy} style={{ marginTop: 24 }} />

            <Pressable onPress={signOut} hitSlop={8} style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
              <Text style={{ color: c.textMuted, fontSize: 14 }}>Это не мой номер — выйти</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  scroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24 },
  inner: { width: "100%", maxWidth: 420, alignSelf: "center" },
  header: { alignItems: "center", marginBottom: 20 },
  logo: { width: 84, height: 84, borderRadius: 22 },
  title: { fontSize: 24, fontFamily: FONT_DISPLAY, fontWeight: "700", letterSpacing: 5, marginTop: 12 },
  h: { fontSize: 22, fontWeight: "800", textAlign: "center" },
  sub: { fontSize: 14.5, textAlign: "center", marginTop: 6, marginBottom: 6, lineHeight: 20 },
  link: { alignItems: "center", justifyContent: "center", paddingVertical: 14, marginTop: 6 },
});
