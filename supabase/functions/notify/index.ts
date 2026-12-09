// ════════════════════════════════════════════════════════════════════════════
//  AVYRON — отправка уведомлений (Supabase Edge Function «notify»)
//
//  Приложение зовёт эту функцию, когда человек отправил сообщение, звонит, сходил в игре или когда пора
//  разослать уведомления соревнования (тип «tournament»).
//  Функция проверяет права, находит устройства получателей и шлёт им push.
//
//  Устройства двух видов:
//    • браузер — отправка по стандарту Web Push (нужны секреты VAPID_PUBLIC_KEY и VAPID_PRIVATE_KEY);
//    • телефон — отправка через сервис Expo (секреты не нужны; по желанию EXPO_ACCESS_TOKEN
//      из expo.dev → Access tokens, тогда Expo принимает запросы только с этим ключом).
//  Каждый вид работает сам по себе: можно настроить только телефон или только браузер.
//
//  Как выложить: Supabase → Edge Functions → Deploy a new function → Via Editor,
//  имя функции notify, вставить этот файл целиком, Deploy.
// ════════════════════════════════════════════════════════════════════════════

import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
// Адрес для связи, если служба доставки захочет пожаловаться. Можно mailto: или https://
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://nova-messanger.netlify.app";
const EXPO_ACCESS_TOKEN = Deno.env.get("EXPO_ACCESS_TOKEN") ?? "";
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const webPushReady = !!(VAPID_PUBLIC && VAPID_PRIVATE);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const clean = (s: unknown, max: number): string =>
  typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Не больше 120 запросов в минуту от одного человека: иначе любой участник чата мог бы
// засыпать остальных уведомлениями. Счёт ведётся в памяти функции — для защиты от «залпа» этого достаточно.
const hits = new Map<string, number[]>();
const tooMany = (id: string, max: number, windowMs: number): boolean => {
  const now = Date.now();
  const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(id, recent);
    return true;
  }
  recent.push(now);
  hits.set(id, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return false;
};

interface Target {
  user_id: string;
  endpoint: string;
  p256dh: string | null;
  auth_key: string | null;
  kind: string | null;
}

/** Одна рассылка: кому, что написать и куда вести по нажатию. plain — показывать текст всегда (даже если человек скрыл превью сообщений). */
interface Batch {
  recipients: string[];
  title: string;
  text: string;
  chatIdForTap: string;
  isCall: boolean;
  /** кого исключить (того, кто сам зовёт) */
  skipId: string;
  plain?: boolean;
  /** метка уведомления в браузере: одинаковые метки заменяют друг друга */
  tag?: string;
}

