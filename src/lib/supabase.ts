import { createClient } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || "").trim();
const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "").trim();

/** адрес и публичный ключ проекта — нужны для загрузки файлов с прогрессом */
export const supabaseUrl = url;
export const supabaseAnonKey = anonKey;

/** true, когда в .env прописаны настоящие ключи Supabase */
export const isSupabaseConfigured =
  url.startsWith("http") && url.includes(".supabase.") && !url.includes("your-project-id") && anonKey.length > 20;

// На вебе сессию хранит localStorage, на телефоне — AsyncStorage.
// SecureStore не используем: он не рассчитан на длинные JWT-токены.
const storage = Platform.OS === "web" ? undefined : AsyncStorage;

export const supabase = createClient(
  isSupabaseConfigured ? url : "https://placeholder-nova.supabase.co",
  isSupabaseConfigured ? anonKey : "placeholder-anon-key",
  {
    auth: {
      storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === "web",
      flowType: "pkce",
    },
    realtime: { params: { eventsPerSecond: 10 } },
    global: { headers: { "x-client-info": "nova-messenger" } },
  }
);

/** Понятные пользователю тексты вместо английских ошибок Supabase */
export const humanError = (message?: string) => {
  if (!message) return "Что-то пошло не так. Попробуйте ещё раз.";
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Неверная почта или пароль";
  if (m.includes("user already registered") || m.includes("already been registered")) return "Такая почта уже зарегистрирована";
  if (m.includes("password should be at least")) return "Пароль должен быть не короче 6 символов";
  if (m.includes("unable to validate email") || m.includes("invalid email")) return "Неверный формат почты";
  if (m.includes("email not confirmed")) return "Почта не подтверждена. Выключите «Confirm email» в настройках Supabase.";
  if (m.includes("rate limit") || m.includes("too many")) return "Слишком много попыток. Подождите минуту.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Нет связи с сервером. Проверьте интернет.";
  if (m.includes("duplicate key") && m.includes("username")) return "Такой username уже занят";
  if (m.includes("token has expired") || (m.includes("otp") && (m.includes("expired") || m.includes("invalid")))) return "Неверный или просроченный код";
  if (m.includes("you can only request this after")) return "Код уже отправлен. Подождите немного и запросите снова.";
  if (m.includes("unsupported phone provider") || m.includes("sms provider") || m.includes("twilio")) return "Вход по номеру не настроен. Включите Phone и Send SMS hook в Supabase.";
  if (m.includes("phone") && (m.includes("invalid") || m.includes("format"))) return "Неверный номер телефона";
  return message;
};
