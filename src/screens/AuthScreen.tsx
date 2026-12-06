import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { isSupabaseConfigured } from "../lib/supabase";
import { useTheme } from "../theme/ThemeContext";
import { GradientButton } from "../components/GradientButton";
import { Aurora } from "../components/Aurora";
import { IconName } from "../components/IconButton";
import { FONT_DISPLAY, ND, easeInOut, easeOut } from "../lib/anim";
import { useLite } from "../context/SettingsContext";
import { formatPhone, normalizePhone } from "../lib/phone";
import { TELEGRAM_BOT, openTelegramBot } from "../lib/telegramBot";
import { PRIVACY_URL, TERMS_URL, TERMS_VERSION } from "../lib/legal";
import { openInBrowser } from "../lib/download";

const CONSENT_KEY = "nova.terms.accepted";

export const Field: React.FC<TextInputProps & { icon: IconName; label: string }> = ({ icon, label, ...props }) => {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(!!props.secureTextEntry);
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <View style={[styles.field, { backgroundColor: c.surfaceAlt, borderColor: focused ? c.accent : "transparent" }]}>
        <Ionicons name={icon} size={19} color={focused ? c.accent : c.textMuted} />
        <TextInput
          {...props}
          secureTextEntry={hidden}
          placeholderTextColor={c.textMuted}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={[styles.input, { color: c.text }, { outlineStyle: "none" } as object]}
        />
        {props.secureTextEntry && (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10}>
            <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={19} color={c.textMuted} />
          </Pressable>
        )}
      </View>
    </View>
  );
};

type Step = "phone" | "code" | "email";

