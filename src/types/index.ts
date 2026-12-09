export type UserRole = "user" | "admin" | "owner";
export type PremiumTier = "premium" | "pro";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  /** короткое видео вместо фото (AVYRON Premium) — играет в профиле */
  avatar_video_url?: string | null;
  bio?: string | null;
  phone?: string | null;
  is_online?: boolean;
  last_seen?: string;
  created_at?: string;
  /** user — обычный, admin — может выдавать галочки и подписки, owner — владелец */
  role?: UserRole;
  /** галочка проверенного аккаунта */
  is_verified?: boolean;
  /** до какого момента действует подписка */
  premium_until?: string | null;
  premium_tier?: PremiumTier | null;
  /** показывать другим время последнего захода */
  show_last_seen?: boolean;
  /** принимать звонки */
  allow_calls?: boolean;
  /** показывать фото профиля другим */
  show_avatar?: boolean;
  /** Premium: писать в личку могут только контакты */
  restrict_incoming?: boolean;
  /** Premium: эмодзи рядом с именем */
  emoji_status?: string | null;
  /** до какого момента показывать эмодзи-статус (null — без срока) */
  emoji_status_until?: string | null;
  /** присылать уведомления о сообщениях */
  push_messages?: boolean;
  /** присылать уведомления о звонках */
  push_calls?: boolean;
  /** false — человек вошёл по номеру и ещё не указал имя */
  setup_done?: boolean | null;
  /** показывать текст сообщения в уведомлении */
  push_preview?: boolean;
  /** настоящее имя из профиля, если человек у нас в контактах под другим именем */
  original_name?: string | null;
  /** сохранён ли человек в контактах */
  is_contact?: boolean;
}

/** Профиль с почтой — только для панели владельца */
export interface AdminUser extends Profile {
  email: string;
  banned?: boolean;
  ban_reason?: string | null;
  ban_until?: string | null;
  device_count?: number;
}

/** Устройство, с которого заходил человек */
export interface DeviceRecord {
  device_id: string;
  fingerprint?: string | null;
  ip?: string | null;
  user_agent?: string | null;
  last_seen: string;
}

export interface AdminStats {
  users: number;
  verified: number;
  premium: number;
  admins: number;
  banned?: number;
  chats: number;
  messages: number;
  today: number;
}

/** Подписка активна? */
export const hasPremium = (p?: Profile | null) =>
  !!p?.premium_until && new Date(p.premium_until).getTime() > Date.now();

/** Уровень доступа человека: без подписки, Pro или Premium. Premium — высший: ему открыто всё, что открыто Pro. */
export type UserTier = "free" | PremiumTier;
export const userTier = (p?: Profile | null): UserTier => (!hasPremium(p) ? "free" : p?.premium_tier === "pro" ? "pro" : "premium");
const TIER_RANK: Record<UserTier, number> = { free: 0, pro: 1, premium: 2 };
/** Хватает ли уровня `have`, чтобы пользоваться тем, что открывается с уровня `need`. */
export const tierAtLeast = (have: UserTier, need: UserTier) => TIER_RANK[have] >= TIER_RANK[need];

/** Длина «О себе»: 70 символов без подписки, 300 с Premium (и кликабельные ссылки). */
export const BIO_LIMIT_FREE = 70;
export const BIO_LIMIT_PREMIUM = 300;
export const bioLimit = (p?: Profile | null) => (hasPremium(p) ? BIO_LIMIT_PREMIUM : BIO_LIMIT_FREE);

/** Сколько пользовательских папок можно создать: 5 без подписки, 30 с Premium. */
export const FOLDER_LIMIT_FREE = 5;
export const FOLDER_LIMIT_PREMIUM = 30;
export const folderLimit = (p?: Profile | null) => (hasPremium(p) ? FOLDER_LIMIT_PREMIUM : FOLDER_LIMIT_FREE);

/** Эмодзи-статус, который сейчас нужно показывать (есть подписка и срок не вышел). */
/** Видео аватарки, которое сейчас нужно показывать (есть подписка). */
export const activeAvatarVideo = (p?: Profile | null): string | null => (p?.avatar_video_url && hasPremium(p) ? p.avatar_video_url : null);

export const activeEmojiStatus = (p?: Profile | null): string | null => {
  if (!p?.emoji_status || !hasPremium(p)) return null;
  if (p.emoji_status_until && new Date(p.emoji_status_until).getTime() <= Date.now()) return null;
  return p.emoji_status;
};

export const isStaff = (p?: Profile | null) => p?.role === "admin" || p?.role === "owner";

export type ChatType = "direct" | "group" | "channel" | "saved";

