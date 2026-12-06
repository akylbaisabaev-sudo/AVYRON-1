import * as Location from "expo-location";
import { Fix, GEO_TIMEOUT_MS, GeoError } from "./geoCommon";
import type * as Web from "./geo";
import type * as Self from "./geo.native";

type Assert<T extends true> = T;
export type _SameApiAsWeb = Assert<typeof Self extends typeof Web ? true : false>;

/** Где человек находится сейчас: просим доступ у телефона и ждём точку не дольше двенадцати секунд. */
export const getCurrentFix = async (): Promise<Fix> => {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new GeoError(1);
  if (!(await Location.hasServicesEnabledAsync())) throw new GeoError(2);

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new GeoError(3)), GEO_TIMEOUT_MS);
      }),
    ]);
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined };
  } catch (err) {
    throw err instanceof GeoError ? err : new GeoError(2);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
