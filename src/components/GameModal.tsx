import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, BackHandler, Modal, PanResponder, Platform, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { Game, GameKind, Profile } from "../types";
import { useTheme } from "../theme/ThemeContext";
import { PressableScale } from "./PressableScale";
import { GradientButton } from "./GradientButton";
import { Avatar } from "./Avatar";
import { BattleshipArena } from "./BattleshipArena";
import { ChessArena } from "./ChessArena";
import { CardsArena } from "./CardsArena";
import { DurakArena } from "./DurakArena";
import { QuizArena } from "./QuizArena";
import { MafiaArena } from "./MafiaArena";
import { ReactArena } from "./ReactArena";
import { RaceArena } from "./RaceArena";
import { PoolArena } from "./PoolArena";
import { StoryArena } from "./StoryArena";
import { PartyPlayers } from "./PartyPlayers";
import { GameLobby } from "./GameLobby";
import { GameResultCard } from "./GameResultCard";
import * as api from "../lib/api";
import { publishGame, refreshGame, useGame } from "../lib/gameStore";
import { gameIsOver, gameMeta, gamePlayers, gameStatusText, isPartyKind } from "../lib/games";
import { pushGameTurn } from "../lib/push";
import { hapticTap } from "../lib/haptics";

interface Props {
  /** какую игру показать (пусто — окно закрыто) */
  gameId: string | null;
  myId?: string;
  /** участники чата: нужны для имён и аватарок игроков */
  members: Profile[];
  onClose: () => void;
  /** «Сыграть ещё»: создать новую игру того же вида в этом чате */
  onRematch?: (kind: GameKind) => void;
}

const X_COLOR = "#7C5CFF";
const O_COLOR = "#EC4899";
const INK = "#1b1b1b";

const errText = (e: any) => (e?.code === "P0001" && e?.message ? String(e.message) : "Не получилось. Проверьте интернет и попробуйте ещё раз");

/** Окно игры на весь экран. Закрывается кнопкой «назад», как остальные окна. */
export const GameModal: React.FC<Props> = ({ gameId, myId, members, onClose, onRematch }) => {
  // Кнопка «назад» на Android закрывает только игру: без этого событие доходило до экрана чата и выкидывало в список чатов
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!gameId || Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, [gameId]);
  return (
  <Modal visible={!!gameId} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    {/* своё окно Android: отступы под системные панели считаем внутри него, иначе кнопки уходят под навигацию */}
    <SafeAreaProvider>
      {!!gameId && <GameBody gameId={gameId} myId={myId} members={members} onClose={onClose} onRematch={onRematch} />}
    </SafeAreaProvider>
  </Modal>
  );
};

