import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../theme/ThemeContext";
import { IconButton, IconName } from "../components/IconButton";
import { TierPill } from "../components/Badges";
import { hasPremium, PremiumTier } from "../types";
import { EFFECT_COUNTS } from "../lib/emojiEffects";
import { ND } from "../lib/anim";
import { PressableScale } from "../components/PressableScale";
import { useToast } from "../context/ToastContext";
import * as api from "../lib/api";
import { AVIX, AVIX_PACKS, AvixPack, avixText } from "../lib/avix";

interface Props {
  onClose: () => void;
}

interface FeatureItem {
  icon: IconName;
  color: string;
  title: string;
  desc: string;
}

/** Уже работает. */
const FEATURES: FeatureItem[] = [
  {
    icon: "eye-off",
    color: "#3B82F6",
    title: "Режим невидимки",
    desc: "Скрой «был(а) в сети» и «онлайн» — а чужой статус по-прежнему видишь. Без Premium скрытие отключает и просмотр чужого статуса",
  },
  {
    icon: "shield-half",
    color: "#F59E0B",
    title: "Писать могут только контакты",
    desc: "Сервер не пропустит сообщения от людей вне твоих контактов — никакого спама в личке",
  },
  {
    icon: "happy",
    color: "#EC4899",
    title: "Эмодзи-статус",
    desc: "Анимированный эмодзи рядом с именем — на день, неделю, месяц или без срока",
  },
  {
    icon: "color-fill",
    color: "#8B5CF6",
    title: "Цвет своих сообщений",
    desc: "Девять градиентов для твоих сообщений — текст на них всегда читается",
  },
  {
    icon: "folder",
    color: "#3B82F6",
    title: "До 30 папок для чатов",
    desc: "Работа, Семья, Игры — сортируй переписки как удобно. Без подписки доступно 5 папок",
  },
  {
    icon: "person-circle",
    color: "#EC4899",
    title: "Расширенное «О себе»",
    desc: "До 300 символов вместо 70 и кликабельные ссылки в профиле",
  },
  {
    icon: "eye-off-outline",
    color: "#8B5CF6",
    title: "Истории: инкогнито и приоритет",
    desc: "Смотри чужие истории анонимно, а твои показываются в начале списка у других",
  },
  {
    icon: "text",
    color: "#6366F1",
    title: "Форматирование текста",
    desc: "# Заголовок, > цитата, **жирный**, _курсив_, `код`, списки с «-», таблицы через « | » и картинки ![](https://…). Видят все собеседники",
  },
  {
    icon: "pricetags",
    color: "#10B981",
    title: "Теги в «Избранном»",
    desc: "Помечай сохранённые сообщения тегами и фильтруй «Избранное» одним нажатием",
  },
  {
    icon: "videocam",
    color: "#EC4899",
    title: "Видео на аватарке",
    desc: "Зацикленный ролик до 10 секунд вместо фото в профиле. В списках чатов остаётся обычное фото",
  },
  {
    icon: "globe",
    color: "#0EA5E9",
    title: "Глобальный поиск",
    desc: "Поиск по сообщениям внутри публичных каналов (сами каналы по названию находят все). В поиске → «Глобальный»",
  },
  {
    icon: "megaphone-outline",
    color: "#F97316",
    title: "Без рекламы",
    desc: "Рекламы в AVYRON сейчас нет. Если появится — владельцы Premium её не увидят",
  },
  {
    icon: "heart",
    color: "#EF4444",
    title: "До 3 реакций на сообщение",
    desc: "Вместо одной реакции — три разных на каждое сообщение",
  },
  {
    icon: "sparkles",
    color: "#10B981",
    title: "Эксклюзивные эмодзи и стикеры",
    desc: "Закрытые наборы эмодзи и стикеров в панели ввода",
  },
  {
    icon: "color-wand",
    color: "#EC4899",
    title: "Эффекты эмодзи",
    desc: `Полноэкранные эффекты в чате (конфетти, сердца, огонь…). Для всех ${EFFECT_COUNTS.free}, с Pro ещё ${EFFECT_COUNTS.pro}, а с Premium открыты все ${EFFECT_COUNTS.free + EFFECT_COUNTS.pro + EFFECT_COUNTS.premium}`,
  },
  {
    icon: "mic",
    color: "#F59E0B",
    title: "Голос в текст",
    desc: "Кнопка «Aa» на голосовом сообщении расшифровывает речь в текст",
  },
  {
    icon: "language",
    color: "#0EA5E9",
    title: "Перевод сообщений",
    desc: "«Перевести» в меню сообщения: текст переводится на выбранный язык прямо в чате, 18 языков",
  },
  {
    icon: "sparkles",
    color: "#8B5CF6",
    title: "Сводка чата",
    desc: "ИИ коротко пересказывает последние сообщения: о чём говорили, что решили и кто что должен сделать",
  },
  {
    icon: "musical-notes",
    color: "#F59E0B",
    title: "Премиум-звуки",
    desc: "Эксклюзивные звуки уведомлений для каждого чата",
  },
  {
    icon: "diamond",
    color: "#0EA5E9",
    title: "Значок подписчика",
    desc: "Значок рядом с именем — все видят, что ты поддерживаешь AVYRON",
  },
  {
    icon: "heart-circle",
    color: "#F472B6",
    title: "Поддержка проекта",
    desc: "Помогаешь AVYRON развиваться и добавлять новые функции",
  },
];

