import { Fix, GEO_TIMEOUT_MS, GeoError } from "./geoCommon";

/** Где человек находится сейчас. В браузере спрашивает его самого браузер. */
export const getCurrentFix = (): Promise<Fix> =>
  new Promise((resolve, reject) => {
    const geo: any = (globalThis as any).navigator?.geolocation;
    if (!geo) return reject(new GeoError(0));
    geo.getCurrentPosition(
      (pos: any) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err: any) => reject(new GeoError(err?.code === 1 || err?.code === 3 ? err.code : 2)),
      { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 30000 }
    );
  });
