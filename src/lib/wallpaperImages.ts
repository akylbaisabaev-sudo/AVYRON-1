import type { ImageSourcePropType } from "react-native";
import type { WallpaperId } from "./wallpapers";

/** Готовые картинки тем фона: вертикальная (телефон), широкая (компьютер) и маленькое превью для выбора. */
export interface WallpaperImages {
  tall: ImageSourcePropType;
  wide: ImageSourcePropType;
  thumb: ImageSourcePropType;
}

export const WALLPAPER_IMAGES: Partial<Record<WallpaperId, WallpaperImages>> = {
  nebula: {
    tall: require("../../assets/wallpapers/wp-nebula.jpg"),
    wide: require("../../assets/wallpapers/wp-nebula-wide.jpg"),
    thumb: require("../../assets/wallpapers/wp-nebula-thumb.jpg"),
  },
  orbital: {
    tall: require("../../assets/wallpapers/wp-orbital.jpg"),
    wide: require("../../assets/wallpapers/wp-orbital-wide.jpg"),
    thumb: require("../../assets/wallpapers/wp-orbital-thumb.jpg"),
  },
  grid: {
    tall: require("../../assets/wallpapers/wp-grid.jpg"),
    wide: require("../../assets/wallpapers/wp-grid-wide.jpg"),
    thumb: require("../../assets/wallpapers/wp-grid-thumb.jpg"),
  },
  void: {
    tall: require("../../assets/wallpapers/wp-void.jpg"),
    wide: require("../../assets/wallpapers/wp-void-wide.jpg"),
    thumb: require("../../assets/wallpapers/wp-void-thumb.jpg"),
  },
  cosmic: {
    tall: require("../../assets/chat-bg-portrait.jpg"),
    wide: require("../../assets/chat-bg.jpg"),
    thumb: require("../../assets/wallpapers/wp-cosmic-thumb.jpg"),
  },
};