export interface Attachment {
  id: string;
  /** contact и location — «карточки»: файла нет, данные лежат в самом вложении */
  type: "image" | "video" | "file" | "voice" | "contact" | "location" | "game" | "watch";
  url: string;
  name?: string;
  size?: number;
  width?: number;
  height?: number;
  /** MIME-тип, например image/png или application/zip */
  mime?: string;
  /** длительность видео/голосового в секундах */
  duration?: number;
  /** волна голосового: уровни громкости от 0 до 1 */
  waveform?: number[];
  /** видео-кружок: квадратное видео, которое показываем круглым (у старых версий это просто видео) */
  round?: boolean;
  /** геопозиция */
  lat?: number;
  lng?: number;
  /** игра в чате: номер игры и её вид (карточка со ссылкой на строку в таблице games) */
  game_id?: string;
  game_kind?: GameKind;
  /** «Смотреть вместе»: номер комнаты просмотра. Само видео лежит в url, название — в name */
  watch_id?: string;
  /** контакт: id пользователя в AVYRON, @username, телефон, аватарка */
  user_id?: string;
  username?: string;
  phone?: string;
  avatar_url?: string | null;
}

export type GameKind = "tictactoe" | "battleship" | "chess" | "cards" | "quiz" | "mafia" | "react" | "race" | "pool" | "story" | "durak";

/** Игра в чате. Ходы делает только сервер (функции game_*), телефон лишь показывает состояние. */
export interface Game {
  id: string;
  chat_id: string;
  kind: GameKind;
  host_id: string;
  guest_id: string | null;
  status: "waiting" | "playing" | "finished" | "cancelled";
  /** чей сейчас ход (пусто, пока игра не идёт) */
  turn: string | null;
  /** крестики-нолики: { b: "XO.......", line?: [0,1,2] } */
  state: any;
  winner: string | null;
  result: "win" | "draw" | "resign" | null;
  move_no: number;
  created_at: string;
  updated_at: string;
}

/** Сводка игрока по одной игре (supabase/game_stats.sql). Рейтинг есть только в играх на двоих. */
export interface GameStat {
  user_id: string;
  kind: GameKind;
  played: number;
  won: number;
  lost: number;
  drawn: number;
  rating: number | null;
  streak: number;
  best_streak: number;
}

/** Итог партии для одного игрока: на сколько изменился рейтинг и какие достижения получены. */
export interface GameResultRow {
  game_id: string;
  user_id: string;
  kind: GameKind;
  outcome: "win" | "loss" | "draw";
  /** false: партия не пошла в зачёт (слишком короткая или слишком много партий с одним соперником) */
  counted: boolean;
  delta: number;
  rating: number | null;
  ach: string[];
}

/** Строка таблицы лидеров. */
export interface LeaderRow {
  place: number;
  user_id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  rating: number | null;
  played: number;
  won: number;
}

