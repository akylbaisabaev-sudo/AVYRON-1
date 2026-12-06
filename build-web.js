/**
 * Сборка веб-версии AVYRON для публикации в интернете.
 *
 * Запуск:  node build-web.js      (или двойной клик по build-web.bat)
 * Результат: папка dist — её можно просто перетащить на хостинг.
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const out = path.join(root, "dist");

// ── 1. Проверяем ключи ───────────────────────────────────────────────────────
const envFile = path.join(root, ".env");
if (!fs.existsSync(envFile) || fs.readFileSync(envFile, "utf8").includes("your-project-id")) {
  console.log("\n✗ Сначала пропишите ключи Supabase в файле .env\n");
  process.exit(1);
}

// ── 1b. Данные для политики конфиденциальности и условий ─────────────────────
// Эти страницы обязательны для магазинов: в них должны быть название владельца и почта поддержки.
// Читаем только нужные строки из .env (остальные строки файла не трогаем и не печатаем).
const readEnv = (name) => {
  const m = fs.readFileSync(envFile, "utf8").match(new RegExp("^\\s*" + name + "\\s*=\\s*(.*?)\\s*$", "m"));
  return m ? m[1].replace(/^["']|["']$/g, "") : "";
};
const legal = {
  operator: readEnv("NOVA_OPERATOR_NAME"),
  email: readEnv("EXPO_PUBLIC_SUPPORT_EMAIL"),
  site: readEnv("EXPO_PUBLIC_SITE_URL").replace(/\/+$/, ""),
  version: (/TERMS_VERSION\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(root, "src/lib/legal.ts"), "utf8")) || [])[1] || "",
};
const legalProblems = [];
if (!legal.operator) legalProblems.push("NOVA_OPERATOR_NAME — название владельца сервиса (компания или ваше имя), например AVYRON Labs LLC");
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(legal.email)) legalProblems.push("EXPO_PUBLIC_SUPPORT_EMAIL — почта поддержки, например help@вашдомен.com");
if (!legal.version) legalProblems.push("TERMS_VERSION не найден в src/lib/legal.ts");
if (legalProblems.length) {
  console.log("\n✗ Для страниц «Политика конфиденциальности» и «Условия» не хватает данных в файле .env:\n");
  legalProblems.forEach((t) => console.log("   • " + t));
  console.log("\n  Добавьте эти строки в .env и запустите сборку снова.\n");
  process.exit(1);
}

// ── 2. Собираем ──────────────────────────────────────────────────────────────
console.log("\nСобираю веб-версию, это займёт около минуты...\n");
fs.rmSync(out, { recursive: true, force: true });
execSync(`npx expo export --platform web --output-dir dist --clear`, { stdio: "inherit", cwd: root });

// ── 3. Иконки для телефонов ──────────────────────────────────────────────────
const assets = path.join(root, "assets");
// Берём уменьшенные копии, если они есть: заставка грузит icon-192 при каждом запуске,
// и 80 КБ вместо ~20 КБ заметны на медленном интернете.
const pick = (...names) => path.join(assets, names.find((n) => fs.existsSync(path.join(assets, n))));
fs.copyFileSync(pick("icon-512.png", "icon.png"), path.join(out, "icon-512.png"));
fs.copyFileSync(pick("logo-192.png", "logo-small.png"), path.join(out, "icon-192.png"));
fs.copyFileSync(pick("logo-192.png", "logo-small.png"), path.join(out, "apple-touch-icon.png"));

// ── 3b. Шрифт иконок рядом с сайтом ─────────────────────────────────────────
// Expo кладёт шрифты в assets/node_modules/..., а многие хостинги (в том числе
// Netlify) папки node_modules при загрузке пропускают — и вместо иконок
// получаются пустые квадраты. Поэтому кладём копию в /fonts и подключаем её
// через @font-face прямо в index.html.
const findFont = (dir, name) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const found = findFont(p, name);
      if (found) return found;
    } else if (e.name.startsWith(name) && e.name.endsWith(".ttf")) {
      return p;
    }
  }
  return null;
};

const fontsDir = path.join(out, "fonts");
fs.mkdirSync(fontsDir, { recursive: true });

const iconFont =
  findFont(path.join(out, "assets"), "Ionicons") ||
  path.join(root, "node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf");

if (!fs.existsSync(iconFont)) {
  console.log("\n✗ Не нашёл шрифт иконок Ionicons.ttf\n");
  process.exit(1);
}
fs.copyFileSync(iconFont, path.join(fontsDir, "Ionicons.ttf"));

// Перенаправляем ссылку на шрифт внутри собранного кода на /fonts/Ionicons.ttf,
// иначе приложение продолжит стучаться в node_modules и получать 404.
const jsDir = path.join(out, "_expo/static/js/web");
if (fs.existsSync(jsDir)) {
  const oldUrl = "/assets/" + path.relative(path.join(out, "assets"), iconFont).split(path.sep).join("/");
  for (const file of fs.readdirSync(jsDir).filter((f) => f.endsWith(".js"))) {
    const fp = path.join(jsDir, file);
    const code = fs.readFileSync(fp, "utf8");
    if (code.includes(oldUrl)) {
      fs.writeFileSync(fp, code.split(oldUrl).join("/fonts/Ionicons.ttf"));
    }
  }
}

// ── 3b2. Старые телефоны и браузеры ─────────────────────────────────────────
// Переписываем «новый» синтаксис (?. ?? поля классов) в тот, что понимает
// iOS 12+ / Chrome 66+. Если что-то пошло не так — остаётся обычная сборка.
if (process.env.NOVA_NO_DOWNLEVEL !== "1") {
  const jsWeb = path.join(out, "_expo/static/js/web");
  if (fs.existsSync(jsWeb)) {
    try {
      const { downlevel } = require("./downlevel.js");
      for (const file of fs.readdirSync(jsWeb).filter((f) => f.endsWith(".js"))) {
        const fp = path.join(jsWeb, file);
        console.log("Подгоняю под старые браузеры: " + file);
        fs.writeFileSync(fp, downlevel(fp));
      }
    } catch (err) {
      console.log("⚠ Не удалось адаптировать код под старые браузеры (сборка продолжается как есть): " + (err && err.message));
    }
  }
}

// Остальные наборы иконок не используются — убираем, экономим около 3 МБ.
fs.rmSync(path.join(out, "assets/node_modules/@expo/vector-icons"), { recursive: true, force: true });

// ── 3c. Фоновая часть для уведомлений ───────────────────────────────────────
// Файл обязан лежать в корне сайта, иначе браузер не даст ему показывать
// уведомления для всех страниц.
const swSrc = path.join(root, "public", "sw.js");
if (fs.existsSync(swSrc)) {
  fs.copyFileSync(swSrc, path.join(out, "sw.js"));
} else {
  console.log("⚠ Не нашёл public/sw.js — уведомления при закрытом приложении работать не будут");
}

// ── 3d. Эффекты эмодзи и проигрыватель для них ──────────────────────────────
// public/fx — анимации (.tgs), public/vendor — библиотека Lottie. Копируем явно, как и sw.js.
for (const dir of ["fx", "vendor"]) {
  const src = path.join(root, "public", dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, path.join(out, dir), { recursive: true });
  } else {
    console.log("⚠ Не нашёл public/" + dir + " — эффекты эмодзи работать не будут");
  }
}

// ── 4. Манифест: приложение можно добавить на домашний экран ──────────────────
fs.writeFileSync(
  path.join(out, "manifest.webmanifest"),
  JSON.stringify(
    {
      name: "AVYRON Messenger",
      short_name: "AVYRON",
      description: "Быстрый мессенджер для общения без границ",
      start_url: "/",
      display: "standalone",
      orientation: "portrait",
      background_color: "#090A16",
      theme_color: "#090A16",
      lang: "ru",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    null,
    2
  )
);

// ── 5. Любой адрес отдаёт index.html (для Netlify / Cloudflare Pages) ─────────
fs.writeFileSync(path.join(out, "_redirects"), "/*  /index.html  200\n");

// ── 5b. Политика конфиденциальности, условия, удаление аккаунта ───────────────
// Это обычные файлы: Netlify отдаёт существующие файлы раньше, чем срабатывает правило выше.
const { renderLegalPages } = require("./legal/pages.js");
for (const [file, content] of Object.entries(renderLegalPages(legal))) {
  fs.writeFileSync(path.join(out, file), content);
}
console.log("✓ Страницы privacy.html, terms.html и delete-account.html готовы");

// Файлы с хешем в имени (_expo/static, assets) не меняются — телефон хранит их год и при
// следующем открытии не скачивает заново. Страница и фоновый скрипт всегда свежие.
fs.writeFileSync(
  path.join(out, "_headers"),
  [
    "/_expo/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/fonts/*",
    "  Cache-Control: public, max-age=2592000",
    "/fx/*",
    "  Cache-Control: public, max-age=2592000",
    "/vendor/*",
    "  Cache-Control: public, max-age=2592000",
    "/",
    "  Cache-Control: no-cache",
    "/index.html",
    "  Cache-Control: no-cache",
    "/sw.js",
    "  Cache-Control: no-cache",
    "",
  ].join("\n")
);

// ── 6. Дорабатываем index.html ───────────────────────────────────────────────
const indexPath = path.join(out, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

html = html.replace('<html lang="en">', '<html lang="ru">');

html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />'
);

const head = `
    <style>
      /* шрифт иконок — подключаем сами, чтобы не зависеть от хостинга */
      @font-face {
        font-family: "ionicons";
        src: url("/fonts/Ionicons.ttf") format("truetype");
        font-weight: normal;
        font-style: normal;
        font-display: block;
      }
    </style>
    <link rel="preload" href="/fonts/Ionicons.ttf" as="font" type="font/ttf" crossorigin />
    <meta name="description" content="AVYRON — быстрый мессенджер: чаты, группы, каналы, истории и реакции." />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="AVYRON" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta property="og:title" content="AVYRON Messenger" />
    <meta property="og:description" content="Быстрый мессенджер для общения без границ" />
    <meta property="og:image" content="/icon-512.png" />
    <meta property="og:type" content="website" />
    <style>
      /* убираем плавающий бейдж «Powered by Netlify» (iframe, который Netlify вставляет сам) */
      #nl-badge-frame { display: none !important; }
      body { background: #090A16; margin: 0; }
      /* Заставка, пока грузится приложение (цвета — как в самом приложении) */
      #nova-boot {
        position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
        background: #090A16; z-index: 9999; transition: opacity .4s ease;
      }
      #nova-boot img { width: 110px; height: 110px; border-radius: 28px; animation: novaPulse 1.8s ease-in-out infinite; }
      @keyframes novaPulse {
        0%, 100% { transform: scale(.95); opacity: .65; }
        50%      { transform: scale(1.03); opacity: 1; }
      }
    </style>
    <script>
      // Заплатки для старых браузеров (iOS 12 и подобные): без них приложение падает на ровном месте.
      (function () {
        try {
          var def = function (obj, name, fn) {
            if (!obj[name]) Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true });
          };
          if (typeof globalThis === "undefined") window.globalThis = window;
          def(Object, "fromEntries", function (it) {
            var o = {}; var a = Array.from(it);
            for (var i = 0; i < a.length; i++) o[a[i][0]] = a[i][1];
            return o;
          });
          def(Array.prototype, "flat", function (d) {
            d = d === undefined ? 1 : d;
            var r = [];
            (function f(a, n) {
              for (var i = 0; i < a.length; i++) { if (Array.isArray(a[i]) && n > 0) f(a[i], n - 1); else r.push(a[i]); }
            })(this, d);
            return r;
          });
          def(Array.prototype, "flatMap", function (fn, t) { return Array.prototype.map.call(this, fn, t).flat(1); });
          if (window.Promise) {
            def(Promise, "allSettled", function (ps) {
              return Promise.all(Array.from(ps).map(function (p) {
                return Promise.resolve(p).then(
                  function (v) { return { status: "fulfilled", value: v }; },
                  function (r) { return { status: "rejected", reason: r }; }
                );
              }));
            });
          }
          if (typeof window.queueMicrotask === "undefined") window.queueMicrotask = function (f) { Promise.resolve().then(f); };
          var c = window.crypto;
          if (c && !c.randomUUID && c.getRandomValues) {
            c.randomUUID = function () {
              var b = new Uint8Array(16); c.getRandomValues(b);
              b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
              var h = [];
              for (var i = 0; i < 16; i++) h.push((b[i] + 256).toString(16).slice(1));
              return h.slice(0, 4).join("") + "-" + h.slice(4, 6).join("") + "-" + h.slice(6, 8).join("") + "-" + h.slice(8, 10).join("") + "-" + h.slice(10).join("");
            };
          }
        } catch (e) {}
      })();
    </script>
    <script>
      // Цвет страницы выбираем ДО первой отрисовки по выбранной теме (иначе мелькает чужой цвет)
      (function () {
        var dark = true;
        try {
          var m = localStorage.getItem("nova.themeMode");
          dark = m === "dark" ? true : m === "light" ? false : !(window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches);
        } catch (e) {}
        var bg = dark ? "#090A16" : "#F4F3FB";
        document.documentElement.style.background = bg;
        document.documentElement.style.colorScheme = dark ? "dark" : "light";
        var st = document.createElement("style");
        st.textContent = "body, #nova-boot { background: " + bg + " !important; }";
        document.head.appendChild(st);
      })();
    </script>
