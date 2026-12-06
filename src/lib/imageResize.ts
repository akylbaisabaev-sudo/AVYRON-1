import { Platform } from "react-native";

/**
 * Веб: обрезает картинку до квадрата по центру и уменьшает до size×size (JPEG).
 * Аватарка становится лёгкой (десятки КБ) и не съедает бесплатное хранилище.
 */
export const squareJpegWeb = (src: string, size = 512, quality = 0.85): Promise<Blob> =>
  new Promise((resolve, reject) => {
    if (Platform.OS !== "web") {
      reject(new Error("Доступно только в веб-версии"));
      return;
    }
    const g: any = globalThis;
    const img: any = new g.Image();
    img.onload = () => {
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        if (!side) throw new Error("Пустая картинка");
        const out = Math.min(size, side);
        const canvas: any = g.document.createElement("canvas");
        canvas.width = out;
        canvas.height = out;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Не удалось обработать картинку");
        // прозрачные PNG не должны становиться чёрными
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, out, out);
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
        canvas.toBlob((b: Blob | null) => (b ? resolve(b) : reject(new Error("Не удалось сжать картинку"))), "image/jpeg", quality);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error("Не удалось открыть картинку. Выберите JPG, PNG или WebP."));
    img.src = src;
  });

/** Веб: уменьшает картинку (длинная сторона не больше maxSide) и сохраняет как JPEG. */
export const downscaleJpegWeb = (src: string, maxSide = 1280, quality = 0.82): Promise<Blob> =>
  new Promise((resolve, reject) => {
    if (Platform.OS !== "web") {
      reject(new Error("Доступно только в веб-версии"));
      return;
    }
    const g: any = globalThis;
    const img: any = new g.Image();
    img.onload = () => {
      try {
        const w0 = img.naturalWidth;
        const h0 = img.naturalHeight;
        if (!w0 || !h0) throw new Error("Пустая картинка");
        const k = Math.min(1, maxSide / Math.max(w0, h0));
        const w = Math.round(w0 * k);
        const h = Math.round(h0 * k);
        const canvas: any = g.document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Не удалось обработать картинку");
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((b: Blob | null) => (b ? resolve(b) : reject(new Error("Не удалось сжать картинку"))), "image/jpeg", quality);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error("Не удалось открыть картинку. Выберите JPG, PNG или WebP."));
    img.src = src;
  });
