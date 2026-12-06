// ════════════════════════════════════════════════════════════════════════════
//  AVYRON — коды входа через Telegram-бота (Supabase Edge Function «telegram-sms»)
//
//  Эта одна функция делает две вещи:
//   1. Принимает от Supabase Auth код для входа (вместо SMS) и отправляет его
//      человеку в Telegram от вашего бота. Если человек ещё не запускал бота,
//      код ждёт 10 минут и придёт сразу, как только он нажмёт «Поделиться номером».
//   2. Принимает сообщения от самого бота (webhook): «Старт» и «Поделиться номером».
//      Как только человек поделился номером, бот САМ присылает код — если ждущего
//      кода нет, он сам просит новый у Supabase Auth. Возвращаться в AVYRON и снова
//      нажимать «Получить код» не нужно: достаточно ввести код, который пришёл в чат.
//
//  Это бесплатно: Telegram не берёт денег за сообщения ботов.
//
//  Как выложить: Supabase → Edge Functions → Deploy a new function → Via Editor,
//  имя функции telegram-sms, вставить этот файл целиком, Deploy.
//  ВАЖНО: в настройках функции выключите проверку JWT («Verify JWT» / «Enforce JWT
//  Verification») — Telegram и Supabase Auth не присылают JWT человека.
//
//  Секреты (Edge Functions → Secrets):
//    TELEGRAM_BOT_TOKEN      — токен бота от @BotFather
//    TELEGRAM_WEBHOOK_SECRET — любая длинная строка из латиницы и цифр (её же укажете в setWebhook)
//    SEND_SMS_HOOK_SECRET    — секрет из Authentication → Hooks → Send SMS
// ════════════════════════════════════════════════════════════════════════════

import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const HOOK_SECRET = (Deno.env.get("SEND_SMS_HOOK_SECRET") ?? "").replace("v1,whsec_", "");

const PENDING_MINUTES = 10;

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// Клиент для запроса кода «от имени» бота: человек поделился номером — бот просит у
// Supabase Auth код, и тот через хук (ниже) приходит в этот же чат.
const AUTH_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? SERVICE_KEY;
const authClient = createClient(SUPABASE_URL, AUTH_KEY, { auth: { persistSession: false } });

/** rateLimited=true, если код на этот номер уже отправляли меньше минуты назад. */
const requestCode = async (phone: string) => {
  const { error } = await authClient.auth.signInWithOtp({
    phone: `+${phone}`,
    options: { channel: "sms", shouldCreateUser: true },
  });
  if (!error) return { ok: true, rateLimited: false };
  const msg = (error.message ?? "").toLowerCase();
  const rateLimited = error.status === 429 || msg.includes("you can only request") || msg.includes("rate limit");
  if (!rateLimited) console.error("Не удалось запросить код:", error.message);
  return { ok: false, rateLimited };
};

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });

// Supabase Auth требует у ответа хука заголовок Content-Type: application/json
const hookOk = () =>
  new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });

/** Вызов Bot API. ok=false и status=403, если человек заблокировал бота. */
const tg = async (method: string, body: Record<string, unknown>) => {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => null);
  return { ok: !!data?.ok, status: res.status };
};

const sendCode = (chatId: number, otp: string) =>
  tg("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: `Код для входа в AVYRON: <code>${otp}</code>\n\nВведите его в AVYRON. Никому его не сообщайте.`,
  });