/** Соревнования-турниры (supabase/tournaments.sql). */
/** Вид соревнования: двухнедельное или месячное. */
export type TourneyKind = "biweek" | "month";
/** В турнире играют только в игры один на один. */
export type TourneyGame = "chess" | "battleship" | "tictactoe" | "pool";
/** signup — запись, repick — повторный выбор игры, playing — идут матчи, finished / cancelled — закончено. */
export type TourneyStatus = "signup" | "repick" | "playing" | "finished" | "cancelled";
/** Один шаг плана призов: за какое место что дают (подписка и/или Avix). Список приходит с сервера (tourney_plan). */
export interface PrizeStep {
  /** 1 — победитель, 2 — финалист, 3 — проигравшие в полуфинале (3–4 места), 5 — проигравшие в четвертьфинале (5–8 места) */
  place: number;
  tier?: PremiumTier | null;
  days?: number | null;
  avix?: number | null;
}
export interface TourneyPerson {
  id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
}
export interface TourneyGameInfo {
  kind: TourneyGame;
  players: number;
  /** набралось ли достаточно людей, чтобы игра состоялась */
  viable: boolean;
  bracket: { status: "playing" | "done" | "cancelled"; rounds: number; players: number; champion: string | null } | null;
}
export interface TourneyMatchMine {
  id: number;
  game_id: string;
  game_kind: TourneyGame;
  round: number;
  rounds: number;
  deadline: string;
  opponent: TourneyPerson;
}
export interface TourneyMine {
  game_kind: TourneyGame;
  /** игра отменена (мало людей): нужно выбрать другую */
  orphan: boolean;
  /** партия, которую нужно сыграть сейчас */
  match?: TourneyMatchMine | null;
  /** прошли дальше и ждёте соперника из другой пары */
  waiting?: boolean;
  /** занятое место, если уже выбыли с призом: 1, 2, 3 (3–4) или 5 (5–8) */
  place?: number | null;
}
export interface TourneyChampion {
  game_kind: TourneyGame;
  user_id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
}
export interface TourneyInfo {
  /** идёт ли сейчас соревнование: его запускает владелец, само оно не начинается */
  active: boolean;
  /** время сервера: по нему считаем, сколько осталось, чтобы не зависеть от часов телефона */
  now: string;
  id: number | null;
  kind: TourneyKind | null;
  status: TourneyStatus | null;
  signup_ends_at: string | null;
  repick_ends_at: string | null;
  started_at: string | null;
  round_hours: number | null;
  /** призы идущего соревнования (за каждую игру) */
  plan: PrizeStep[] | null;
  /** минимум человек в одной игре */
  min_players: number;
  games: TourneyGameInfo[];
  my: TourneyMine | null;
  last: { id: number; kind: TourneyKind; status: "finished" | "cancelled"; closed_at: string | null; reason: string | null; champions: TourneyChampion[] } | null;
  /** призы обоих видов: показываем, пока соревнования нет */
  plans: Record<TourneyKind, PrizeStep[]>;
  /** часов на одну партию */
  hours: Record<TourneyKind, number>;
  /** сколько уведомлений ждут отправки: тогда просим сервер их разослать */
  pending_notices: number;
}
export interface TourneyBracketMatch {
  round: number;
  slot: number;
  status: "waiting" | "playing" | "done" | "bye";
  p1: string | null;
  p2: string | null;
  winner: string | null;
  deadline: string | null;
}
export interface TourneyBracket {
  tournament_id: number;
  game_kind: TourneyGame;
  status: "playing" | "done" | "cancelled";
  rounds: number;
  players: number;
  champion: string | null;
  matches: TourneyBracketMatch[];
  people: Record<string, { display_name: string; username: string | null; avatar_url: string | null }>;
}
/** Для панели владельца (admin_tourney_overview). */
export interface AdminTourneyOverview {
  active: {
    id: number;
    kind: TourneyKind;
    status: TourneyStatus;
    created_at: string;
    signup_ends_at: string;
    repick_ends_at: string | null;
    started_at: string | null;
    round_hours: number;
    plan: PrizeStep[];
    total: number;
    games: { kind: TourneyGame; players: number; viable: boolean; bracket_status: string | null; rounds: number | null; matches_left: number }[];
  } | null;
  now: string;
  min_players: number;
  plans: Record<TourneyKind, PrizeStep[]>;
  hours: Record<TourneyKind, number>;
  history: {
    id: number;
    kind: TourneyKind;
    status: "finished" | "cancelled";
    created_at: string;
    closed_at: string | null;
    reason: string | null;
    players: number;
    champions: { game_kind: TourneyGame; display_name: string; username: string | null }[];
  }[];
}
export interface TourneyPrizeNote {
  tournament_id: number;
  kind: TourneyKind;
  game_kind: TourneyGame;
  place: number;
  tier: PremiumTier | null;
  days: number | null;
  avix: number | null;
}

/** sent = ✓, delivered = ✓✓ (grey), read = ✓✓ (coloured), failed = не отправлено */
export type MessageStatus = "sending" | "sent" | "delivered" | "read" | "failed";
// sending — уходит на сервер; sent — принято сервером; delivered — устройство получателя подтвердило получение;
// read — получатель открыл чат; failed — не отправилось (ждёт повтора вручную или при возврате сети)

export interface Message {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  is_read: boolean;
  status?: MessageStatus;
  created_at: string;
  attachments?: Attachment[];
  sender?: Profile;
  reply_to_id?: string;
  /** emoji -> list of user ids who reacted */
  reactions?: Record<string, string[]>;
  /** теги в «Избранном» (AVYRON Premium) */
  tags?: string[];
  /** когда сообщение было изменено автором */
  edited_at?: string | null;
  /** автор оригинала, если сообщение переслано */
  forwarded_from?: ForwardedFrom | null;
}

export interface ForwardedFrom {
  name: string;
  user_id?: string;
}

export interface Chat {
  id: string;
  type: ChatType;
  title: string;
  avatar_url?: string | null;
  is_pinned?: boolean;
  is_muted?: boolean;
  is_verified?: boolean;
  unread_count: number;
  last_message?: Message;
  updated_at: string;
  created_at: string;
  /** моя роль в чате: в канале писать и закреплять могут только владелец и администраторы */
  my_role?: "member" | "admin" | "owner";
  other_user?: Profile; // For direct chats
  members?: Profile[];
  member_count?: number;
  subscribers?: number; // For channels
  /** когда собеседники последний раз читали чат — для галочек «прочитано» */
  others_read_at?: string | null;
}

export interface CallLog {
  id: string;
  user: Profile;
  kind: "audio" | "video";
  direction: "incoming" | "outgoing" | "missed";
  at: string;
  duration?: number;
}

