/**
 * Проверка связи с базой данных AVYRON.
 * Запуск:  node check-db.js
 * Делать это после того, как start.bat переустановил зависимости.
 */
const fs = require("fs");
const path = require("path");

function readEnv() {
  const file = path.join(__dirname, ".env");
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

(async () => {
  const env = readEnv();
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  console.log("\n=== Проверка AVYRON ===\n");

  if (!url || !key || url.includes("your-project-id")) {
    console.log("✗ В файле .env нет ключей Supabase.");
    process.exit(1);
  }
  console.log("  URL:", url);
  console.log("  Ключ:", key.slice(0, 22) + "…\n");

  let createClient;
  try {
    ({ createClient } = require("@supabase/supabase-js"));
  } catch {
    console.log("✗ Не установлены зависимости. Запустите сначала start.bat.");
    process.exit(1);
  }

  const version = require("@supabase/supabase-js/package.json").version;
  console.log("  supabase-js:", version);
  if (parseInt(version.split(".")[1], 10) < 118) {
    console.log("  ! Нужна версия 2.118 или новее — удалите node_modules и запустите start.bat.\n");
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const tables = ["profiles", "chats", "chat_members", "messages", "message_reactions", "stories"];
  let ok = true;

  for (const t of tables) {
    const { error } = await supabase.from(t).select("*", { count: "exact", head: true });
    if (error) {
      // 42501 / RLS — таблица есть, но доступ только после входа. Это нормально.
      const denied = /permission|row-level|JWT|rls/i.test(error.message);
      console.log(denied ? `✓ ${t} — есть (доступ по входу)` : `✗ ${t} — ${error.message}`);
      if (!denied) ok = false;
    } else {
      console.log(`✓ ${t} — есть`);
    }
  }

  const { error: rpcErr } = await supabase.rpc("get_my_chats");
  if (rpcErr && !/JWT|permission|auth/i.test(rpcErr.message)) {
    console.log("✗ Функция get_my_chats:", rpcErr.message);
    ok = false;
  } else {
    console.log("✓ функции базы на месте");
  }

  console.log(
    ok
      ? "\nВсё готово. Запускайте start.bat и регистрируйтесь в приложении.\n"
      : "\nЧего-то не хватает. Откройте Supabase → SQL Editor и выполните supabase/schema.sql ещё раз.\n"
  );
})().catch((e) => {
  console.log("\n✗ Нет связи с Supabase:", e.message);
  console.log("  Проверьте интернет и правильность URL в .env\n");
});
