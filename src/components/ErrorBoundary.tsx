import React from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

interface State {
  error: Error | null;
}

/**
 * Страховка от «чёрного экрана»: если где-то в приложении случится ошибка, мы покажем это окно с кнопкой,
 * а не пустой экран, из которого выбрасывает при нажатии «назад». Текст ошибки виден на экране,
 * поэтому по скриншоту сразу понятно, что сломалось.
 * Цвета заданы прямо здесь: сам ThemeProvider мог быть как раз тем, что сломалось.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.warn("Ошибка в приложении:", error?.message, info?.componentStack?.split("\n").slice(0, 4).join("\n"));
  }

  private retry = () => this.setState({ error: null });

  private reload = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") window.location.reload();
    else this.retry();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const text = String(error?.message || error).slice(0, 400);
    return (
      <View style={styles.root}>
        <Text style={styles.title}>Что-то пошло не так</Text>
        <Text style={styles.sub}>Это не страшно: нажмите «Продолжить», и приложение откроется снова.</Text>
        <Pressable onPress={this.retry} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.8 }]} accessibilityRole="button">
          <Text style={styles.btnText}>Продолжить</Text>
        </Pressable>
        {Platform.OS === "web" && (
          <Pressable onPress={this.reload} style={styles.link}>
            <Text style={styles.linkText}>Перезагрузить страницу</Text>
          </Pressable>
        )}
        <ScrollView style={styles.codeBox} contentContainerStyle={{ padding: 12 }}>
          <Text style={styles.code} selectable>
            {text}
          </Text>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0B0B14", alignItems: "center", justifyContent: "center", padding: 28 },
  title: { color: "#fff", fontSize: 22, fontWeight: "700", marginBottom: 10, textAlign: "center" },
  sub: { color: "rgba(255,255,255,0.7)", fontSize: 15, lineHeight: 21, textAlign: "center", marginBottom: 22, maxWidth: 360 },
  btn: { backgroundColor: "#7C5CFF", paddingHorizontal: 28, paddingVertical: 13, borderRadius: 14 },
  btnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  link: { marginTop: 14, padding: 8 },
  linkText: { color: "#A99BFF", fontSize: 14 },
  codeBox: { marginTop: 26, maxHeight: 140, maxWidth: 420, width: "100%", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 12 },
  code: { color: "rgba(255,255,255,0.55)", fontSize: 12, lineHeight: 17 },
});
