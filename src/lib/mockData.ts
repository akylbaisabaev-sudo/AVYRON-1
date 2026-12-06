import { CallLog, Chat, Message, Profile, Story } from "../types";

const ago = (min: number) => new Date(Date.now() - min * 60 * 1000).toISOString();
const img = (id: string, w = 150) => `https://images.unsplash.com/${id}?w=${w}&auto=format&fit=crop&q=80`;

export const DEMO_USER: Profile = {
  id: "user-current-nova",
  username: "alex_nova",
  display_name: "Александр",
  avatar_url: img("photo-1535713875002-d1d0cf377fde"),
  bio: "Разработчик AVYRON Messenger 🚀",
  phone: "+996 555 123 456",
  is_online: true,
  role: "owner",
  is_verified: true,
  premium_until: new Date(Date.now() + 365 * 86400000).toISOString(),
  premium_tier: "premium",
};

export const DEMO_CONTACTS: Profile[] = [
  {
    id: "user-anna",
    username: "anna_designer",
    display_name: "Анна Смирнова",
    avatar_url: img("photo-1494790108377-be9c29b29330"),
    bio: "UI/UX дизайнер. Люблю минимализм и хороший кофе ☕",
    phone: "+996 700 11 22 33",
    is_online: true,
    is_verified: true,
    premium_until: new Date(Date.now() + 30 * 86400000).toISOString(),
    premium_tier: "pro",
  },
  {
    id: "user-aibek",
    username: "aibek_s",
    display_name: "Айбек Садыков",
    avatar_url: img("photo-1507003211169-0a1dd7228f2d"),
    bio: "Mobile developer · Бишкек",
    phone: "+996 555 44 55 66",
    is_online: true,
    role: "admin",
    premium_until: new Date(Date.now() + 90 * 86400000).toISOString(),
    premium_tier: "pro",
  },
  {
    id: "user-dmitry",
    username: "dmitry_dev",
    display_name: "Дмитрий Ковалев",
    avatar_url: img("photo-1570295999919-56ceb5ecca61"),
    bio: "Backend & Supabase Architect",
    is_online: false,
    last_seen: "был(а) 15 минут назад",
  },
  {
    id: "user-elena",
    username: "elena_marketing",
    display_name: "Елена Воронова",
    avatar_url: img("photo-1580489944761-15a19d654956"),
    bio: "PR & Community Manager",
    is_online: true,
  },
  {
    id: "user-mama",
    username: "mama",
    display_name: "Мама",
    avatar_url: null,
    bio: "❤️",
    phone: "+996 777 00 00 01",
    is_online: false,
    last_seen: "был(а) час назад",
  },
  {
    id: "user-maks",
    username: "maks_orlov",
    display_name: "Максим Орлов",
    avatar_url: img("photo-1500648767791-00dcc994a43e"),
    bio: "Product manager",
    is_online: false,
    last_seen: "был(а) вчера",
  },
];

const NOVA_OFFICIAL: Profile = {
  id: "user-nova-official",
  username: "nova_official",
  display_name: "AVYRON News",
  avatar_url: img("photo-1618005182384-a83a8bd57fbe"),
  bio: "Официальный канал мессенджера AVYRON",
  is_online: true,
  is_verified: true,
};

const [ANNA, AIBEK, DMITRY, ELENA, MAMA, MAKS] = DEMO_CONTACTS;

const msg = (
  id: string,
  chat_id: string,
  sender: Profile,
  content: string,
  minutesAgo: number,
  extra: Partial<Message> = {}
): Message => ({
  id,
  chat_id,
  sender_id: sender.id,
  sender,
  content,
  is_read: true,
  status: "read",
  created_at: ago(minutesAgo),
  ...extra,
});

