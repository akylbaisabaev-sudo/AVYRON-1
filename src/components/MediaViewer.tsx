import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconButton } from "./IconButton";
import { useToast } from "../context/ToastContext";
import { downloadAttachment } from "../lib/download";
import { VideoSurface } from "./VideoSurface";
import { ZoomableImage } from "./ZoomableImage";

export interface ViewerItem {
  id: string;
  type: "image" | "video";
  url: string;
  name?: string;
  /** кто отправил и когда — подпись сверху */
  author?: string;
  time?: string;
}

interface Props {
  items: ViewerItem[];
  /** индекс открытого элемента; null — просмотрщик закрыт */
  index: number | null;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** «Смотреть вместе»: кнопка у видео; без этой функции кнопки нет */
  onWatch?: (item: ViewerItem) => void;
}

const MAX_ZOOM = 6;

/**
 * Полноэкранный просмотр фото и видео чата.
 * ← → (и свайп) — соседние, Esc — закрыть, колесо и клик — приближение, перетаскивание — сдвиг, кнопка — скачать оригинал.
 * На телефоне фото приближают щипком и двойным касанием (ZoomableImage). У видео свой плеер: перемотка, громкость, полный экран.
 */
export const MediaViewer: React.FC<Props> = ({ items, index, onIndex, onClose, onWatch }) => {
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const { showToast } = useToast();
  const open = index != null && index >= 0 && index < items.length;
  const cur = open ? items[index!] : null;
  /** состояние загрузки текущего файла: пока грузится — кружок, не загрузился — понятное сообщение */
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => setLoadState("loading"), [cur?.id]);
  const stageRef = useRef<any>(null);
  const imgRef = useRef<any>(null);
  const zoom = useRef({ s: 1, x: 0, y: 0 });
  const live = useRef({ cur, index, count: items.length, onIndex, onClose });
  live.current = { cur, index, count: items.length, onIndex, onClose };

  const applyZoom = (dragging = false) => {
    const el = imgRef.current;
    if (!el) return;
    const z = zoom.current;
    el.style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
    el.style.cursor = z.s > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in";
  };

  // новое фото — приближение сбрасываем, соседние картинки подгружаем заранее
  useEffect(() => {
    zoom.current = { s: 1, x: 0, y: 0 };
    applyZoom();
    if (!open || Platform.OS !== "web") return;
    [index! - 1, index! + 1].forEach((i) => {
      const it = items[i];
      if (it && it.type === "image") {
        try {
          const im = new (globalThis as any).Image();
          im.src = it.url;
        } catch {}
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, open]);

  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    const doc: any = (globalThis as any).document;
    const go = (d: number) => {
      const { index: i, count, onIndex: set } = live.current;
      const next = (i ?? 0) + d;
      if (next >= 0 && next < count) set(next);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        live.current.onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        go(1);
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [open]);

  // приближение и перетаскивание фото, свайп между элементами
  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    const stage: HTMLElement | null = stageRef.current;
    if (!stage) return;
    const z = zoom.current;

    const zoomAt = (clientX: number, clientY: number, next: number) => {
      const r = stage.getBoundingClientRect();
      const px = clientX - (r.left + r.width / 2) - z.x;
      const py = clientY - (r.top + r.height / 2) - z.y;
      const s = Math.max(1, Math.min(MAX_ZOOM, next));
      const k = s / z.s;
      z.x -= px * (k - 1);
      z.y -= py * (k - 1);
      z.s = s;
      if (s <= 1.001) {
        z.s = 1;
        z.x = 0;
        z.y = 0;
      }
      applyZoom();
    };

    const onWheel = (e: WheelEvent) => {
      if (live.current.cur?.type !== "image") return;
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, z.s * (e.deltaY < 0 ? 1.18 : 1 / 1.18));
    };

    let down: { x: number; y: number; moved: boolean; onImg: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // на телефоне — свайп ниже
      down = { x: e.clientX, y: e.clientY, moved: false, onImg: e.target === imgRef.current };
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true;
      if (z.s > 1 && down.moved) {
        z.x += dx;
        z.y += dy;
        down.x = e.clientX;
        down.y = e.clientY;
        applyZoom(true);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const d = down;
      down = null;
      applyZoom(false);
      if (d.moved) return;
      if (d.onImg && live.current.cur?.type === "image") zoomAt(e.clientX, e.clientY, z.s > 1 ? 1 : 2.6);
      else if (e.target === stage && z.s === 1) live.current.onClose();
    };

    let tx: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      tx = e.touches.length === 1 ? e.touches[0].clientX : null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (tx == null || z.s !== 1) return;
      const dx = (e.changedTouches[0]?.clientX ?? tx) - tx;
      tx = null;
      if (Math.abs(dx) < 70) return;
      const { index: i, count, onIndex: set } = live.current;
      const next = (i ?? 0) + (dx < 0 ? 1 : -1);
      if (next >= 0 && next < count) set(next);
    };

    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("pointerdown", onDown);
    stage.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    stage.addEventListener("touchstart", onTouchStart, { passive: true });
    stage.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      stage.removeEventListener("wheel", onWheel);
      stage.removeEventListener("pointerdown", onDown);
      stage.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchend", onTouchEnd);
    };
  }, [open]);

  if (!open || !cur) return null;
  const hasPrev = index! > 0;
  const hasNext = index! < items.length - 1;

  const download = () => {
    if (!downloadAttachment(cur.url, cur.name)) showToast("Не удалось скачать файл", "alert-circle");
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {Platform.OS === "web" ? (
          React.createElement(
            "div",
            {
              ref: stageRef,
              style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", touchAction: "pan-y", userSelect: "none" },
            },
            cur.type === "image"
              ? React.createElement("img", {
                  key: `${cur.id}:${retry}`,
                  ref: imgRef,
                  src: cur.url,
                  alt: cur.name || "Фото",
                  draggable: false,
                  onLoad: () => setLoadState("ready"),
                  onError: () => setLoadState("error"),
                  style: { maxWidth: "100%", maxHeight: "100%", objectFit: "contain", cursor: "zoom-in", willChange: "transform", transition: "none", display: loadState === "error" ? "none" : undefined },
                })
              : React.createElement("video", {
                  key: `${cur.id}:${retry}`,
                  src: cur.url,
                  controls: true,
                  autoPlay: true,
                  playsInline: true,
                  onLoadedData: () => setLoadState("ready"),
                  onError: () => setLoadState("error"),
                  style: { maxWidth: "100%", maxHeight: "100%", background: "#000", outline: "none", display: loadState === "error" ? "none" : undefined },
                })
          )
        ) : cur.type === "image" ? (
          <ZoomableImage
            key={`${cur.id}:${retry}`}
            uri={cur.url}
            onLoad={() => setLoadState("ready")}
            onError={() => setLoadState("error")}
            onSwipe={(dir) => (dir > 0 ? hasNext && onIndex(index! + 1) : hasPrev && onIndex(index! - 1))}
            onTap={onClose}
          />
        ) : (
          <VideoSurface
            key={`${cur.id}:${retry}`}
            uri={cur.url}
            fit="contain"
            controls
            autoPlay
            onDuration={() => setLoadState("ready")}
            onError={() => setLoadState("error")}
          />
        )}

        {loadState === "loading" && (
          <View pointerEvents="none" style={styles.center}>
            <ActivityIndicator color="#fff" />
          </View>
        )}
        {loadState === "error" && (
          <View pointerEvents="box-none" style={styles.center}>
            <Ionicons name={cur.type === "video" ? "videocam-off-outline" : "image-outline"} size={44} color="rgba(255,255,255,0.55)" />
            <Text style={styles.errTitle}>{cur.type === "video" ? "Не удалось загрузить видео" : "Не удалось загрузить фото"}</Text>
            <Text style={styles.errSub}>Проверьте соединение: файл мог быть удалён или недоступен</Text>
            <Pressable onPress={() => { setRetry((r) => r + 1); setLoadState("loading"); }} style={styles.errBtn} accessibilityLabel="Повторить">
              <Text style={{ color: "#fff", fontWeight: "700" }}>Повторить</Text>
            </Pressable>
          </View>
        )}

        {/* верхняя панель */}
        <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <View style={{ flex: 1, minWidth: 0, paddingLeft: 14 }}>
            <Text style={styles.title} numberOfLines={1}>
              {cur.author || "Медиа"}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {[cur.time, items.length > 1 ? `${index! + 1} из ${items.length}` : ""].filter(Boolean).join(" · ")}
            </Text>
          </View>
          {cur.type === "video" && !!onWatch && (
            <Pressable onPress={() => onWatch(cur)} style={styles.watchBtn} accessibilityLabel="Смотреть вместе с собеседником">
              <Ionicons name="people" size={17} color="#fff" />
              <Text style={styles.watchTxt} numberOfLines={1}>
                {screenW < 430 ? "Вместе" : "Смотреть вместе"}
              </Text>
            </Pressable>
          )}
          <IconButton name="download-outline" size={23} color="#fff" onPress={download} accessibilityLabel="Скачать оригинал" />
          <IconButton name="close" size={26} color="#fff" onPress={onClose} accessibilityLabel="Закрыть" />
        </View>

        {hasPrev && (
          <Pressable onPress={() => onIndex(index! - 1)} style={[styles.arrow, { left: 14 }]} accessibilityLabel="Предыдущее">
            <Ionicons name="chevron-back" size={26} color="#fff" />
          </Pressable>
        )}
        {hasNext && (
          <Pressable onPress={() => onIndex(index! + 1)} style={[styles.arrow, { right: 14 }]} accessibilityLabel="Следующее">
            <Ionicons name="chevron-forward" size={26} color="#fff" />
          </Pressable>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "rgba(4,4,10,0.95)" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingBottom: 10, paddingRight: 6, backgroundColor: "rgba(0,0,0,0.38)" },
  title: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
  sub: { color: "rgba(255,255,255,0.72)", fontSize: 12.5, marginTop: 1 },
  watchBtn: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: "rgba(139,124,255,0.85)", marginRight: 4 },
  watchTxt: { color: "#fff", fontWeight: "700", fontSize: 13.5 },
  arrow: {
    position: "absolute",
    top: "50%",
    marginTop: -24,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  center: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  errTitle: { color: "#fff", fontSize: 16, fontWeight: "700", marginTop: 12, textAlign: "center" },
  errSub: { color: "rgba(255,255,255,0.65)", fontSize: 13.5, marginTop: 6, textAlign: "center" },
  errBtn: { marginTop: 16, paddingHorizontal: 20, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
});
