import { Game, GameKind } from "../types";

export interface GameMeta {
  kind: GameKind;
  title: string;
  /** иконка Ionicons */
  icon: "close" | "boat" | "extension-puzzle" | "albums" | "bulb" | "skull" | "flash" | "speedometer" | "ellipse" | "map" | "layers";
  color: string;
  /** второй, более тёмный цвет плитки (переход от color к нему) */
  color2: string;
  /** игра уже работает (остальные в списке помечены «скоро») */
  ready: boolean;
  blurb: string;
  /** сколько человек играет, коротко: «2 игрока», «до 6 игроков» */
  who: string;
  /** только для группового чата (в личной переписке не показываем) */
  groupOnly?: boolean;
}

export const GAMES: GameMeta[] = [
  { kind: "tictactoe", title: "Крестики-нолики", icon: "close", color: "#7C5CFF", color2: "#5B3FE0", ready: true, blurb: "Быстрая партия на троих в ряд", who: "2 игрока" },
  { kind: "battleship", title: "Морской бой", icon: "boat", color: "#0EA5E9", color2: "#0369A1", ready: true, blurb: "Классика 10×10, корабли расставятся сами", who: "2 игрока" },
  { kind: "chess", title: "Шахматы", icon: "extension-puzzle", color: "#F59E0B", color2: "#B45309", ready: true, blurb: "Все правила: шах, мат, рокировка, ничья", who: "2 игрока" },
  { kind: "cards", title: "UNO", icon: "albums", color: "#EC4899", color2: "#BE185D", ready: true, blurb: "Сбросьте карты первым: цвета, пропуски, +2 и +4", who: "до 6 игроков" },
  { kind: "quiz", title: "Викторина", icon: "bulb", color: "#14B8A6", color2: "#0F766E", ready: true, blurb: "10 вопросов, быстрый ответ — больше очков", who: "до 6 игроков" },
  { kind: "mafia", title: "Мафия", icon: "skull", color: "#E5484D", color2: "#7F1D1D", ready: true, blurb: "Ночь, день, голосование: найдите мафию", who: "5–12 игроков", groupOnly: true },
  { kind: "react", title: "Реакция", icon: "flash", color: "#F97316", color2: "#C2410C", ready: true, blurb: "5 раундов: жмите, как только загорится зелёный", who: "2–6 игроков" },
  { kind: "race", title: "Гонки", icon: "speedometer", color: "#84CC16", color2: "#3F6212", ready: true, blurb: "Выбирайте передачу: риск или надёжность", who: "2–6 игроков" },
  { kind: "pool", title: "Бильярд", icon: "ellipse", color: "#16A34A", color2: "#14532D", ready: true, blurb: "Партия по очереди: забивайте шары", who: "2 игрока" },
  { kind: "durak", title: "Дурак", icon: "layers", color: "#2563EB", color2: "#1E3A8A", ready: true, blurb: "Подкидной: отбивайтесь и не останьтесь с картами", who: "2–6 игроков" },
  { kind: "story", title: "Приключение", icon: "map", color: "#8B5CF6", color2: "#5B21B6", ready: true, blurb: "Общая история: решает ваше голосование", who: "2–6 игроков" },
];

/** Что ещё готовится: показываем в выборе игры как «скоро». Когда игра заработает, переносим её в GAMES. */
export const SOON_GAMES: { title: string; text: string }[] = [];

/** Игры, в которые играют не вдвоём, а компанией (список игроков лежит в самой игре). */
export const isPartyKind = (kind?: string) => kind === "cards" || kind === "quiz" || kind === "mafia" || kind === "react" || kind === "race" || kind === "pool" || kind === "story" || kind === "durak";

/** Кто сейчас в игре. */
export const gamePlayers = (g: Game | null): string[] =>
  !g ? [] : Array.isArray(g.state?.players) ? (g.state.players as string[]) : ([g.host_id, g.guest_id].filter(Boolean) as string[]);

export const gameMeta = (kind?: string): GameMeta => GAMES.find((g) => g.kind === kind) || GAMES[0];

export type GameTone = "neutral" | "mine" | "good" | "bad";