export const INITIAL_DEMO_MESSAGES: Record<string, Message[]> = {
  "chat-anna": [
    msg("a1", "chat-anna", ANNA, "Привет! Как продвигается разработка AVYRON?", 60 * 26),
    msg("a2", "chat-anna", DEMO_USER, "Привет! Почти готово — сделали интерфейс между Telegram и WhatsApp 😎", 60 * 26 - 3),
    msg("a3", "chat-anna", ANNA, "Звучит круто! А анимации добавили?", 25),
    msg("a4", "chat-anna", DEMO_USER, "Да: появление сообщений, переходы между экранами, реакции и «печатает…»", 20, {
      reactions: { "🔥": ["user-anna"] },
    }),
    msg("a5", "chat-anna", ANNA, "Вот референс для обоев чата, глянь", 6, {
      attachments: [{ id: "att-a5", type: "image", url: img("photo-1557683316-973673baf926", 600) }],
    }),
    msg("a5b", "chat-anna", DEMO_USER, "", 5, {
      attachments: [
        { id: "att-a5b", type: "file", url: "#", name: "nova-макеты.zip", size: 8460000, mime: "application/zip" },
      ],
    }),
    msg("a5c", "chat-anna", ANNA, "", 4, {
      attachments: [{ id: "att-a5c", type: "video", url: "#", name: "демо-анимации.mp4", duration: 23, width: 1280, height: 720 }],
    }),
    msg("a5d", "chat-anna", DEMO_USER, "И презентация для инвесторов 👇", 4, {
      attachments: [
        { id: "att-a5d", type: "file", url: "#", name: "AVYRON-pitch.pdf", size: 2200000, mime: "application/pdf" },
      ],
    }),
    msg("a6", "chat-anna", ANNA, "Неоновый логотип AVYRON смотрится просто невероятно 🔥", 2, {
      is_read: false,
      reply_to_id: "a4",
    }),
  ],
  "chat-team": [
    msg("t1", "chat-team", DMITRY, "Всем привет! Схема БД Supabase в репозитории, проверьте RLS политики.", 180),
    msg("t2", "chat-team", ELENA, "Готовлю пост для бета-тестеров 📣", 120),
    msg("t3", "chat-team", AIBEK, "Собрал билд под SDK 58 — в Expo Go открывается 👌", 50, {
      reactions: { "👍": ["user-dmitry", "user-elena"], "🎉": ["user-anna"] },
    }),
    msg("t4", "chat-team", DEMO_USER, "Отлично! Тогда сегодня вечером созвон?", 45),
    msg("t5", "chat-team", ELENA, "Я за, в 19:00 👍", 12, { is_read: false }),
  ],
  "chat-news": [
    msg("n1", "chat-news", NOVA_OFFICIAL, "Добро пожаловать в официальный канал AVYRON! Здесь публикуются все обновления платформы.", 60 * 30),
    msg("n2", "chat-news", NOVA_OFFICIAL, "🚀 AVYRON 2.0: новый дизайн, тёмная и светлая темы, реакции, ответы на сообщения и веб-версия в две колонки.", 40, {
      reactions: { "🔥": ["a", "b", "c", "d"], "❤️": ["a", "b"] },
    }),
  ],
  "chat-dmitry": [
    msg("d1", "chat-dmitry", DMITRY, "Посмотрел PR, есть пара замечаний по типам", 200),
    msg("d2", "chat-dmitry", DEMO_USER, "Отправил исправления, проверь таблицы и RLS политики.", 180),
  ],
  "chat-mama": [
    msg("m1", "chat-mama", MAMA, "Сынок, ты покушал?", 60 * 3),
    msg("m2", "chat-mama", DEMO_USER, "Да, мам 🙂", 60 * 3 - 5, { status: "delivered", is_read: false }),
  ],
  "chat-saved": [
    msg("s1", "chat-saved", DEMO_USER, "Идеи: голосовые сообщения, папки чатов, стикеры", 60 * 50),
    msg("s2", "chat-saved", DEMO_USER, "Termux: npx expo start → открыть exp://127.0.0.1:8081 в Expo Go", 60 * 2),
  ],
  "chat-elena": [
    msg("e1", "chat-elena", ELENA, "Готовим презентацию для первых бета-тестеров!", 60 * 24 * 3),
  ],
};

const last = (id: string) => {
  const list = INITIAL_DEMO_MESSAGES[id];
  return list?.[list.length - 1];
};

