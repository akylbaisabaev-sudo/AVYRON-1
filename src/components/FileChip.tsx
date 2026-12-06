import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Attachment } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { useToast } from "../context/ToastContext";
import { PressableScale } from "./PressableScale";
import { UploadRing } from "./UploadRing";
import { formatFileSize, formatSpeed } from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { downloadAttachment, openInBrowser, viewableInBrowser } from "../lib/download";
import { useUpload } from "../lib/uploadStore";

type Glyph = React.ComponentProps<typeof Ionicons>["name"];

const extOf = (name?: string) => (name && name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

/** Иконка под тип файла — по расширению имени, затем по MIME. */
export const fileGlyph = (name?: string, mime?: string): Glyph => {
  const ext = extOf(name);
  const m = mime || "";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "file-tray-full";
  if (ext === "pdf" || m === "application/pdf") return "document-text";
  if (["doc", "docx", "odt", "rtf"].includes(ext)) return "document-text";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "grid";
  if (["ppt", "pptx", "odp"].includes(ext)) return "easel";
  if (["mp3", "wav", "ogg", "m4a", "flac"].includes(ext) || m.startsWith("audio/")) return "musical-notes";
  if (["mp4", "mov", "webm", "mkv", "avi"].includes(ext) || m.startsWith("video/")) return "film";
  if (["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext) || m.startsWith("image/")) return "image";
  if (["txt", "md", "log"].includes(ext)) return "document";
  if (["js", "ts", "tsx", "jsx", "json", "html", "css", "py", "java", "c", "cpp", "sql"].includes(ext)) return "code-slash";
  if (["apk", "exe", "dmg", "app"].includes(ext)) return "cube";
  return "document-attach";
};

/** Цвет плитки и короткая подпись формата: PDF красный, Word синий, Excel зелёный, PowerPoint оранжевый, архивы жёлтые. */
export const fileTheme = (name?: string, mime?: string): { color: string; label: string } => {
  const ext = extOf(name);
  const m = mime || "";
  if (ext === "pdf" || m === "application/pdf") return { color: "#E5484D", label: "PDF" };
  if (["doc", "docx", "odt", "rtf"].includes(ext)) return { color: "#2F6FDE", label: ext === "doc" ? "DOC" : "DOCX" };
  if (["xls", "xlsx", "ods"].includes(ext)) return { color: "#1E9E5A", label: ext === "xls" ? "XLS" : "XLSX" };
  if (ext === "csv") return { color: "#1E9E5A", label: "CSV" };
  if (["ppt", "pptx", "odp"].includes(ext)) return { color: "#E8743B", label: ext === "ppt" ? "PPT" : "PPTX" };
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return { color: "#D69E2E", label: ext.toUpperCase() };
  if (m.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a", "flac"].includes(ext)) return { color: "#8B5CF6", label: ext ? ext.toUpperCase() : "AUDIO" };
  if (m.startsWith("video/") || ["mp4", "mov", "webm", "mkv", "avi"].includes(ext)) return { color: "#EC4899", label: ext ? ext.toUpperCase() : "VIDEO" };
  if (["txt", "md", "log"].includes(ext)) return { color: "#64748B", label: ext.toUpperCase() };
  if (["js", "ts", "tsx", "jsx", "json", "html", "css", "py", "java", "c", "cpp", "sql"].includes(ext)) return { color: "#0EA5A4", label: ext.toUpperCase() };
  return { color: "#7C5CFF", label: ext ? ext.slice(0, 4).toUpperCase() : "ФАЙЛ" };
};

/** Скачивает файл под его настоящим именем (старое имя функции оставлено: его вызывают из нескольких мест). */
export const openAttachment = (url: string, name?: string) => {
  hapticTap();
  return downloadAttachment(url, name);
};

interface Props {
  att: Attachment;
  isMine: boolean;
  /** id сообщения — по нему берём прогресс загрузки */
  messageId?: string;
  failed?: boolean;
  onCancel?: () => void;
  onRetry?: () => void;
}

/** Карточка файла: цветная плитка формата, имя, «PDF · 2.4 МБ», статус отправки и кнопки «открыть»/«скачать». */
export const FileChip: React.FC<Props> = ({ att, isMine, messageId, failed, onCancel, onRetry }) => {
  const { c } = useTheme();
  const { showToast } = useToast();
  const up = useUpload(messageId || "");
  const item = up?.items[att.id];
  const uploading = !!item && !item.done;
  const theme = fileTheme(att.name, att.mime);
  const sub = isMine ? "rgba(255,255,255,0.78)" : c.textSecondary;
  const size = formatFileSize(att.size);
  const canOpen = viewableInBrowser(att.name, att.mime);

  const download = () => {
    if (!downloadAttachment(att.url, att.name)) showToast("Не удалось скачать файл", "alert-circle");
  };
  const press = () => {
    hapticTap();
    if (failed) return onRetry?.();
    if (uploading) return;
    if (canOpen) {
      if (!openInBrowser(att.url)) showToast("Не удалось открыть файл", "alert-circle");
    } else download();
  };

  let status = [theme.label, size].filter(Boolean).join(" · ");
  if (failed) status = "Не отправлено · нажмите, чтобы повторить";
  else if (uploading) {
    const pct = item!.total ? Math.round((item!.loaded / item!.total) * 100) : 0;
    status = [`Отправка ${pct}%`, formatFileSize(item!.loaded) && size ? `${formatFileSize(item!.loaded)} из ${size}` : "", formatSpeed(up?.speed)].filter(Boolean).join(" · ");
  }

  return (
    <PressableScale
      onPress={press}
      scaleTo={0.98}
      accessibilityLabel={`${att.name || "Файл"}, ${status}`}
      style={[styles.chip, { backgroundColor: isMine ? "rgba(255,255,255,0.13)" : c.surfaceAlt }]}
    >
      {uploading ? (
        <UploadRing progress={item!.total ? item!.loaded / item!.total : 0} size={46} onCancel={onCancel} />
      ) : (
        <View style={[styles.icon, { backgroundColor: theme.color }]}>
          <Ionicons name={failed ? "refresh" : fileGlyph(att.name, att.mime)} size={22} color="#fff" />
          <Text style={styles.ext} numberOfLines={1}>
            {theme.label}
          </Text>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.name, { color: isMine ? "#fff" : c.text }]} numberOfLines={1}>
          {att.name || "Файл"}
        </Text>
        <Text style={[styles.size, { color: failed ? (isMine ? "#FFD6D6" : c.danger) : sub }]} numberOfLines={1}>
          {status}
        </Text>
        {uploading && (
          <View style={[styles.track, { backgroundColor: isMine ? "rgba(255,255,255,0.25)" : c.border }]}>
            <View style={[styles.fill, { width: `${Math.round((item!.total ? item!.loaded / item!.total : 0) * 100)}%`, backgroundColor: isMine ? "#fff" : c.accent }]} />
          </View>
        )}
      </View>
      {!uploading && !failed && (
        <PressableScale
          onPress={download}
          scaleTo={0.9}
          accessibilityLabel="Скачать файл"
          style={[styles.dl, { backgroundColor: isMine ? "rgba(255,255,255,0.2)" : c.accentSoft }]}
        >
          <Ionicons name="download-outline" size={18} color={isMine ? "#fff" : c.accent} />
        </PressableScale>
      )}
    </PressableScale>
  );
};

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 14, padding: 8, minWidth: 230, maxWidth: 290 },
  icon: { width: 46, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  ext: { color: "rgba(255,255,255,0.92)", fontSize: 8.5, fontWeight: "800", marginTop: 1, maxWidth: 42 },
  name: { fontSize: 14.5, fontWeight: "600" },
  size: { fontSize: 12.5, marginTop: 2 },
  track: { height: 3, borderRadius: 2, marginTop: 6, overflow: "hidden" },
  fill: { height: 3, borderRadius: 2 },
  dl: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
});