/** В планах — из списка Premium. */
const SOON: FeatureItem[] = [];

export const PremiumScreen: React.FC<Props> = ({ onClose }) => {
  const { c } = useTheme();
  const { user, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [balance, setBalance] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.avixBalance().then((b) => alive && setBalance(b));
    return () => {
      alive = false;
    };
  }, []);

  /** Первое нажатие выбирает пакет, второе подтверждает обмен: так не обменяешь случайно. */
  const buy = async (pack: AvixPack) => {
    if (busy) return;
    if (pending !== pack.days) {
      setPending(pack.days);
      return;
    }
    setBusy(true);
    const r = await api.avixBuyPro(pack.days);
    setBusy(false);
    setPending(null);
    if (r.error) {
      showToast(r.error, "alert-circle");
      return;
    }
    if (r.balance != null) setBalance(r.balance);
    await refreshProfile().catch(() => null);
    showToast(`Pro продлён: ${pack.label.toLowerCase()}`, "checkmark-circle");
  };
  const scrollY = useRef(new Animated.Value(0)).current;
  const isPremium = hasPremium(user);

  const starScale = scrollY.interpolate({ inputRange: [-80, 0, 100], outputRange: [1.15, 1, 0.7], extrapolate: "clamp" });
  const starOpacity = scrollY.interpolate({ inputRange: [0, 100], outputRange: [1, 0], extrapolate: "clamp" });

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top, backgroundColor: c.surface, borderBottomColor: c.border }]}>
        <IconButton name="chevron-back" size={26} color={c.accent} onPress={onClose} accessibilityLabel="Назад" />
        <Text style={[styles.headerTitle, { color: c.text }]}>AVYRON Premium</Text>
        <View style={{ width: 40 }} />
      </View>

      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: ND })}
      >
        {/* Hero */}
        <LinearGradient
          colors={c.isDark ? ["#7C5CFF", "#1E1B4B"] : ["#A78BFA", "#EDE9FE"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Animated.View style={{ transform: [{ scale: starScale }], opacity: starOpacity }}>
            <View style={styles.starCircle}>
              <Ionicons name="star" size={48} color="#F59E0B" />
            </View>
          </Animated.View>
          <Text style={styles.heroTitle}>AVYRON Premium</Text>
          <Text style={styles.heroSub}>
            {isPremium ? "Ты уже с нами! Спасибо за поддержку ❤️" : "Разблокируй все возможности мессенджера"}
          </Text>
          {isPremium && user?.premium_tier && (
            <View style={{ marginTop: 8 }}>
              <TierPill tier={user.premium_tier} />
            </View>
          )}
        </LinearGradient>

        {/* Features */}
        <View style={{ marginTop: 8 }}>
          {FEATURES.map((f, i) => (
            <View key={f.title} style={[styles.featureCard, { backgroundColor: c.surface }, i === 0 && { marginTop: 12 }]}>
              <View style={[styles.featureIcon, { backgroundColor: f.color }]}>
                <Ionicons name={f.icon} size={20} color="#fff" />
              </View>
              <View style={styles.featureText}>
                <Text style={[styles.featureTitle, { color: c.text }]}>{f.title}</Text>
                <Text style={[styles.featureDesc, { color: c.textSecondary }]}>{f.desc}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Обмен Avix на Pro: валюту дают за призовые места в соревнованиях по играм */}
        {balance != null && (
          <View style={[styles.shop, { backgroundColor: c.surface }]}>
            <View style={styles.shopHead}>
              <View style={[styles.featureIcon, { backgroundColor: "#14B8A6" }]}>
                <Ionicons name="diamond" size={20} color="#fff" />
              </View>
              <View style={styles.featureText}>
                <Text style={[styles.featureTitle, { color: c.text }]}>{AVIX}</Text>
                <Text style={[styles.featureDesc, { color: c.textSecondary }]}>
                  Награда за призовые места в соревнованиях по играм. Меняйте на Pro. Если у вас Premium, срок продлится, а тариф останется Premium.
                </Text>
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.2} style={[styles.shopBalance, { color: c.text }]}>
              У вас: {avixText(balance)}
            </Text>
            {AVIX_PACKS.map((p) => {
              const can = balance >= p.price;
              const sel = pending === p.days;
              return (
                <View key={p.days} style={[styles.pack, { backgroundColor: c.surfaceAlt }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Pro: {p.label.toLowerCase()}</Text>
                    <Text style={{ color: c.textSecondary, fontSize: 13, marginTop: 2 }}>{avixText(p.price)}</Text>
                  </View>
                  <PressableScale
                    scaleTo={0.96}
                    disabled={!can || busy}
                    onPress={() => buy(p)}
                    accessibilityRole="button"
                    accessibilityLabel={sel ? `Подтвердить обмен: Pro ${p.label}` : `Обменять на Pro ${p.label}`}
                    style={[styles.packBtn, { backgroundColor: !can ? c.border : sel ? "#16A34A" : c.accent, opacity: busy && sel ? 0.7 : 1 }]}
                  >
                    <Text style={{ color: can ? "#fff" : c.textMuted, fontWeight: "800", fontSize: 14 }}>{sel ? "Подтвердить" : can ? "Обменять" : "Мало"}</Text>
                  </PressableScale>
                </View>
              );
            })}
          </View>
        )}

        {/* Soon */}
        {SOON.length > 0 && <Text style={[styles.soonTitle, { color: c.textSecondary }]}>Скоро</Text>}
        <View>
          {SOON.map((f) => (
            <View key={f.title} style={[styles.featureCard, { backgroundColor: c.surface, opacity: 0.72 }]}>
              <View style={[styles.featureIcon, { backgroundColor: f.color }]}>
                <Ionicons name={f.icon} size={20} color="#fff" />
              </View>
              <View style={styles.featureText}>
                <Text style={[styles.featureTitle, { color: c.text }]}>{f.title}</Text>
                <Text style={[styles.featureDesc, { color: c.textSecondary }]}>{f.desc}</Text>
              </View>
              <View style={[styles.soonPill, { backgroundColor: c.accentSoft }]}>
                <Text style={{ color: c.accent, fontSize: 11, fontWeight: "800" }}>СКОРО</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Статус: оплаты внутри приложения пока нет, поэтому честно говорим, как открывается Premium */}
        {!isPremium && (
          <View style={[styles.statusCard, { backgroundColor: c.surface }]}>
            <View style={[styles.featureIcon, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="time-outline" size={20} color={c.accent} />
            </View>
            <View style={styles.featureText}>
              <Text style={[styles.featureTitle, { color: c.text }]}>Ранний доступ</Text>
              <Text style={[styles.featureDesc, { color: c.textSecondary }]}>
                Подписка за деньги пока не продаётся. Pro можно получить за Avix, заняв призовое место в соревновании по играм, а Premium выдаёт команда AVYRON. Когда появится оформление, оно будет прямо здесь.
              </Text>
            </View>
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 56,
  },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: "800", textAlign: "center" },
  hero: {
    alignItems: "center",
    paddingTop: 36,
    paddingBottom: 28,
    paddingHorizontal: 24,
  },
  starCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontSize: 30,
    fontWeight: "900",
    color: "#fff",
    marginTop: 16,
    letterSpacing: 0.5,
  },
  heroSub: {
    fontSize: 15,
    color: "rgba(255,255,255,0.85)",
    marginTop: 8,
    textAlign: "center",
    lineHeight: 22,
  },
  featureCard: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 16,
    padding: 14,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  featureText: { flex: 1, marginLeft: 14 },
  featureTitle: { fontSize: 16, fontWeight: "700" },
  featureDesc: { fontSize: 13, marginTop: 3, lineHeight: 18 },
  shop: { marginHorizontal: 12, marginTop: 4, marginBottom: 8, borderRadius: 16, padding: 14 },
  shopHead: { flexDirection: "row", alignItems: "center" },
  shopBalance: { fontSize: 20, fontWeight: "800", marginTop: 14, marginBottom: 10 },
  pack: { flexDirection: "row", alignItems: "center", borderRadius: 14, paddingVertical: 10, paddingLeft: 14, paddingRight: 10, marginTop: 8 },
  packBtn: { minWidth: 112, height: 40, paddingHorizontal: 14, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  statusCard: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginTop: 12, borderRadius: 16, padding: 14 },
  soonTitle: { fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginTop: 20, marginBottom: 4, marginLeft: 20 },
  soonPill: { paddingHorizontal: 8, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", marginLeft: 8 },
});