const CHESS_DRAW: Record<string, string> = {
  stalemate: "Пат: ничья",
  material: "Ничья: не хватает фигур для мата",
  fifty: "Ничья: 50 ходов без взятий и пешек",
  repetition: "Ничья: позиция повторилась трижды",
  agreed: "Ничья по согласию",
};

/** Короткая строка о состоянии игры для карточки в чате и шапки экрана. */
export const gameStatusText = (g: Game | null, myId?: string): { text: string; tone: GameTone } => {
  if (!g) return { text: "Игра недоступна", tone: "neutral" };
  const players = gamePlayers(g);
  const iAmPlayer = !!myId && players.includes(myId);
  if (g.status === "waiting") {
    if (isPartyKind(g.kind)) {
      const tail = `${players.length}/${Number(g.state?.max) || players.length}`;
      return { text: g.host_id === myId ? `Ждёт игроков · ${tail}` : iAmPlayer ? `Вы в игре · ${tail}` : `Зовёт сыграть · ${tail}`, tone: "neutral" };
    }
    return { text: g.host_id === myId ? "Ждёт соперника" : "Зовёт сыграть", tone: "neutral" };
  }
  if (g.status === "cancelled") return { text: "Игра отменена", tone: "neutral" };
  if (g.status === "playing") {
    if (g.kind === "battleship" && g.state?.phase === "placing") {
      if (!iAmPlayer) return { text: "Расставляют корабли", tone: "neutral" };
      const mine = g.host_id === myId ? g.state?.ready?.h : g.state?.ready?.g;
      return mine ? { text: "Ждём соперника: он расставляет корабли", tone: "neutral" } : { text: "Расставьте корабли", tone: "mine" };
    }
    if (g.kind === "quiz") {
      if (!iAmPlayer) return { text: "Идёт викторина", tone: "neutral" };
      const head = `Вопрос ${Number(g.state?.qn) || 1} из ${Number(g.state?.total) || 10}`;
      const got: string[] = Array.isArray(g.state?.got) ? g.state.got : [];
      if (g.state?.ph !== "ask") return { text: `${head}: итоги`, tone: "neutral" };
      return got.includes(myId as string) ? { text: `${head}: ответ принят`, tone: "neutral" } : { text: `${head}: отвечайте!`, tone: "mine" };
    }
    if (g.kind === "race") {
      if (!iAmPlayer) return { text: "Идут гонки", tone: "neutral" };
      const head = `Заезд ${Number(g.state?.rn) || 1}`;
      const got: string[] = Array.isArray(g.state?.got) ? g.state.got : [];
      if (g.state?.ph !== "pick") return { text: `${head}: итоги`, tone: "neutral" };
      return got.includes(myId as string) ? { text: `${head}: выбор сделан`, tone: "neutral" } : { text: `${head}: выберите передачу`, tone: "mine" };
    }
    if (g.kind === "pool") {
      if (!iAmPlayer) return { text: "Идёт партия в бильярд", tone: "neutral" };
      return g.turn === myId ? { text: "Ваш удар", tone: "mine" } : { text: "Бьёт соперник", tone: "neutral" };
    }
    if (g.kind === "story") {
      if (!iAmPlayer) return { text: "Идёт приключение", tone: "neutral" };
      const head = `Сцена ${Number(g.state?.rn) || 1}`;
      const votes = g.state?.votes && typeof g.state.votes === "object" ? g.state.votes : {};
      if (g.state?.ph !== "vote") return { text: `${head}: что вышло`, tone: "neutral" };
      return myId && myId in votes ? { text: `${head}: голос принят`, tone: "neutral" } : { text: `${head}: голосуйте`, tone: "mine" };
    }
    if (g.kind === "react") {
      if (!iAmPlayer) return { text: "Идёт игра на реакцию", tone: "neutral" };
      const head = `Раунд ${Number(g.state?.rn) || 1} из ${Number(g.state?.total) || 5}`;
      const got: string[] = Array.isArray(g.state?.got) ? g.state.got : [];
      if (g.state?.ph !== "wait") return { text: `${head}: результаты`, tone: "neutral" };
      return got.includes(myId as string) ? { text: `${head}: нажато`, tone: "neutral" } : { text: `${head}: ждите зелёный`, tone: "mine" };
    }
    if (g.kind === "durak") {
      if (!iAmPlayer) return { text: "Идёт игра в дурака", tone: "neutral" };
      if (g.turn !== myId) return { text: "Ход другого игрока", tone: "neutral" };
      const taking = !!g.state?.taking;
      if (g.state?.def === myId) return { text: "Вы отбиваетесь", tone: "mine" };
      const empty = !Array.isArray(g.state?.tbl) || g.state.tbl.length === 0;
      return { text: empty ? "Ваша атака" : taking ? "Можно подкинуть: защитник берёт" : "Можно подкинуть карту", tone: "mine" };
    }
    if (g.kind === "mafia") {
      const ph = g.state?.ph as string | undefined;
      const rn = Number(g.state?.rn) || 1;
      const text = ph === "night" ? `Ночь ${rn}` : ph === "dawn" ? "Наступило утро" : ph === "day" ? `День ${rn}: голосование` : "Итоги голосования";
      return { text: iAmPlayer ? text : `Идёт мафия · ${text}`, tone: "neutral" };
    }
    if (!iAmPlayer) return { text: "Идёт игра", tone: "neutral" };
    if (g.kind === "chess" && g.state?.dr) {
      return g.state.dr === myId ? { text: "Вы предложили ничью", tone: "neutral" } : { text: "Соперник предлагает ничью", tone: "mine" };
    }
    if (g.kind === "chess" && g.state?.chk) return g.turn === myId ? { text: "Шах! Ваш ход", tone: "mine" } : { text: "Шах сопернику", tone: "neutral" };
    return g.turn === myId ? { text: "Ваш ход", tone: "mine" } : { text: isPartyKind(g.kind) ? "Ход другого игрока" : "Ход соперника", tone: "neutral" };
  }
  if (g.kind === "story" && g.result !== "resign") {
    const won = g.state?.outcome === "win";
    return { text: won ? (iAmPlayer ? "Вы справились вместе" : "Команда справилась") : "Приключение не удалось", tone: iAmPlayer ? (won ? "good" : "bad") : "neutral" };
  }
  if (g.kind === "durak" && g.result !== "resign") {
    if (g.result === "draw" || !g.state?.fool) return { text: "Ничья: все вышли одновременно", tone: "neutral" };
    if (!iAmPlayer) return { text: "Игра окончена", tone: "neutral" };
    return g.state.fool === myId ? { text: "Вы остались дураком", tone: "bad" } : { text: "Вы вышли из игры: дурак не вы", tone: "good" };
  }
  if (g.result === "draw") return { text: g.kind === "chess" ? CHESS_DRAW[g.state?.why as string] || "Ничья" : "Ничья", tone: "neutral" };
  if (g.kind === "mafia") {
    const win = g.state?.win as string | undefined;
    const text = win === "mafia" ? "Победила мафия" : "Победили мирные жители";
    const mine = !!myId && g.state?.roles?.[myId];
    if (!iAmPlayer || !mine) return { text, tone: "neutral" };
    const mafiaSide = mine === "mafia";
    return { text, tone: (win === "mafia") === mafiaSide ? "good" : "bad" };
  }
  if (!iAmPlayer) return { text: "Игра окончена", tone: "neutral" };
  const won = g.winner === myId;
  if (g.result === "resign") return won ? { text: isPartyKind(g.kind) ? "Остальные вышли: вы победили" : "Соперник сдался: вы победили", tone: "good" } : { text: "Вы сдались", tone: "bad" };
  if (g.kind === "chess" && g.state?.why === "mate") return won ? { text: "Мат: вы победили", tone: "good" } : { text: "Вам поставили мат", tone: "bad" };
  return won ? { text: "Вы победили", tone: "good" } : { text: "Вы проиграли", tone: "bad" };
};

export const gameIsOver = (g: Game | null) => !g || g.status === "finished" || g.status === "cancelled";
