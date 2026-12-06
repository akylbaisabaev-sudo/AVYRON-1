import { Platform } from "react-native";

/**
 * iPhone (Safari и AVYRON с домашнего экрана): клавиатура не уменьшает страницу, а закрывает её низ,
 * и поле ввода оказывается под клавиатурой. Здесь следим за видимой частью экрана (visualViewport)
 * и подгоняем под неё высоту страницы. Остальные устройства и компьютер не затрагиваются.
 */
export const installIosViewportFix = (): (() => void) => {
  if (Platform.OS !== "web") return () => {};
  const g: any = globalThis;
  const doc = g.document;
  const vv = g.visualViewport;
  if (!doc || !vv) return () => {};
  const ua: string = g.navigator?.userAgent || "";
  const touchMac = /Macintosh/.test(ua) && (g.navigator?.maxTouchPoints || 0) > 1;
  if (!(/iPad|iPhone|iPod/.test(ua) || touchMac)) return () => {};

  const root = doc.documentElement;
  root.classList.add("nova-ios");
  let raf = 0;
  const apply = () => {
    raf = 0;
    root.style.setProperty("--nova-vh", `${Math.round(vv.height)}px`);
    root.style.setProperty("--nova-vtop", `${Math.round(vv.offsetTop)}px`);
  };
  const schedule = () => {
    if (!raf) raf = g.requestAnimationFrame(apply);
  };
  apply();
  vv.addEventListener("resize", schedule);
  vv.addEventListener("scroll", schedule);
  g.addEventListener("orientationchange", schedule);
  return () => {
    vv.removeEventListener("resize", schedule);
    vv.removeEventListener("scroll", schedule);
    g.removeEventListener("orientationchange", schedule);
    root.classList.remove("nova-ios");
    root.style.removeProperty("--nova-vh");
    root.style.removeProperty("--nova-vtop");
  };
};