async function deliver(admin: any, B: Batch): Promise<{ sent: number; dropped: number }> {
  const recipients = [...new Set(B.recipients)].filter((id) => id && id !== B.skipId);
  if (recipients.length === 0) return { sent: 0, dropped: 0 };

  // ── настройки получателей ─────────────────────────────────────────────────
  const { data: prefs } = await admin
    .from("profiles")
    .select("id, push_messages, push_calls, push_preview, allow_calls")
    .in("id", recipients);

  const allowed = new Map<string, { preview: boolean }>();
  for (const p of (prefs as any[]) || []) {
    const on = B.isCall ? p.push_calls !== false && p.allow_calls !== false : p.push_messages !== false;
    if (on) allowed.set(p.id, { preview: p.push_preview !== false });
  }
  if (allowed.size === 0) return { sent: 0, dropped: 0 };

  // Заблокированным не шлём.
  const { data: bans } = await admin
    .from("bans")
    .select("user_id, until")
    .in("user_id", [...allowed.keys()]);
  for (const b of (bans as any[]) || []) {
    if (!b.until || new Date(b.until) > new Date()) allowed.delete(b.user_id);
  }
  if (allowed.size === 0) return { sent: 0, dropped: 0 };

  // ── устройства ────────────────────────────────────────────────────────────
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("user_id, endpoint, p256dh, auth_key, kind")
    .in("user_id", [...allowed.keys()]);

  const list = ((subs as any[]) || []) as Target[];
  if (list.length === 0) return { sent: 0, dropped: 0 };

  // ── отправка ──────────────────────────────────────────────────────────────
  let sent = 0;
  let dropped = 0;

  const bodyFor = (userId: string) =>
    B.isCall || B.plain ? B.text : allowed.get(userId)?.preview !== false && B.text ? B.text : "Новое сообщение";

  const dropDead = async (endpoint: string) => {
    dropped++;
    await admin.rpc("drop_dead_subscription", { _endpoint: endpoint }).then(() => {});
  };

  // браузеры
  const web = list.filter((s) => s.kind !== "expo" && s.p256dh && s.auth_key);
  const webJobs = !webPushReady
    ? []
    : web.map(async (s) => {
        const payload = JSON.stringify({
          type: B.isCall ? "call" : "message",
          title: B.title,
          body: bodyFor(s.user_id),
          url: "/",
          chatId: B.chatIdForTap || undefined,
          tag: B.isCall ? "nova-call" : B.tag ?? `nova-msg-${s.user_id}`,
        });
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh!, auth: s.auth_key! } },
            payload,
            { TTL: B.isCall ? 45 : 86400, urgency: B.isCall ? "high" : "normal" }
          );
          sent++;
        } catch (err: any) {
          const code = err?.statusCode;
          // 404/410 — браузер отозвал подписку, убираем её
          if (code === 404 || code === 410) await dropDead(s.endpoint);
        }
      });

  // телефоны: Expo принимает до 100 уведомлений за один запрос
  const phones = list.filter((s) => s.kind === "expo");
  const phoneJobs: Promise<void>[] = [];
  for (let i = 0; i < phones.length; i += 100) {
    const chunk = phones.slice(i, i + 100);
    phoneJobs.push(
      (async () => {
        const messages = chunk.map((s) => ({
          to: s.endpoint,
          title: B.title,
          body: bodyFor(s.user_id),
          sound: "default",
          priority: "high",
          ttl: B.isCall ? 45 : 86400,
          channelId: B.isCall ? "calls" : "messages",
          data: { type: B.isCall ? "call" : "message", chatId: B.chatIdForTap || undefined },
        }));
        try {
          const res = await fetch(EXPO_PUSH_URL, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              ...(EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}),
            },
            body: JSON.stringify(messages),
          });
          const out: any = await res.json().catch(() => null);
          const tickets: any[] = Array.isArray(out?.data) ? out.data : [];
          for (let k = 0; k < chunk.length; k++) {
            const t = tickets[k];
            if (t?.status === "ok") sent++;
            // DeviceNotRegistered — приложение удалено или токен устарел
            else if (t?.details?.error === "DeviceNotRegistered") await dropDead(chunk[k].endpoint);
          }
        } catch {
          /* не шумим: уведомление — приятное дополнение */
        }
      })()
    );
  }

  await Promise.all([...webJobs, ...phoneJobs]);

  return { sent, dropped };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  if (webPushReady) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

  // ── кто зовёт ─────────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "not authenticated" }, 401);

  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const { data: auth } = await asUser.auth.getUser();
  const me = auth?.user;
  if (!me) return json({ error: "not authenticated" }, 401);
  if (tooMany(me.id, 120, 60_000)) return json({ error: "too many requests" }, 429);

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }

  // ── соревнование: разослать накопившиеся уведомления (запись, повторный выбор игры, ваш матч, призы) ──
  if (body.type === "tournament") {
    const { data: rows, error } = await admin.rpc("tourney_notices_claim", { _limit: 200 });
    if (error) return json({ error: "tournament notices unavailable" }, 500);
    const groups = new Map<string, Batch>();
    for (const r of ((rows as any[]) || [])) {
      const key = `${r.title}|${r.body}|${r.chat_id ?? ""}`;
      let g = groups.get(key);
      if (!g) {
        g = { recipients: [], title: clean(r.title, 80), text: clean(r.body, 200), chatIdForTap: r.chat_id ?? "", isCall: false, skipId: "", plain: true, tag: `avyron-tourney-${groups.size}` };
        groups.set(key, g);
      }
      g.recipients.push(r.user_id);
    }
    let sent = 0;
    let dropped = 0;
    for (const g of groups.values()) {
      const o = await deliver(admin, g);
      sent += o.sent;
      dropped += o.dropped;
    }
    return json({ notices: ((rows as any[]) || []).length, sent, dropped });
  }

  // ── имя отправителя ───────────────────────────────────────────────────────
  const { data: sender } = await admin
    .from("profiles")
    .select("display_name, username")
    .eq("id", me.id)
    .maybeSingle();
  const senderName = clean(sender?.display_name, 60) || clean(sender?.username, 60) || "Кто-то";

  // ── кому отправляем ───────────────────────────────────────────────────────
  let recipients: string[] = [];
  let chatIdForTap = "";
  let title = "AVYRON";
  let text = "";
  let isCall = false;

  if (body.type === "call") {
    isCall = true;
    const callee = clean(body.calleeId, 64);
    if (!UUID_RE.test(callee)) return json({ error: "no callee" }, 400);
    if (callee === me.id) return json({ sent: 0 });

    // Звонок должен быть настоящим: приложение записывает его (log_call) за секунды до этого запроса,
    // а сама база не пропускает запись, если человек отключил приём звонков. Без такой записи
    // любой вошедший мог бы «звонить» кому угодно, просто зная его id.
    const since = new Date(Date.now() - 2 * 60_000).toISOString();
    const { count: recent } = await admin
      .from("calls")
      .select("id", { count: "exact", head: true })
      .eq("caller_id", me.id)
      .eq("callee_id", callee)
      .gte("created_at", since);
    if (!recent) return json({ sent: 0 });

    recipients = [callee];
    title = "Входящий звонок";
    text = `${senderName} ${body.kind === "video" ? "видеозвонок" : "звонит вам"}`;
  } else if (body.type === "message") {
    const chatId = clean(body.chatId, 64);
    if (!UUID_RE.test(chatId)) return json({ error: "no chat" }, 400);

    // Права проверяет сама база: если человек не в чате, здесь будет ошибка.
    const { data: ids, error } = await asUser.rpc("push_recipients", { _chat: chatId });
    if (error) return json({ error: error.message }, 403);
    recipients = ((ids as any[]) || []).map((r) => (typeof r === "string" ? r : r.user_id)).filter(Boolean);

    // Уведомление можно отправить только о своём настоящем сообщении: приложение шлёт запрос сразу после записи
    // сообщения в базу. Без такой проверки любой участник чата мог бы слать всем уведомления с любым текстом.
    const msgSince = new Date(Date.now() - 5 * 60_000).toISOString();
    const { count: mine } = await admin
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("chat_id", chatId)
      .eq("sender_id", me.id)
      .gte("created_at", msgSince);
    if (!mine) return json({ sent: 0 });

    chatIdForTap = chatId;
    const chatTitle = clean(body.chatTitle, 60);
    title = chatTitle && chatTitle !== senderName ? `${senderName} · ${chatTitle}` : senderName;
    text = clean(body.preview, 140);
  } else if (body.type === "game_turn") {
    // «Ваш ход» и итог игры. Текст собирает сервер по самой игре, а не по словам клиента:
    // подделать уведомление не получится, и слать его можно только о ходе, сделанном только что.
    const gameId = clean(body.gameId, 64);
    if (!UUID_RE.test(gameId)) return json({ error: "no game" }, 400);
    const { data: g } = await admin
      .from("games")
      .select("id, chat_id, kind, host_id, guest_id, status, turn, winner, result, state, move_no, updated_at")
      .eq("id", gameId)
      .maybeSingle();
    const party = Array.isArray(g?.state?.players);
    const players: string[] = !g ? [] : party ? g.state.players : [g.host_id, g.guest_id].filter(Boolean);
    if (!g || !players.includes(me.id)) return json({ sent: 0 });
    if (Date.now() - new Date(g.updated_at).getTime() > 60_000) return json({ sent: 0 });
    const others = players.filter((id) => id !== me.id);
    if (others.length === 0) return json({ sent: 0 });

    let note = "";
    let targets: string[] = [];
    if (g.status === "finished") {
      if (g.kind === "story" && g.result !== "resign") {
        // в приключении команда выигрывает или проигрывает вместе: итог лежит в state.outcome
        note = g.state?.outcome === "win" ? "приключение пройдено, вы справились вместе" : "приключение закончилось неудачей";
        targets = others;
      } else if (g.result === "draw") {
        note = "игра окончена, ничья";
        targets = others;
      } else if (g.winner === me.id) {
        note = `игра окончена, победил(а) ${senderName}`;
        targets = others;
      } else if (g.result === "resign" && g.winner && others.includes(g.winner)) {
        note = party ? "все остальные вышли, вы победили" : "соперник сдался, вы победили";
        targets = [g.winner];
      } else if ((g.kind === "quiz" || g.kind === "react" || g.kind === "race" || g.kind === "pool") && g.result === "win") {
        note = "игра окончена, смотрите результаты";
        targets = others;
      } else if (g.kind === "mafia" && g.result === "win") {
        note = g.state?.win === "mafia" ? "игра окончена, победила мафия" : "игра окончена, победили мирные жители";
        targets = others;
      } else return json({ sent: 0 });
    } else if (g.status === "playing" && g.kind === "quiz") {
      // в викторине все отвечают одновременно: сообщаем только о начале, когда вопрос ещё никем не тронут
      const fresh = g.state?.qn === 1 && g.state?.ph === "ask" && !(Array.isArray(g.state?.got) && g.state.got.length > 0);
      if (!fresh) return json({ sent: 0 });
      note = "викторина началась, первый вопрос ждёт";
      targets = others;
    } else if (g.status === "playing" && g.kind === "react") {
      // все жмут одновременно: сообщаем только о начале
      if (g.move_no !== g.state?.m0) return json({ sent: 0 });
      note = "игра на реакцию началась, первый раунд ждёт";
      targets = others;
    } else if (g.status === "playing" && g.kind === "race") {
      // все выбирают одновременно: сообщаем только о начале заезда
      if (g.move_no !== g.state?.m0) return json({ sent: 0 });
      note = "гонки начались, выбирайте передачу";
      targets = others;
    } else if (g.status === "playing" && g.kind === "story") {
      if (g.move_no !== g.state?.m0) return json({ sent: 0 });
      note = "приключение началось, первая сцена ждёт вашего голоса";
      targets = others;
    } else if (g.status === "playing" && g.kind === "mafia") {
      // в мафии сообщаем только о начале: ночные выборы и таймеры уведомлениями не шумят
      if (!(g.state?.fresh && g.move_no === g.state?.m0)) return json({ sent: 0 });
      note = "игра началась: роли розданы, наступила первая ночь";
      targets = others;
    } else if (g.status === "playing" && party) {
      const started = !g.state?.last;
      if (g.turn === me.id) {
        // ход остался у того, кто сходил (например, «пропуск»): сообщаем только о начале игры
        if (!started) return json({ sent: 0 });
        note = `игра началась, ходит ${senderName}`;
        targets = others;
      } else if (g.turn && others.includes(g.turn)) {
        note = started ? "игра началась, ваш ход" : "ваш ход";
        targets = [g.turn];
      } else return json({ sent: 0 });
    } else if (g.status === "playing" && g.kind === "chess" && g.state?.dr === me.id) {
      // шахматы: человек предложил ничью (предложение лежит в state.dr)
      note = "предлагает ничью";
      targets = others;
    } else if (g.status === "playing" && others.includes(g.turn)) {
      const placing = g.kind === "battleship" && g.state?.phase === "placing";
      if (placing) note = g.move_no === 0 ? "соперник принял игру, расставьте корабли" : "соперник расставил корабли";
      else note = g.move_no === 0 ? "соперник принял игру, ваш ход" : "ваш ход";
      targets = [g.turn];
    } else {
      // чужой ход, ход «ещё раз» после попадания или отмена: сообщать не о чем
      return json({ sent: 0 });
    }

    // Получатель должен быть в чате и не отключать его; это тоже проверяет сама база.
    const { data: ids, error } = await asUser.rpc("push_recipients", { _chat: g.chat_id });
    if (error) return json({ error: error.message }, 403);
    const okIds = ((ids as any[]) || []).map((r) => (typeof r === "string" ? r : r.user_id));
    const sendTo = targets.filter((id) => okIds.includes(id));
    if (sendTo.length === 0) return json({ sent: 0 });

    const GAME_TITLES: Record<string, string> = { tictactoe: "Крестики-нолики", battleship: "Морской бой", chess: "Шахматы", cards: "UNO", quiz: "Викторина", mafia: "Мафия", react: "Реакция", race: "Гонки", pool: "Бильярд", story: "Приключение", durak: "Дурак" };
    recipients = sendTo;
    chatIdForTap = g.chat_id;
    title = senderName;
    text = `${GAME_TITLES[g.kind] ?? "Игра"}: ${note}`;
  } else {
    return json({ error: "unknown type" }, 400);
  }

  return json(await deliver(admin, { recipients, title, text, chatIdForTap, isCall, skipId: me.id }));
});