export const AuthScreen: React.FC = () => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, sendPhoneCode, verifyPhoneCode, signInAsDemo, isLoading, sessionNotice, clearSessionNotice } = useAuth();
  const [step, setStep] = useState<Step>("phone");
  const [phoneInput, setPhoneInput] = useState("+996 ");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const scrollRef = useRef<ScrollView>(null);
  const scrollDown = useCallback(() => { setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150); }, []);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  // согласие с условиями и политикой: запоминаем вместе с версией, чтобы спросить снова, если документы изменятся
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(CONSENT_KEY)
      .then((v) => {
        if (v === TERMS_VERSION) setAgreed(true);
      })
      .catch(() => {});
  }, []);

  const toggleAgreed = () => {
    const next = !agreed;
    setAgreed(next);
    setError(null);
    if (next) AsyncStorage.setItem(CONSENT_KEY, TERMS_VERSION).catch(() => {});
    else AsyncStorage.removeItem(CONSENT_KEY).catch(() => {});
  };

  const float = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;

  const lite = useLite();
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: lite ? 1 : 700, easing: easeOut, useNativeDriver: ND }).start();
    if (lite) return;
    const f = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2200, easing: easeInOut, useNativeDriver: ND }),
        Animated.timing(float, { toValue: 0, duration: 2200, easing: easeInOut, useNativeDriver: ND }),
      ])
    );
    const g = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1800, easing: easeInOut, useNativeDriver: ND }),
        Animated.timing(glow, { toValue: 0, duration: 1800, easing: easeInOut, useNativeDriver: ND }),
      ])
    );
    f.start();
    g.start();
    return () => {
      f.stop();
      g.stop();
    };
  }, [enter, float, glow, lite]);

  // отсчёт до повторной отправки кода
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const doShake = () => {
    shake.setValue(0);
    Animated.sequence(
      [10, -10, 7, -7, 3, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: ND }))
    ).start();
  };

  const fail = (msg: string) => {
    setError(msg);
    doShake();
  };

  const goStep = (s: Step) => {
    setError(null);
    setStep(s);
  };

  const requestCode = async () => {
    setError(null);
    const p = normalizePhone(phoneInput);
    if (!p) return fail("Введите номер полностью, например +996 700 123 456");
    if (!agreed) return fail("Подтвердите, что вы принимаете условия использования и политику конфиденциальности");
    const res = await sendPhoneCode(p);
    // «Код уже отправлен» — значит, бот только что сам прислал его в Telegram: просто идём вводить
    const alreadySent = !!res.error && res.error.startsWith("Код уже отправлен");
    if (res.error && !alreadySent) return fail(res.error);
    setPhone(p);
    setCode("");
    setCooldown(alreadySent ? 30 : 60);
    setStep("code");
  };

  /** Код уже пришёл от бота — не запрашиваем новый, а сразу переходим к вводу. */
  const haveCode = () => {
    setError(null);
    const p = normalizePhone(phoneInput);
    if (!p) return fail("Введите номер полностью, например +996 700 123 456");
    if (!agreed) return fail("Подтвердите, что вы принимаете условия использования и политику конфиденциальности");
    setPhone(p);
    setCode("");
    setCooldown(0);
    setStep("code");
  };

  const resend = async () => {
    if (cooldown > 0 || !phone || isLoading) return;
    setError(null);
    const res = await sendPhoneCode(phone);
    if (res.error) return fail(res.error);
    setCode("");
    setCooldown(60);
  };

  const confirmCode = async (value: string) => {
    if (isLoading) return;
    setError(null);
    const digits = value.replace(/\D/g, "");
    if (digits.length < 4) return fail("Введите код из Telegram");
    const res = await verifyPhoneCode(phone, digits);
    if (res.error) {
      setCode("");
      fail(res.error);
    }
  };

  const onCodeChange = (t: string) => {
    const d = t.replace(/\D/g, "").slice(0, 8);
    setCode(d);
    if (d.length === 6) confirmCode(d);
  };

  const submitEmail = async () => {
    setError(null);
    if (!email.trim() || !password.trim()) return fail("Заполните email и пароль");
    const res = await signIn(email, password);
    if (res.error) fail(res.error);
  };

  const fade = (delay: number) => ({
    opacity: enter.interpolate({ inputRange: [0, delay, 1], outputRange: [0, 0, 1] }),
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
  });

  const heading =
    step === "phone"
      ? { title: "Вход в AVYRON", sub: "Введите номер телефона — код для входа придёт в Telegram.\nНовый аккаунт создастся автоматически." }
      : step === "code"
        ? { title: "Введите код", sub: `Код придёт в Telegram от бота AVYRON.\nНомер: ${formatPhone(phone)}` }
        : { title: "Вход по почте", sub: "Для аккаунтов, созданных раньше по email" };

  const Link: React.FC<{ text: string; onPress: () => void; disabled?: boolean }> = ({ text, onPress, disabled }) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }, disabled && { opacity: 0.5 }]}>
      <Text style={{ color: c.accent, fontWeight: "600", fontSize: 14 }}>{text}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <Aurora />

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 30, paddingBottom: insets.bottom + 30 }]}
        >
          <View style={styles.inner}>
            <Animated.View style={[styles.header, fade(0)]}>
              <Animated.View style={{ transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) }] }}>
                <Animated.View style={[styles.logoGlow, { opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.8] }) }]} />
                <Image source={require("../../assets/logo-small.png")} style={styles.logo} />
              </Animated.View>
              <Text style={[styles.title, { color: c.text }]}>AVYRON</Text>
              <Text style={[styles.subtitle, { color: c.textSecondary }]}>Быстрый и безопасный мессенджер{"\n"}для общения без границ</Text>
            </Animated.View>

            <Animated.View style={fade(0.2)}>
              <Animated.View style={{ transform: [{ translateX: shake }] }}>
                <Text style={[styles.stepTitle, { color: c.text }]}>{heading.title}</Text>
                <Text style={[styles.stepSub, { color: c.textSecondary }]}>{heading.sub}</Text>

                {step === "phone" && (
                  <>
                    <Field
                      icon="call-outline"
                      label="Номер телефона"
                      placeholder="+996 700 123 456"
                      keyboardType="phone-pad"
                      autoComplete="tel"
                      textContentType="telephoneNumber"
                      value={phoneInput}
                      onChangeText={(t) => setPhoneInput(t.replace(/[^\d+\s()-]/g, ""))}
                      onSubmitEditing={requestCode}
                    />
                    <Pressable
                      onPress={toggleAgreed}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: agreed }}
                      accessibilityLabel="Принимаю условия использования и политику конфиденциальности"
                      style={styles.consent}
                    >
                      <View style={[styles.check, { borderColor: agreed ? c.accent : c.textMuted, backgroundColor: agreed ? c.accent : "transparent" }]}>
                        {agreed && <Ionicons name="checkmark" size={15} color="#fff" />}
                      </View>
                      <Text style={{ color: c.textSecondary, fontSize: 13, lineHeight: 19, flex: 1, marginLeft: 10 }}>
                        Я принимаю{" "}
                        <Text style={{ color: c.accent, fontWeight: "600" }} onPress={() => openInBrowser(TERMS_URL)} accessibilityRole="link">
                          условия использования
                        </Text>{" "}
                        и{" "}
                        <Text style={{ color: c.accent, fontWeight: "600" }} onPress={() => openInBrowser(PRIVACY_URL)} accessibilityRole="link">
                          политику конфиденциальности
                        </Text>
                      </Text>
                    </Pressable>
                    {error ? <ErrorBox text={error} /> : sessionNotice ? <ErrorBox text={sessionNotice} /> : null}
                    <GradientButton title="Получить код" onPress={() => { clearSessionNotice(); requestCode(); }} loading={isLoading} style={{ marginTop: 24 }} />
                    <Link text="У меня уже есть код из бота" onPress={haveCode} />
                    <Link text="Войти по почте (старые аккаунты)" onPress={() => goStep("email")} />
                  </>
                )}

                {step === "code" && (
                  <>
                    <Field
                      icon="keypad-outline"
                      label="Код из Telegram"
                      placeholder="••••••"
                      keyboardType="number-pad"
                      autoFocus
                      maxLength={8}
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      value={code}
                      onChangeText={onCodeChange}
                      onSubmitEditing={() => confirmCode(code)}
                    />
                    {error && <ErrorBox text={error} />}
                    <View style={[styles.tgCard, { backgroundColor: c.accentSoft }]}>
                      <Ionicons name="paper-plane" size={18} color={c.accent} style={{ marginTop: 2 }} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={{ color: c.text, fontWeight: "700", fontSize: 14 }}>Первый раз здесь?</Text>
                        <Text style={{ color: c.textSecondary, fontSize: 13.5, lineHeight: 19, marginTop: 3 }}>
                          Нажмите кнопку ниже, в боте — «Старт» и «Поделиться номером». Бот сам пришлёт код, возвращаться и запрашивать его снова не нужно.
                        </Text>
                        {!!TELEGRAM_BOT && (
                          <Pressable onPress={openTelegramBot} hitSlop={6} style={({ pressed }) => [styles.tgBtn, { backgroundColor: c.accent }, pressed && { opacity: 0.8 }]}>
                            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>Открыть бота и получить код</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                    <GradientButton title="Войти" onPress={() => confirmCode(code)} loading={isLoading} style={{ marginTop: 20 }} />
                    <View style={styles.linksRow}>
                      <Link text="Изменить номер" onPress={() => goStep("phone")} />
                      <Link text={cooldown > 0 ? `Отправить снова (${cooldown} с)` : "Отправить снова"} onPress={resend} disabled={cooldown > 0 || isLoading} />
                    </View>
                  </>
                )}

                {step === "email" && (
                  <>
                    <Field icon="mail-outline" label="Email" placeholder="example@mail.com" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} />
                    <Field icon="lock-closed-outline" label="Пароль" placeholder="••••••••" secureTextEntry value={password} onChangeText={setPassword} onSubmitEditing={submitEmail} onFocus={scrollDown} />
                    {error && <ErrorBox text={error} />}
                    <GradientButton title="Войти" onPress={submitEmail} loading={isLoading} style={{ marginTop: 24 }} />
                    <Link text="← Войти по номеру телефона" onPress={() => goStep("phone")} />
                  </>
                )}

                {!isSupabaseConfigured && (
                  <Pressable onPress={signInAsDemo} style={({ pressed }) => [styles.demo, { borderColor: c.border }, pressed && { opacity: 0.7 }]}>
                    <Ionicons name="flash" size={18} color={c.accent} />
                    <Text style={[styles.demoText, { color: c.accent }]}>Быстрый вход — демо-аккаунт</Text>
                  </Pressable>
                )}

                <View style={styles.secure}>
                  <Ionicons name="shield-checkmark" size={14} color={c.textMuted} />
                  <Text style={{ color: c.textMuted, fontSize: 12.5, marginLeft: 6 }}>Защищённое соединение с сервером</Text>
                </View>
              </Animated.View>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

export const ErrorBox: React.FC<{ text: string }> = ({ text }) => {
  const { c } = useTheme();
  return (
    <View style={[styles.error, { backgroundColor: "rgba(239,68,68,0.12)" }]}>
      <Ionicons name="alert-circle" size={17} color={c.danger} />
      <Text style={{ color: c.danger, marginLeft: 8, flex: 1 }}>{text}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  blob: { position: "absolute", width: 380, height: 380, borderRadius: 190, overflow: "hidden" },
  blobInner: { flex: 1, borderRadius: 190 },
  scroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24 },
  inner: { width: "100%", maxWidth: 420, alignSelf: "center" },
  header: { alignItems: "center", marginBottom: 26 },
  logoGlow: { position: "absolute", top: 8, left: 8, right: 8, bottom: 8, borderRadius: 40, backgroundColor: "#7C5CFF", boxShadow: "0 0 60px 20px rgba(124,92,255,0.65)" },
  logo: { width: 120, height: 120, borderRadius: 30 },
  title: { fontSize: 30, fontFamily: FONT_DISPLAY, fontWeight: "700", letterSpacing: 5, marginTop: 16 },
  subtitle: { fontSize: 15, textAlign: "center", marginTop: 8, lineHeight: 21 },
  seg: { flexDirection: "row", borderRadius: 14, padding: 4, height: 48 },
  segPill: { position: "absolute", top: 4, bottom: 4, left: 4, borderRadius: 11, boxShadow: "0 1px 4px rgba(0,0,0,0.15)" },
  segItem: { flex: 1, alignItems: "center", justifyContent: "center" },
  segText: { fontSize: 15, fontWeight: "700" },
  label: { fontSize: 13, fontWeight: "600", marginBottom: 6, marginLeft: 4 },
  field: { flexDirection: "row", alignItems: "center", height: 52, borderRadius: 14, paddingHorizontal: 14, borderWidth: 1.5, gap: 10 },
  input: { flex: 1, fontSize: 16, height: "100%" },
  error: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 12, marginTop: 14 },
  demo: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 50, borderRadius: 16, borderWidth: 1, marginTop: 12, gap: 8 },
  demoText: { fontSize: 15, fontWeight: "700" },
  secure: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 22 },
  stepTitle: { fontSize: 22, fontWeight: "800", textAlign: "center" },
  stepSub: { fontSize: 14.5, textAlign: "center", marginTop: 6, marginBottom: 6, lineHeight: 20 },
  link: { alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  consent: { flexDirection: "row", alignItems: "flex-start", marginTop: 18, paddingHorizontal: 2 },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
  tgCard: { flexDirection: "row", padding: 14, borderRadius: 14, marginTop: 16 },
  tgBtn: { alignSelf: "flex-start", paddingHorizontal: 14, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", marginTop: 10 },
  linksRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
});
