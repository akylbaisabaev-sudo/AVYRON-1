import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import * as api from "./api";

/** Раз в несколько минут, пока приложение открыто, «толкает» соревнование: сервер сверяет сроки (закрывает запись,
 *  запускает матчи, засчитывает неявки) и рассылает накопившиеся уведомления. Без этого сроки сдвигались бы,
 *  только когда кто-нибудь откроет вкладку «Соревнование». onOrphan вызывается один раз за соревнование,
 *  если игра человека отменена и ему нужно выбрать другую. */
export const useTourneyHeartbeat = (userId: string | undefined, onOrphan?: (gameKind: string) => void) => {
  const orphanSeen = useRef<number | null>(null);
  const cb = useRef(onOrphan);
  cb.current = onOrphan;

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const beat = async () => {
      const t = await api.tourneyCurrent().catch(() => null);
      if (!alive || !t) return;
      if (t.pending_notices > 0) api.tourneyPush();
      if (t.status === "repick" && t.my?.orphan && t.id != null && orphanSeen.current !== t.id) {
        orphanSeen.current = t.id;
        cb.current?.(t.my.game_kind);
      }
    };
    const first = setTimeout(beat, 4000);
    const timer = setInterval(beat, 5 * 60 * 1000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && beat());
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
      sub.remove();
    };
  }, [userId]);
};
