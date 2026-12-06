import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Game, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import * as api from "../lib/api";
import { hapticImpact, hapticTap } from "../lib/haptics";
import { Ball, BALL_COLORS, H, POCKETS, R, ShotSim, simulateShot, W } from "../lib/billiards";

interface Props {
  game: Game;
  myId?: string;
  busy: boolean;
  run: (fn: () => Promise<Game>) => Promise<void>;
  nameOf: (id?: string | null) => string;
  avatarOf: (id?: string | null) => Profile | undefined;
}

const FRAME = 6; // толщина борта в пикселях
const MAX_PULL = 0.3; // оттяжка на 30% ширины стола — полная сила
const MIN_POWER = 30; // слабее не бьём: считаем, что игрок передумал

/**
 * Бильярд. Стол повёрнут вертикально, чтобы шары были крупными на телефоне: игровые координаты (x вдоль стола, y поперёк)
 * превращаются в экранные как sx = y, sy = W − x. Бьют оттяжкой: тяните палец от белого шара, как рогатку, — шар полетит
 * в обратную сторону, а чем дальше оттянули, тем сильнее удар. Удар считает телефон игрока, а соперник видит ту же картину.
 */
export const PoolArena: React.FC<Props> = ({ game, myId, busy, run, nameOf }) => {
  const { c } = useTheme();
  const { height: winH } = useWindowDimensions();
  const s = game.state || {};
  const players: string[] = Array.isArray(s.players) ? s.players : [];
  const balls: Ball[] = Array.isArray(s.balls) ? s.balls : [];
  const scores: number[] = Array.isArray(s.scores) ? s.scores : [];
  const shots = Number(s.shots) || 0;
  const last = s.last as { by?: string; a?: number; p?: number; from?: Ball[]; pk?: number[]; sc?: boolean } | null | undefined;
  const live = game.status === "playing";
  const myTurn = live && game.turn === myId;

  const [width, setWidth] = useState(0);
  const sc = useMemo(() => {
    const maxH = Math.max(320, winH - 340);
    const w = width > 0 ? width : 320;
    return Math.max(0.1, Math.min((w - FRAME * 2) / H, (maxH - FRAME * 2) / W));
  }, [width, winH]);
  const scRef = useRef(sc);
  scRef.current = sc;
  const tw = H * sc;
  const th = W * sc;

  // ---- что сейчас нарисовано на столе
  const [shown, setShown] = useState<Ball[]>(balls);
  const [animating, setAnimating] = useState(false);
  const gameRef = useRef(game);
  gameRef.current = game;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const animRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const playedRef = useRef(shots); // сколько ударов уже показано
  const pendingRef = useRef<{ shots: number; hold: Ball[] } | null>(null); // мой удар отправлен, ответа сервера ещё нет
  const [err, setErr] = useState("");

  const reconcile = useCallback(() => {
    if (animRef.current) return;
    const g = gameRef.current;
    const st = g.state || {};
    const sh = Number(st.shots) || 0;
    const lst = st.last as { by?: string; a?: number; p?: number; from?: Ball[] } | null | undefined;
    const bl: Ball[] = Array.isArray(st.balls) ? st.balls : [];
    if (pendingRef.current) {
      if (sh <= pendingRef.current.shots && g.status === "playing") return; // сервер ещё не ответил, держим расстановку после удара
      pendingRef.current = null;
    }
    if (sh > playedRef.current && lst && lst.by && lst.by !== myIdRef.current && Array.isArray(lst.from) && typeof lst.a === "number" && typeof lst.p === "number") {
      playedRef.current = sh;
      play(simulateShot(lst.from, lst.a, lst.p), null);
      return;
    }
    playedRef.current = sh;
    setShown(bl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = useCallback(
    (sim: ShotSim, hold: Ball[] | null) => {
      animRef.current = true;
      setAnimating(true);
      const t0 = Date.now();
      const total = sim.frames.length;
      const fired = new Set<number>();
      const tick = () => {
        const idx = Math.min(total - 1, Math.floor((Date.now() - t0) / 16.667));
        const f = sim.frames[idx];
        const arr: Ball[] = [];
        for (let i = 0; i < sim.ids.length; i++) {
          const id = sim.ids[i];
          const o = sim.out[id];
          if (o !== undefined && idx >= o) {
            if (!fired.has(id)) {
              fired.add(id);
              hapticImpact();
            }
            continue;
          }
          arr.push([id, f[i * 2], f[i * 2 + 1]]);
        }
        setShown(arr);
        if (idx >= total - 1) {
          rafRef.current = null;
          animRef.current = false;
          setAnimating(false);
          if (hold) setShown(hold);
          reconcile();
        } else {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [reconcile]
  );

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    []
  );
  // пришёл новый ход (или первый показ): подогнать стол под сервер или проиграть чужой удар
  useEffect(() => {
    reconcile();
  }, [game.move_no, reconcile]);

  // ---- прицел
  const [aim, setAim] = useState<{ a: number; p: number } | null>(null);
  const aimRef = useRef<{ a: number; p: number } | null>(null);
  const canAim = myTurn && !animating && !busy && width > 0;
  const canAimRef = useRef(canAim);
  canAimRef.current = canAim;
  const tableW = useRef(tw);
  tableW.current = tw;

  const shoot = useCallback(
    (a: number, p: number) => {
      const g = gameRef.current;
      const cur: Ball[] = Array.isArray(g.state?.balls) ? g.state.balls : [];
      const sim = simulateShot(cur, a, p);
      if (sim.pocketed.length > 4) {
        setErr("Слишком сильный разлёт. Ударьте чуть мягче");
        return;
      }
      setErr("");
      hapticTap();
      pendingRef.current = { shots: Number(g.state?.shots) || 0, hold: sim.final };
      play(sim, sim.final);
      run(() => api.gameMove(g.id, { act: "shot", a, p, res: sim.final }));
    },
    [play, run]
  );
  const shootRef = useRef(shoot);
  shootRef.current = shoot;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => canAimRef.current,
      onMoveShouldSetPanResponder: () => canAimRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, gs) => {
        if (!canAimRef.current) return;
        const dist = Math.hypot(gs.dx, gs.dy);
        const p = Math.round(Math.min(1, dist / (tableW.current * MAX_PULL)) * 1000);
        const a = Math.round(Math.atan2(-gs.dx, gs.dy) * 1000);
        const v = dist < 8 ? null : { a, p: Math.max(1, p) };
        aimRef.current = v;
        setAim(v);
      },
      onPanResponderRelease: () => {
        const v = aimRef.current;
        aimRef.current = null;
        setAim(null);
        if (v && v.p >= MIN_POWER && canAimRef.current) shootRef.current(v.a, v.p);
      },
      onPanResponderTerminate: () => {
        aimRef.current = null;
        setAim(null);
      },
    })
  ).current;

  // ---- координаты на экране
  const px = (x: number, y: number) => ({ x: y * sc, y: (W - x) * sc });
  const cue = shown.find((b) => b[0] === 0);
  const dirL = aim ? { x: Math.cos(aim.a / 1000), y: Math.sin(aim.a / 1000) } : null;

  // первая точка касания: до борта или до чужого шара
  const ray = useMemo(() => {
    if (!cue || !dirL) return null;
    let t = Infinity;
    const tx = dirL.x > 0 ? (W - R - cue[1]) / dirL.x : dirL.x < 0 ? (R - cue[1]) / dirL.x : Infinity;
    const ty = dirL.y > 0 ? (H - R - cue[2]) / dirL.y : dirL.y < 0 ? (R - cue[2]) / dirL.y : Infinity;
    t = Math.min(tx, ty);
    for (const b of shown) {
      if (b[0] === 0) continue;
      const fx = b[1] - cue[1];
      const fy = b[2] - cue[2];
      const proj = fx * dirL.x + fy * dirL.y;
      if (proj <= 0) continue;
      const d2 = fx * fx + fy * fy - proj * proj;
      if (d2 > 4 * R * R) continue;
      const hit = proj - Math.sqrt(4 * R * R - d2);
      if (hit > 0 && hit < t) t = hit;
    }
    return { t: Math.max(0, t), x: cue[1] + dirL.x * Math.max(0, t), y: cue[2] + dirL.y * Math.max(0, t) };
  }, [cue?.[1], cue?.[2], aim?.a, shown]);

  const left = shown.filter((b) => b[0] !== 0).length;
  const myIdx = myId ? players.indexOf(myId) : -1;
  const lastText = (() => {
    if (!last || !last.by) return "";
    const who = last.by === myId ? "Вы" : nameOf(last.by);
    const n = Array.isArray(last.pk) ? last.pk.length : 0;
    if (last.sc) return `${who}: белый шар в лузе, минус очко${n ? ` (забито: ${n})` : ""}`;
    if (n > 0) return `${who}: забито ${n}${last.by === myId ? ". Бейте ещё" : ""}`;
    return `${who}: мимо`;
  })();
  const tw2 = tw + FRAME * 2;

  if (!balls.length && !shown.length) return null;

  const stickLen = 760;
  const stickAngle = aim ? (() => {
    // направление удара на экране: логический вектор (dx, dy) → экранный (dy, −dx)
    const sx = dirL!.y;
    const sy = -dirL!.x;
    return Math.atan2(sy, sx);
  })() : 0;

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={styles.scoreRow}>
        {players.map((id, i) => (
          <View key={id} style={[styles.score, { backgroundColor: c.surfaceAlt, borderColor: live && game.turn === id ? c.accent : "transparent" }]}>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: c.text, fontWeight: "700", fontSize: 14, flexShrink: 1 }}>
              {id === myId ? "Вы" : nameOf(id)}
            </Text>
            <Text allowFontScaling={false} style={{ color: c.accent, fontWeight: "800", fontSize: 20 }}>
              {Number(scores[i]) || 0}
            </Text>
          </View>
        ))}
      </View>

      <View style={{ alignItems: "center" }}>
        <View
          {...pan.panHandlers}
          style={[
            styles.frame,
            { width: tw2, height: th + FRAME * 2, borderColor: canAim ? c.accent : "#4A2E16" },
            Platform.OS === "web" ? ({ touchAction: "none", userSelect: "none", cursor: canAim ? "grab" : "default" } as any) : null,
          ]}
        >
          <View style={[styles.felt, { width: tw, height: th }]} pointerEvents="none">
            {POCKETS.map(([x, y, pr], i) => {
              const p = px(x, y);
              const rr = pr * sc * 0.95;
              return <View key={i} style={{ position: "absolute", left: p.x - rr, top: p.y - rr, width: rr * 2, height: rr * 2, borderRadius: rr, backgroundColor: "#0B0F0C" }} />;
            })}
            {/* линия «головы» стола */}
            <View style={{ position: "absolute", left: 0, right: 0, top: (W - 650) * sc, height: 1, backgroundColor: "rgba(255,255,255,0.12)" }} />

            {aim && cue && ray && dirL && (
              <>
                {/* кий: уходит назад от белого шара и отъезжает тем дальше, чем сильнее оттяжка */}
                {(() => {
                  const back = (R + 20 + (aim.p / 1000) * 260) * sc;
                  const cp = px(cue[1], cue[2]);
                  const ux = Math.cos(stickAngle);
                  const uy = Math.sin(stickAngle);
                  const len = stickLen * sc;
                  const midx = cp.x - ux * (back + len / 2);
                  const midy = cp.y - uy * (back + len / 2);
                  return (
                    <View
                      style={{
                        position: "absolute",
                        left: midx - len / 2,
                        top: midy - 3.5,
                        width: len,
                        height: 7,
                        borderRadius: 4,
                        backgroundColor: "#D8B26B",
                        borderRightWidth: 3,
                        borderRightColor: "#3B2A18",
                        transform: [{ rotate: `${stickAngle}rad` }],
                      }}
                    />
                  );
                })()}
                {(() => {
                  const a = px(cue[1], cue[2]);
                  const b = px(ray.x, ray.y);
                  const len = Math.hypot(b.x - a.x, b.y - a.y);
                  const ang = Math.atan2(b.y - a.y, b.x - a.x);
                  const midx = (a.x + b.x) / 2;
                  const midy = (a.y + b.y) / 2;
                  return (
                    <>
                      <View style={{ position: "absolute", left: midx - len / 2, top: midy - 1, width: len, height: 2, backgroundColor: "rgba(255,255,255,0.55)", transform: [{ rotate: `${ang}rad` }] }} />
                      <View style={{ position: "absolute", left: b.x - R * sc, top: b.y - R * sc, width: R * 2 * sc, height: R * 2 * sc, borderRadius: R * sc, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.7)" }} />
                    </>
                  );
                })()}
              </>
            )}

            {shown.map((b) => {
              const p = px(b[1], b[2]);
              const d = R * 2 * sc;
              const color = BALL_COLORS[b[0]] || "#fff";
              return (
                <View key={b[0]} style={{ position: "absolute", left: p.x - d / 2, top: p.y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: color, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 }}>
                  {b[0] > 0 && (
                    <View style={{ width: d * 0.5, height: d * 0.5, borderRadius: d * 0.25, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}>
                      <Text allowFontScaling={false} style={{ color: "#111", fontSize: Math.max(7, d * 0.34), fontWeight: "800", includeFontPadding: false }}>
                        {b[0]}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </View>

      <View style={{ minHeight: 44, marginTop: 10, alignItems: "center", justifyContent: "center" }}>
        {aim ? (
          <Text allowFontScaling={false} style={{ color: aim.p >= MIN_POWER ? c.accent : c.textMuted, fontWeight: "800", fontSize: 15 }}>
            Сила {Math.round(aim.p / 10)}%{aim.p < MIN_POWER ? " · слишком слабо" : " · отпустите, чтобы ударить"}
          </Text>
        ) : (
          <Text maxFontSizeMultiplier={1.2} style={{ color: myTurn && !animating ? c.text : c.textSecondary, fontWeight: myTurn ? "700" : "500", fontSize: 14, textAlign: "center" }}>
            {myTurn && !animating ? "Потяните от белого шара назад, как рогатку: шар полетит в обратную сторону" : live ? (animating ? "Шары катятся…" : `Бьёт ${nameOf(game.turn)}`) : ""}
          </Text>
        )}
        {!!err && <Text style={{ color: c.danger, fontSize: 13, marginTop: 4 }}>{err}</Text>}
        {!!lastText && !aim && (
          <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 13, marginTop: 4, textAlign: "center" }}>
            {lastText}
          </Text>
        )}
        <Text maxFontSizeMultiplier={1.2} style={{ color: c.textMuted, fontSize: 12, marginTop: 4 }}>
          Шаров на столе: {left} · удар {Math.min(70, shots + (live ? 1 : 0))} из 70{myIdx >= 0 ? "" : " · вы наблюдаете"}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch" },
  scoreRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  score: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: 14, borderWidth: 2, paddingHorizontal: 14, height: 46 },
  frame: { backgroundColor: "#6B4423", borderRadius: 16, borderWidth: 2, padding: FRAME, overflow: "hidden" },
  felt: { backgroundColor: "#146B3A", borderRadius: 8, overflow: "hidden" },
});
