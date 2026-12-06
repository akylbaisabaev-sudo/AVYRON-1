import { StyleProp, ViewStyle } from "react-native";

export interface VideoStreamProps {
  stream?: MediaStream | null;
  /** свой поток выключаем, чтобы не слышать эхо */
  muted?: boolean;
  /** зеркалим свою камеру, как в зеркале */
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
  objectFit?: "cover" | "contain";
  /** рисуется поверх другого видео (своя картинка в углу). Телефону нужно знать порядок слоёв заранее */
  overlay?: boolean;
}