`;
html = html.replace("</head>", `${head}  </head>`);

html = html.replace(
  '<div id="root"></div>',
  `<div id="root"></div>
    <div id="nova-boot"><img src="/icon-192.png" alt="AVYRON" /></div>
    <script>
      // Заставка не пропадает, пока приложение не проверило вход и не загрузило шрифт:
      // приложение само сообщает window.__novaReady("auth") и ("fonts").
      (function () {
        var boot = document.getElementById("nova-boot");
        var flags = { auth: false, fonts: false };
        var done = false;
        var hide = function () {
          if (done || !boot) return;
          done = true;
          boot.style.opacity = "0";
          setTimeout(function () { boot && boot.remove(); }, 450);
        };
        window.__novaReady = function (key) {
          flags[key] = true;
          if (flags.auth && flags.fonts) hide();
        };
        var root = document.getElementById("root");
        var note = null;
        var showNote = function (title, text, withButton) {
          if (done || !boot) return;
          if (!note) {
            note = document.createElement("div");
            note.style.cssText = "position:absolute;left:0;right:0;bottom:12%;padding:0 28px;text-align:center;font:15px/1.45 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#9A9AB0";
            boot.appendChild(note);
          }
          note.innerHTML = "";
          var t = document.createElement("div");
          t.style.cssText = "color:#fff;font-weight:700;font-size:17px;margin-bottom:6px";
          t.appendChild(document.createTextNode(title));
          note.appendChild(t);
          note.appendChild(document.createTextNode(text));
          if (withButton) {
            var b = document.createElement("button");
            b.appendChild(document.createTextNode("Перезагрузить"));
            b.style.cssText = "display:block;margin:16px auto 0;padding:11px 26px;border:0;border-radius:22px;background:#7C5CFF;color:#fff;font-size:15px;font-weight:700";
            b.onclick = function () { location.reload(); };
            note.appendChild(b);
          }
        };
        // Код не запустился (старый браузер) — говорим об этом сразу, а не крутим заставку вечно
        window.addEventListener("error", function (e) {
          if (flags.auth || done) return;
          var m = (e && e.message) || "";
          var isScript = e && e.target && e.target !== window && e.target.tagName === "SCRIPT";
          if (isScript || /SyntaxError|Unexpected (token|identifier)|Invalid or unexpected/i.test(m)) {
            showNote("Не удалось запустить AVYRON", "Возможно, браузер устарел. Обновите его или откройте сайт в свежем Chrome или Safari.", true);
          }
        }, true);
        setTimeout(function () {
          if (done) return;
          if (root && root.childNodes.length) hide(); // приложение уже нарисовалось — просто убираем заставку
          else showNote("Загрузка идёт дольше обычного…", "Проверьте интернет — как только страница загрузится, AVYRON откроется сама.", false);
        }, 8000);
        setTimeout(function () {
          if (done) return;
          if (root && root.childNodes.length) hide();
          else showNote("AVYRON не загрузилась", "Проверьте интернет или обновите браузер.", true);
        }, 25000);
      })();
    </script>`
);

fs.writeFileSync(indexPath, html);

// ── 7. Итог ──────────────────────────────────────────────────────────────────
const size = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((acc, e) => {
    const p = path.join(dir, e.name);
    return acc + (e.isDirectory() ? size(p) : fs.statSync(p).size);
  }, 0);

console.log(`\n✓ Готово. Папка dist — ${(size(out) / 1048576).toFixed(1)} МБ`);
console.log("\nЧто дальше:");
console.log("  1. Откройте  https://app.netlify.com/drop");
console.log("  2. Перетащите туда папку dist");
console.log("  3. Через 20 секунд получите ссылку вида  https://что-то.netlify.app\n");