/** Доступные звуки уведомлений. "default" — стандартный дзынь, остальные — премиум. */
export type NotifySound =
  | "default"
  | "aurora"
  | "crystal"
  | "nebula"
  | "pulse"
  | "stellar"
  | "none";

/** Пер-чатовые настройки уведомлений. */
export interface ChatNotifyPref {
  chat_id: string;
  /** заглушён ли чат */
  muted: boolean;
  /** свой звук на этот чат */
  sound: NotifySound;
  /** показывать текст превью */
  show_preview: boolean;
  /** упоминания в группе: always | mentioned_only | never */
  mentions: "always" | "mentioned_only" | "never";
}

/** Звуки с описанием — для UI-пикера. */
export const NOTIFY_SOUNDS: { key: NotifySound; label: string; premium: boolean }[] = [
  { key: "default", label: "Стандарт", premium: false },
  { key: "none", label: "Без звука", premium: false },
  { key: "aurora", label: "Аврора", premium: true },
  { key: "crystal", label: "Кристалл", premium: true },
  { key: "nebula", label: "Небула", premium: true },
  { key: "pulse", label: "Пульс", premium: true },
  { key: "stellar", label: "Стеллар", premium: true },
];

export interface Story {
  id: string;
  user: Profile;
  text: string;
  emoji: string;
  gradient: readonly [string, string];
  created_at: string;
  seen: boolean;
  isMine?: boolean;
  /** фото или видео истории (если нет — обычная текстовая) */
  media_url?: string | null;
  media_type?: "image" | "video" | null;
  /** длина видео в секундах */
  duration?: number | null;
  /** кто посмотрел (только для своих историй) */
  viewers?: { id: string; display_name: string; avatar_url?: string | null }[];
}

export interface StoryMedia {
  url: string;
  type: "image" | "video";
  duration?: number;
}

// ─────────────────────────── Пользовательские папки ───────────────────────────

/** Иконки папок — имена из набора Ionicons. */
export type FolderIcon =
  | "folder"
  | "briefcase"
  | "people"
  | "person"
  | "chatbubbles"
  | "star"
  | "heart"
  | "home"
  | "school"
  | "cart"
  | "airplane"
  | "game-controller"
  | "musical-notes"
  | "bookmark"
  | "flash"
  | "megaphone";

/** Доступные иконки для пикера в редакторе папок. */
export const FOLDER_ICONS: FolderIcon[] = [
  "folder", "briefcase", "people", "person", "chatbubbles", "star",
  "heart", "home", "school", "cart", "airplane", "game-controller",
  "musical-notes", "bookmark", "flash", "megaphone",
];

/** Палитра цветов папок. */
export const FOLDER_COLORS: string[] = [
  "#3B82F6", "#8B5CF6", "#EC4899", "#EF4444", "#F59E0B",
  "#10B981", "#14B8A6", "#06B6D4", "#6366F1", "#84CC16",
];

/** Пользовательская папка с набором чатов. */
export interface ChatFolder {
  id: string;
  name: string;
  icon: FolderIcon;
  color: string;
  /** позиция вкладки в списке папок */
  position?: number;
  /** id чатов, входящих в папку */
  chat_ids: string[];
}

// ───────────────────── блокировки и жалобы ─────────────────────────────────

/** Человек, которого я заблокировал */
export interface BlockedUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  blocked_at: string;
}

export type ReportReason = "spam" | "abuse" | "violence" | "sexual" | "child_safety" | "scam" | "other";
export type ReportKind = "message" | "user" | "chat";
export type ReportStatus = "open" | "actioned" | "dismissed";

/** На что жалуется человек: сообщение, другой человек или чат целиком */
export interface ReportTarget {
  kind: ReportKind;
  messageId?: string;
  userId?: string;
  chatId?: string;
  /** как назвать цель жалобы в окне («Анна», «Группа друзей») */
  name?: string;
}

/** Жалоба в очереди владельца и админов */
export interface AdminReport {
  id: string;
  kind: ReportKind;
  reason: ReportReason;
  details?: string | null;
  status: ReportStatus;
  resolution_note?: string | null;
  created_at: string;
  resolved_at?: string | null;
  message_id?: string | null;
  chat_id?: string | null;
  /** сообщение ещё не удалено */
  message_alive: boolean;
  snapshot: {
    content?: string;
    attachments?: { name?: string; kind?: string; url?: string }[];
    sender_name?: string;
    sender_username?: string;
    chat_title?: string;
    chat_type?: string;
    bio?: string;
  };
  reporter?: { id: string; username: string; display_name: string } | null;
  target?: { id: string; username: string; display_name: string; avatar_url?: string | null; role?: string } | null;
  target_banned: boolean;
}