const GameBody: React.FC<Omit<Props, "gameId"> & { gameId: string }> = ({ gameId, myId, members, onClose, onRematch }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // на Android панель навигации (кнопки или жест-полоса) рисуется поверх окна: если система не сообщила её высоту, берём запас
  const bottomPad = Platform.OS === "android" ? (insets.bottom > 0 ? insets.bottom + 8 : 48) : Math.max(insets.bottom, 12);
  // то же сверху: иначе кнопка «закрыть» оказывается под строкой состояния и до неё не добраться
  const topPad = Platform.OS === "android" ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top;
  // свайп вниз по шапке закрывает игру
  const dragY = useRef(new Animated.Value(0)).current;
  const closeNow = useRef(onClose);
  closeNow.current = onClose;
  const winH = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 110 || g.vy > 1) {
          Animated.timing(dragY, { toValue: winH.current || 800, duration: 180, useNativeDriver: true }).start(() => closeNow.current());
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
    })
  ).current;
  const { width, height } = useWindowDimensions();
  winH.current = height;
  const { game, loading, missing } = useGame(gameId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  // нужен, чтобы вовремя показать «исключить молчуна»: часы тикают, только пока идёт игра для компании
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!game || game.status !== "playing" || !isPartyKind(game.kind)) return;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [game?.status, game?.kind]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Страховка: если сообщение по realtime потерялось, состояние всё равно подтянется.
  useEffect(() => {
    if (!game || gameIsOver(game)) return;
    const t = setInterval(() => refreshGame(gameId).catch(() => null), 6000);
    return () => clearInterval(t);
  }, [gameId, game?.status]);

  // Новый ход пришёл с сервера: «призрак» нашей клетки больше не нужен.
  useEffect(() => {
    setPending(null);
  }, [game?.move_no]);

  const run = useCallback(
    async (fn: () => Promise<Game>) => {
      setBusy(true);
      setErr("");
      try {
        const g = await fn();
        publishGame(g);
        pushGameTurn(g.id);
      } catch (e: any) {
        if (alive.current) setErr(errText(e));
        setPending(null);
        refreshGame(gameId).catch(() => null);
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [gameId]
  );

  const meta = gameMeta(game?.kind);
  const ttt = !game || game.kind === "tictactoe";
  const chess = game?.kind === "chess";
  const nameOf = (id?: string | null) => (!id ? "—" : id === myId ? "Вы" : members.find((m) => m.id === id)?.display_name || "Игрок");
  const avatarOf = (id?: string | null) => members.find((m) => m.id === id);
  const st = gameStatusText(game, myId);
  const iAmHost = !!game && game.host_id === myId;
  const iAmGuest = !!game && game.guest_id === myId;
  const party = isPartyKind(game?.kind);
  const plist = gamePlayers(game);
  const minPlayers = Number(game?.state?.min) || 2;
  const iAmPlayer = party ? !!myId && plist.includes(myId) : iAmHost || iAmGuest;
  const myTurn = !!game && game.status === "playing" && game.turn === myId;
  const kickable = party && !!game && game.status === "playing" && !!game.turn && iAmPlayer && !myTurn && now - Date.parse(game.updated_at) > 90_000;

  const board: string = (game?.state?.b as string) || ".........";
  const line: number[] = Array.isArray(game?.state?.line) ? game!.state.line : [];
  const myMark = iAmHost ? "X" : "O";

  const size = Math.max(210, Math.min(width - 40, height * 0.46, 380));
  const gap = 8;
  const cell = (size - gap * 2) / 3;

  const press = (i: number) => {
    if (!game || !myTurn || busy || board[i] !== ".") return;
    hapticTap();
    setPending(i);
    run(() => api.gameMove(game.id, { cell: i }));
  };

  const toneColor = st.tone === "mine" ? c.accent : st.tone === "good" ? "#16A34A" : st.tone === "bad" ? c.danger : c.textSecondary;

  const player = (id: string | null, mark?: "X" | "O" | "W" | "B") => {
    const p = avatarOf(id);
    const active = !!game && game.status === "playing" && game.turn === id;
    return (
      <View style={[styles.player, { backgroundColor: c.surfaceAlt, borderColor: active ? c.accent : "transparent" }]}>
        <View>
          <Avatar url={p?.avatar_url} name={nameOf(id)} size={40} />
          {(mark === "W" || mark === "B") && (
            <View style={[styles.markBadge, { backgroundColor: mark === "W" ? "#fff" : INK, borderWidth: 1.5, borderColor: mark === "W" ? INK : "#fff" }]}>
              <MaterialCommunityIcons name="chess-king" size={12} color={mark === "W" ? INK : "#fff"} />
            </View>
          )}
          {(mark === "X" || mark === "O") && (
            <View style={[styles.markBadge, { backgroundColor: mark === "X" ? X_COLOR : O_COLOR }]}>
              <Text allowFontScaling={false} style={styles.markBadgeText}>
                {mark}
              </Text>
            </View>
          )}
        </View>
        <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: id ? c.text : c.textMuted, fontWeight: "600", fontSize: 14, marginTop: 6, maxWidth: 120 }}>
          {id ? nameOf(id) : "Ждём соперника"}
        </Text>
      </View>
    );
  };

  return (
    <Animated.View style={[styles.root, { backgroundColor: c.bg, paddingTop: topPad, paddingBottom: bottomPad, transform: [{ translateY: dragY }] }]}>
      <View style={styles.header} {...pan.panHandlers}>
        <PressableScale onPress={onClose} scaleTo={0.9} accessibilityLabel="Закрыть игру" style={styles.back}>
          <Ionicons name="chevron-back" size={26} color={c.text} />
        </PressableScale>
        <Text maxFontSizeMultiplier={1.2} style={[styles.headerTitle, { color: c.text }]} numberOfLines={1}>
          {meta.title}
        </Text>
        <PressableScale onPress={onClose} scaleTo={0.9} accessibilityLabel="Закрыть" style={styles.back}>
          <Ionicons name="close" size={24} color={c.textSecondary} />
        </PressableScale>
      </View>

      {loading && !game ? (
        <View style={styles.center}>
          <ActivityIndicator color={c.accent} />
        </View>
      ) : missing || !game ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={40} color={c.textMuted} />
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "600", marginTop: 10 }}>Игра недоступна</Text>
          <Text style={{ color: c.textSecondary, textAlign: "center", marginTop: 6, paddingHorizontal: 30 }}>
            Возможно, её удалили, или она была в другом чате.
          </Text>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {game.status === "waiting" ? (
            <GameLobby game={game} nameOf={nameOf} avatarOf={avatarOf} />
          ) : (
          <>
          {party ? (
            // в мафии после старта игроки показаны в самой арене (кто жив, роли, голоса)
            game.kind === "mafia" || game.kind === "pool" ? null : <PartyPlayers game={game} nameOf={nameOf} avatarOf={avatarOf} />
          ) : (
            <View style={styles.players}>
              {player(game.host_id, ttt ? "X" : chess ? "W" : undefined)}
              <Text style={{ color: c.textMuted, fontWeight: "700", fontSize: 15 }}>против</Text>
              {player(game.guest_id, ttt ? "O" : chess ? "B" : undefined)}
            </View>
          )}

          {game.status === "finished" && iAmPlayer && !!myId ? (
            <GameResultCard
              game={game}
              myId={myId}
              text={party && game.kind !== "mafia" && game.kind !== "story" && !!game.winner && game.winner !== myId ? `Победил(а) ${nameOf(game.winner)}` : st.text}
              tone={st.tone}
            />
          ) : (
          !(game.kind === "mafia" && game.status === "playing") && (
          <View style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
            <Text maxFontSizeMultiplier={1.2} style={{ color: toneColor, fontWeight: "700", fontSize: 16 }}>
              {game.kind === "mafia"
                ? st.text
                : game.kind === "durak" && game.status === "finished" && !!game.state?.fool && game.state.fool !== myId
                ? `Дурак: ${nameOf(game.state.fool)}`
                : party && game.kind !== "durak" && game.status === "finished" && !!game.winner && game.winner !== myId
                ? `Победил(а) ${nameOf(game.winner)}`
                : party && game.status === "playing" && !myTurn && !!game.turn
                ? `Ходит: ${nameOf(game.turn)}`
                : game.status === "finished" && !iAmPlayer && game.result !== "draw"
                ? `Победил(а) ${nameOf(game.winner)}`
                : st.text}
            </Text>
          </View>
          )
          )}

          {game.kind === "battleship" ? (
            <BattleshipArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} />
          ) : game.kind === "mafia" ? (
            <MafiaArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "react" ? (
            <ReactArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "race" ? (
            <RaceArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "pool" ? (
            <PoolArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "story" ? (
            <StoryArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "quiz" ? (
            <QuizArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "cards" ? (
            <CardsArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : game.kind === "durak" ? (
            <DurakArena game={game} myId={myId} busy={busy} run={run} nameOf={nameOf} avatarOf={avatarOf} />
          ) : chess ? (
            <ChessArena game={game} myId={myId} busy={busy} run={run} />
          ) : (
            <View style={{ width: size, height: size, flexDirection: "row", flexWrap: "wrap", gap }}>
              {Array.from({ length: 9 }, (_, i) => {
                const mark = board[i] !== "." ? board[i] : pending === i ? myMark : "";
                const ghost = board[i] === "." && pending === i;
                const win = line.includes(i);
                const canTap = myTurn && !busy && board[i] === ".";
                return (
                  <PressableScale
                    key={i}
                    disabled={!canTap}
                    onPress={() => press(i)}
                    scaleTo={0.94}
                    accessibilityLabel={`Клетка ${i + 1}${mark ? `, ${mark === "X" ? "крестик" : "нолик"}` : ", пусто"}`}
                    style={[
                      styles.cell,
                      {
                        width: cell,
                        height: cell,
                        backgroundColor: win ? c.accentSoft : c.surfaceAlt,
                        borderColor: win ? c.accent : canTap ? c.border : "transparent",
                      },
                    ]}
                  >
                    {!!mark && (
                      <Text
                        allowFontScaling={false}
                        style={{ fontSize: cell * 0.62, fontWeight: "800", color: mark === "X" ? X_COLOR : O_COLOR, opacity: ghost ? 0.45 : 1, includeFontPadding: false, lineHeight: cell * 0.75 }}
                      >
                        {mark === "X" ? "✕" : "◯"}
                      </Text>
                    )}
                  </PressableScale>
                );
              })}
            </View>
          )}

          </>
          )}

          {!!err && <Text style={{ color: c.danger, textAlign: "center", marginTop: 14, paddingHorizontal: 20 }}>{err}</Text>}
          {!iAmPlayer && game.status === "playing" && (
            <Text style={{ color: c.textSecondary, marginTop: 14 }}>Вы наблюдаете за игрой</Text>
          )}
        </ScrollView>
      )}

      {!!game && !missing && (
        <View style={styles.footer}>
          {game.status === "waiting" && (party ? !iAmPlayer : !iAmHost) && (
            <GradientButton title="Присоединиться" icon="game-controller" loading={busy} onPress={() => run(() => api.gameJoin(game.id))} style={{ alignSelf: "stretch" }} />
          )}
          {game.status === "waiting" && iAmHost && party && (
            <>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.textSecondary, textAlign: "center", marginBottom: 10 }}>
                {plist.length < minPlayers ? "Ждём игроков: они нажимают «Играть» в чате" : "Когда все соберутся, нажмите «Начать игру»"}
              </Text>
              <GradientButton
                title="Начать игру"
                icon="play"
                disabled={plist.length < minPlayers}
                loading={busy}
                onPress={() => run(() => api.partyStart(game.id))}
                style={{ alignSelf: "stretch", marginBottom: 10 }}
              />
              <PressableScale onPress={() => run(() => api.gameCancel(game.id))} disabled={busy} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.danger, fontWeight: "700", fontSize: 15 }}>Отменить игру</Text>
              </PressableScale>
            </>
          )}
          {game.status === "waiting" && iAmHost && !party && (
            <>
              <Text style={{ color: c.textSecondary, textAlign: "center", marginBottom: 10 }}>Соперник должен нажать «Играть» в чате</Text>
              <PressableScale onPress={() => run(() => api.gameCancel(game.id))} disabled={busy} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.danger, fontWeight: "700", fontSize: 15 }}>Отменить игру</Text>
              </PressableScale>
            </>
          )}
          {game.status === "waiting" && party && iAmPlayer && !iAmHost && (
            <>
              <Text style={{ color: c.textSecondary, textAlign: "center", marginBottom: 10 }}>Ждём, пока создатель начнёт игру</Text>
              <PressableScale onPress={() => run(() => api.gameResign(game.id))} disabled={busy} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.textSecondary, fontWeight: "700", fontSize: 15 }}>Выйти из игры</Text>
              </PressableScale>
            </>
          )}
          {kickable && (
            <PressableScale onPress={() => run(() => api.partyKick(game.id))} disabled={busy} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.accentSoft, marginBottom: 10 }]}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: c.accent, fontWeight: "700", fontSize: 14 }}>
                {nameOf(game.turn)} долго не ходит: исключить
              </Text>
            </PressableScale>
          )}
          {game.status === "playing" && iAmPlayer && !confirmResign && (
            <PressableScale onPress={() => setConfirmResign(true)} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.surfaceAlt }]}>
              <Text style={{ color: c.textSecondary, fontWeight: "700", fontSize: 15 }}>{party ? "Выйти из игры" : "Сдаться"}</Text>
            </PressableScale>
          )}
          {game.status === "playing" && iAmPlayer && confirmResign && (
            <View style={{ flexDirection: "row", gap: 10 }}>
              <PressableScale onPress={() => setConfirmResign(false)} scaleTo={0.97} style={[styles.secondary, { flex: 1, backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Играть дальше</Text>
              </PressableScale>
              <PressableScale
                onPress={() => {
                  setConfirmResign(false);
                  run(() => api.gameResign(game.id));
                }}
                scaleTo={0.97}
                style={[styles.secondary, { flex: 1, backgroundColor: c.danger }]}
              >
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>{party ? "Да, выйти" : "Да, сдаться"}</Text>
              </PressableScale>
            </View>
          )}
          {gameIsOver(game) && (
            <View style={{ gap: 10 }}>
              {(iAmPlayer || (party && game.host_id === myId)) && game.status === "finished" && !!onRematch && gameMeta(game.kind).ready && (
                <GradientButton
                  title="Сыграть ещё"
                  icon="refresh"
                  onPress={() => {
                    onClose();
                    onRematch(game.kind);
                  }}
                  style={{ alignSelf: "stretch" }}
                />
              )}
              <PressableScale onPress={onClose} scaleTo={0.97} style={[styles.secondary, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontWeight: "700", fontSize: 15 }}>Закрыть</Text>
              </PressableScale>
            </View>
          )}
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 6 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, textAlign: "center", fontSize: 18, fontWeight: "700" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, paddingBottom: 12 },
  players: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, marginBottom: 14 },
  player: { alignItems: "center", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, borderWidth: 2, minWidth: 110 },
  markBadge: { position: "absolute", right: -6, bottom: -4, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  markBadgeText: { color: "#fff", fontSize: 11, fontWeight: "800", includeFontPadding: false },
  banner: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14, marginBottom: 18, maxWidth: "100%" },
  cell: { borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  footer: { paddingHorizontal: 20, paddingTop: 8 },
  secondary: { height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