const askContact = (chatId: number) =>
  tg("sendMessage", {
    chat_id: chatId,
    text: "Привет! Это бот AVYRON — он присылает коды для входа.\n\nНажмите кнопку ниже, чтобы подтвердить свой номер телефона.",
    reply_markup: {
      keyboard: [[{ text: "📱 Поделиться номером", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });

// ───────────── 1. Сообщения от бота ─────────────
/** Выдать код человеку, чей номер уже привязан к чату: ждущий код или свежий от Supabase Auth. */
async function deliverCode(chatId: number, phone: string) {
  const { data: pending } = await db
    .from("telegram_pending")
    .select("otp, expires_at")
    .eq("phone", phone)
    .maybeSingle();

  if (pending && Date.parse(pending.expires_at) > Date.now()) {
    await db.from("telegram_pending").delete().eq("phone", phone);
    await sendCode(chatId, pending.otp);
    return;
  }

  // Ждущего кода нет — просим новый; он придёт в этот же чат через хук
  const res = await requestCode(phone);
  if (res.ok) return;
  await tg("sendMessage", {
    chat_id: chatId,
    text: res.rateLimited
      ? "Код уже отправлен — он выше в этом чате. Если его нет, вернитесь в AVYRON и нажмите «Отправить снова»."
      : "Не получилось отправить код. Вернитесь в AVYRON и нажмите «Получить код» — он придёт сюда.",
  });
}

// deno-lint-ignore no-explicit-any
async function handleBotUpdate(update: any) {
  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private") return;
  const chatId: number = msg.chat.id;

  if (!msg.contact) {
    // Знакомый человек снова нажал «Старт» — номер просить не нужно, сразу даём код
    if (typeof msg.text === "string" && msg.text.startsWith("/start")) {
      const { data: link } = await db
        .from("telegram_links")
        .select("phone")
        .eq("chat_id", chatId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (link) {
        await tg("sendMessage", {
          chat_id: chatId,
          text: "С возвращением! Присылаю код для входа…",
          reply_markup: { remove_keyboard: true },
        });
        await deliverCode(chatId, link.phone);
        return;
      }
    }
    await askContact(chatId);
    return;
  }

  // Принимаем только СВОЙ номер, а не пересланный чужой контакт
  if (msg.contact.user_id !== msg.from?.id) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: "Нужен именно ваш номер. Нажмите кнопку «Поделиться номером» под полем ввода.",
    });
    return;
  }

  const phone = String(msg.contact.phone_number ?? "").replace(/\D/g, "");
  if (phone.length < 8) return;

  await db.from("telegram_links").upsert({ phone, chat_id: chatId, tg_user_id: msg.from.id });
  await tg("sendMessage", { chat_id: chatId, text: "Номер подтверждён ✅", reply_markup: { remove_keyboard: true } });
  await deliverCode(chatId, phone);
}

// ───────────── 2. Код от Supabase Auth ─────────────
async function handleAuthHook(req: Request): Promise<Response> {
  const payload = await req.text();
  let event: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    event = new Webhook(HOOK_SECRET).verify(payload, Object.fromEntries(req.headers)) as typeof event;
  } catch {
    return fail(401, "Неверная подпись запроса");
  }

  const phone = (event.user?.phone ?? "").replace(/\D/g, "");
  const otp = event.sms?.otp ?? "";
  if (phone.length < 8 || !/^\d{4,8}$/.test(otp)) return fail(400, "Неверный номер или код");

  // Уже знакомы с ботом — отправляем сразу
  const { data: link } = await db.from("telegram_links").select("chat_id").eq("phone", phone).maybeSingle();
  if (link) {
    const sent = await sendCode(link.chat_id, otp);
    if (sent.ok) return hookOk();
    if (sent.status === 403) {
      // человек заблокировал бота — пусть заново нажмёт «Старт»
      await db.from("telegram_links").delete().eq("phone", phone);
    } else {
      console.error("Telegram не принял сообщение, статус", sent.status);
      return fail(502, "Не удалось отправить код в Telegram. Попробуйте ещё раз.");
    }
  }

  // Первый вход: код подождёт, пока человек откроет бота и поделится номером
  await db.from("telegram_pending").delete().lt("expires_at", new Date().toISOString());
  const { error } = await db.from("telegram_pending").upsert({
    phone,
    otp,
    expires_at: new Date(Date.now() + PENDING_MINUTES * 60_000).toISOString(),
  });
  if (error) {
    console.error("Не удалось сохранить код:", error.message);
    return fail(500, "Вход по номеру пока не настроен. Сообщите администратору.");
  }
  return hookOk();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  if (!BOT_TOKEN || !SERVICE_KEY) {
    console.error("Не заданы TELEGRAM_BOT_TOKEN или ключ service_role");
    return fail(500, "Вход по номеру пока не настроен. Сообщите администратору.");
  }

  // Запрос от Telegram помечен секретным заголовком, который мы сами задали в setWebhook
  const tgSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (tgSecret !== null) {
    if (!WEBHOOK_SECRET || tgSecret !== WEBHOOK_SECRET) return new Response("forbidden", { status: 403 });
    try {
      await handleBotUpdate(await req.json());
    } catch (err) {
      console.error("Ошибка обработки сообщения бота:", err);
    }
    return new Response("ok"); // Telegram всегда ждёт 200, иначе будет повторять
  }

  if (!HOOK_SECRET) {
    console.error("Не задан SEND_SMS_HOOK_SECRET");
    return fail(500, "Вход по номеру пока не настроен. Сообщите администратору.");
  }
  return await handleAuthHook(req);
});