export const INITIAL_DEMO_CHATS: Chat[] = [
  {
    id: "chat-anna",
    type: "direct",
    title: ANNA.display_name,
    avatar_url: ANNA.avatar_url,
    is_pinned: true,
    unread_count: 1,
    updated_at: ago(2),
    created_at: ago(60 * 24 * 30),
    other_user: ANNA,
    last_message: last("chat-anna"),
  },
  {
    id: "chat-team",
    type: "group",
    title: "Команда AVYRON 🚀",
    avatar_url: img("photo-1522071820081-009f0129c71c"),
    is_pinned: true,
    unread_count: 3,
    updated_at: ago(12),
    created_at: ago(60 * 24 * 60),
    members: [DMITRY, ELENA, AIBEK, ANNA],
    last_message: last("chat-team"),
  },
  {
    id: "chat-news",
    type: "channel",
    title: "AVYRON News",
    avatar_url: NOVA_OFFICIAL.avatar_url,
    is_verified: true,
    unread_count: 0,
    subscribers: 12480,
    updated_at: ago(40),
    created_at: ago(60 * 24 * 90),
    other_user: NOVA_OFFICIAL,
    last_message: last("chat-news"),
  },
  {
    id: "chat-saved",
    type: "saved",
    title: "Избранное",
    unread_count: 0,
    updated_at: ago(120),
    created_at: ago(60 * 24 * 90),
    last_message: last("chat-saved"),
  },
  {
    id: "chat-dmitry",
    type: "direct",
    title: DMITRY.display_name,
    avatar_url: DMITRY.avatar_url,
    unread_count: 0,
    updated_at: ago(180),
    created_at: ago(60 * 24 * 20),
    other_user: DMITRY,
    last_message: last("chat-dmitry"),
  },
  {
    id: "chat-mama",
    type: "direct",
    title: MAMA.display_name,
    is_muted: false,
    unread_count: 0,
    updated_at: ago(175),
    created_at: ago(60 * 24 * 300),
    other_user: MAMA,
    last_message: last("chat-mama"),
  },
  {
    id: "chat-elena",
    type: "direct",
    title: ELENA.display_name,
    avatar_url: ELENA.avatar_url,
    is_muted: true,
    unread_count: 0,
    updated_at: ago(60 * 24 * 3),
    created_at: ago(60 * 24 * 40),
    other_user: ELENA,
    last_message: last("chat-elena"),
  },
];

export const DEMO_CALLS: CallLog[] = [
  { id: "c1", user: ANNA, kind: "video", direction: "incoming", at: ago(35), duration: 754 },
  { id: "c2", user: MAMA, kind: "audio", direction: "missed", at: ago(60 * 2) },
  { id: "c3", user: AIBEK, kind: "audio", direction: "outgoing", at: ago(60 * 5), duration: 131 },
  { id: "c4", user: DMITRY, kind: "video", direction: "outgoing", at: ago(60 * 26), duration: 1820 },
  { id: "c5", user: MAKS, kind: "audio", direction: "missed", at: ago(60 * 30) },
  { id: "c6", user: ELENA, kind: "audio", direction: "incoming", at: ago(60 * 52), duration: 64 },
];

export const DEMO_STORIES: Story[] = [
  { id: "st1", user: ANNA, text: "Новый макет AVYRON готов!", emoji: "🎨", gradient: ["#F472B6", "#7C3AED"], created_at: ago(50), seen: false },
  { id: "st2", user: AIBEK, text: "Утро в горах Ала-Арчи", emoji: "🏔️", gradient: ["#22D3EE", "#2563EB"], created_at: ago(120), seen: false },
  { id: "st3", user: ELENA, text: "Бета-тест стартует сегодня", emoji: "🚀", gradient: ["#FBBF24", "#EF4444"], created_at: ago(300), seen: false },
  { id: "st4", user: DMITRY, text: "Supabase Realtime = ❤️", emoji: "⚡", gradient: ["#34D399", "#0EA5E9"], created_at: ago(600), seen: true },
  { id: "st5", user: MAKS, text: "Выходные!", emoji: "🌴", gradient: ["#A3E635", "#16A34A"], created_at: ago(900), seen: true },
];

export const AUTO_REPLIES = [
  "Принято! Сообщение доставлено через AVYRON 🚀",
  "Круто, интерфейс очень плавный!",
  "Анимации огонь 🔥",
  "Сейчас проверю на телефоне через Expo Go",
  "Да, согласен 👍",
  "Ха-ха, отлично 😄",
  "Давай вечером обсудим подробнее",
];
