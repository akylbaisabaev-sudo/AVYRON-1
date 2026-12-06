/**
 * Юридические страницы AVYRON: политика конфиденциальности, условия использования, удаление аккаунта.
 * Это единственный источник текста: build-web.js кладёт готовые privacy.html, terms.html и
 * delete-account.html в dist, а приложение ссылается на них (src/lib/legal.ts).
 *
 * Тексты описывают то, что приложение делает на самом деле. Если вы добавляете новый сбор данных
 * (аналитику, платежи, новый сервис), сначала допишите его сюда. Перед публикацией в магазинах
 * тексты должен прочитать юрист: это шаблон, а не юридическая консультация.
 */

const MONTHS_RU = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** «2026-12» → «декабрь 2026» / «December 2026» */
const versionLabel = (version, lang) => {
  const m = /^(\d{4})-(\d{2})$/.exec(version);
  if (!m) return version;
  const idx = Number(m[2]) - 1;
  return lang === "ru" ? `${MONTHS_RU[idx]} ${m[1]}` : `${MONTHS_EN[idx]} ${m[1]}`;
};

// ───────────────────────────────── Тексты ───────────────────────────────────
// В тексте можно писать {{EMAIL}}, {{OPERATOR}} и {{SITE}}: они подставляются при сборке.

const PRIVACY = {
  ru: {
    title: "Политика конфиденциальности",
    lead: "Здесь рассказано, какие данные AVYRON получает от вас, зачем они нужны и как их удалить. Мы стараемся писать просто и без недомолвок.",
    sections: [
      {
        h: "1. Кто мы",
        p: ["Мессенджер AVYRON предоставляет {{OPERATOR}} («AVYRON», «мы»). По всем вопросам о данных пишите на {{EMAIL}}."],
      },
      {
        h: "2. Какие данные мы получаем",
        ul: [
          "<b>Номер телефона.</b> Нужен для входа. Код входа приходит в Telegram от бота AVYRON, поэтому мы храним связь «номер телефона ↔ чат с ботом» (идентификаторы чата и аккаунта Telegram).",
          "<b>Профиль:</b> имя, @username, фото или видео профиля, текст «о себе», статус, время последнего посещения и признак «в сети» (их можно скрыть в настройках приватности).",
          "<b>Ваш контент:</b> сообщения, фото, видео, файлы, голосовые и видеосообщения, реакции, истории, закреплённые сообщения, контакты, чаты и папки. Если вы отправляете геопозицию, мы получаем её координаты.",
          "<b>Звонки:</b> журнал (кто звонил, когда и сколько длился звонок). Звук и видео идут напрямую между устройствами и не записываются; если прямое соединение невозможно, они проходят через промежуточный сервер (TURN) в зашифрованном виде.",
          "<b>Технические данные:</b> случайный идентификатор устройства, отпечаток устройства и браузера, IP-адрес, сведения о браузере (user-agent), подписка на push-уведомления. Они нужны для защиты от злоупотреблений и блокировки нарушителей.",
          "<b>Жалобы и блокировки:</b> жалобы, которые вы отправляете, и список людей, которых вы заблокировали.",
          "<b>Подписка Premium:</b> статус и срок действия. Платежей в приложении сейчас нет, платёжные данные мы не получаем.",
        ],
      },
      {
        h: "3. Зачем мы это используем",
        ul: [
          "чтобы вы могли входить, общаться, звонить и пользоваться функциями AVYRON;",
          "чтобы присылать уведомления о сообщениях и звонках;",
          "чтобы защищать сервис: рассматривать жалобы, блокировать нарушителей, бороться со спамом и мошенничеством;",
          "чтобы выполнять требования закона.",
        ],
        p: ["Мы не продаём ваши данные, не показываем рекламу и не используем сообщения для профилирования или обучения моделей."],
      },
      {
        h: "4. Шифрование и доступ к сообщениям",
        p: [
          "Данные передаются по защищённому соединению (HTTPS/TLS). Сообщения хранятся на сервере и <b>не защищены сквозным шифрованием</b>: технически они доступны администраторам сервиса. Мы обращаемся к ним только чтобы рассмотреть жалобу, расследовать нарушение, обеспечить безопасность или выполнить требование закона. Другие пользователи видят только то, что им разрешено правилами доступа базы данных (участники чата видят чат).",
          "Фото, видео и файлы из чатов хранятся в хранилище по длинным случайным адресам. Любой, у кого есть такая ссылка, может открыть файл, поэтому не пересылайте ссылки на личные файлы посторонним. При удалении аккаунта ваши файлы удаляются.",
        ],
      },
      {
        h: "5. Кому и зачем мы передаём данные",
        p: ["Мы пользуемся сервисами, без которых AVYRON не работает. Они получают только то, что нужно для их задачи:"],
        ul: [
          "<b>Supabase</b> — база данных, хранилище файлов и серверные функции. Здесь лежат все данные из раздела 2.",
          "<b>Netlify</b> — хостинг сайта и веб-версии приложения.",
          "<b>Telegram</b> — бот AVYRON отправляет вам код входа; Telegram видит свою переписку с ботом.",
          "<b>ИИ-сервис</b> (Groq или аналог) — получает запись голосового сообщения, когда пользователь Premium нажимает «Расшифровать»; текст одного сообщения, когда он нажимает «Перевести»; и текст последних сообщений чата (до 150), когда он запрашивает «Сводку чата». Мы отправляем только то, что вы сами запросили, и не передаём остальное содержимое чатов.",
          "<b>Серверы звонков</b> — публичные STUN-серверы (Google, Cloudflare) видят ваш IP-адрес при установке звонка; при необходимости используется TURN-сервер ретрансляции.",
          "<b>OpenStreetMap</b> — показывает карту в сообщениях с геопозицией; их серверы получают ваш IP-адрес и запрашиваемый участок карты.",
          "<b>Службы push-уведомлений</b> браузера и платформы (Google, Apple, Mozilla) — доставляют уведомления.",
          "<b>Государственные органы</b> — только если этого требует закон или нужно защитить жизнь и безопасность людей.",
        ],
        p2: ["Серверы этих сервисов могут находиться за пределами вашей страны."],
      },
      {
        h: "6. Сколько мы храним данные",
        ul: [
          "Данные аккаунта и переписка хранятся, пока существует ваш аккаунт.",
          "Когда вы удаляете аккаунт, мы удаляем профиль, ваши личные чаты, ваши сообщения в группах и каналах, истории, загруженные файлы и записи об устройствах. Подробности — на странице «Удаление аккаунта».",
          "Жалобы на нарушения мы можем хранить без вашего имени и текста, пока это нужно для безопасности. Записи о блокировке устройства могут сохраняться, чтобы заблокированный нарушитель не вернулся.",
          "Копии в резервных копиях хостинга исчезают в течение срока их хранения (не более 30 дней).",
        ],
      },
      {
        h: "7. Ваши права",
        p: [
          "Вы можете в любой момент: изменить данные профиля, скрыть статус «в сети», заблокировать человека, удалить свои сообщения и <a href=\"{{SITE}}/delete-account.html\">удалить аккаунт</a>. Вы также вправе запросить копию своих данных, исправление или удаление, возразить против обработки и пожаловаться в орган по защите персональных данных своей страны. Напишите нам: {{EMAIL}}.",
        ],
      },
      {
        h: "8. Дети",
        p: ["AVYRON предназначена для людей не младше 16 лет. Если мы узнаем, что аккаунт создал человек младше этого возраста, мы удалим его."],
      },
      {
        h: "9. Изменения",
        p: ["Если мы изменим эту политику, мы обновим страницу и номер версии, а в приложении попросим вас принять новую редакцию."],
      },
      {
        h: "10. Контакты",
        p: ["{{OPERATOR}}, {{EMAIL}}"],
      },
    ],
  },
  en: {
    title: "Privacy Policy",
    lead: "This page explains what data AVYRON receives from you, why it is needed and how to delete it. We try to write plainly and leave nothing out.",
    sections: [
      {
        h: "1. Who we are",
        p: ["The AVYRON messenger is provided by {{OPERATOR}} (“AVYRON”, “we”). For any question about your data write to {{EMAIL}}."],
      },
      {
        h: "2. Data we receive",
        ul: [
          "<b>Phone number.</b> Used to sign in. The sign-in code is sent through Telegram by the AVYRON bot, so we store a link between your phone number and your chat with the bot (Telegram chat and account identifiers).",
          "<b>Profile:</b> name, @username, profile photo or video, bio, status, last-seen time and online indicator (both can be hidden in privacy settings).",
          "<b>Your content:</b> messages, photos, videos, files, voice and video messages, reactions, stories, pinned messages, contacts, chats and folders. If you send a location, we receive its coordinates.",
          "<b>Calls:</b> a call log (who called, when, for how long). Audio and video go directly between devices and are not recorded; when a direct connection is impossible they pass through a relay (TURN) server in encrypted form.",
          "<b>Technical data:</b> a random device identifier, a device and browser fingerprint, IP address, browser details (user-agent) and the push-notification subscription. They protect the service against abuse and let us block offenders.",
          "<b>Reports and blocks:</b> the reports you submit and the list of people you have blocked.",
          "<b>Premium subscription:</b> status and expiry. There are no payments in the app at the moment and we receive no payment details.",
        ],
      },
      {
        h: "3. What we use it for",
        ul: [
          "so you can sign in, chat, call and use AVYRON features;",
          "to send notifications about messages and calls;",
          "to protect the service: review reports, block offenders, fight spam and fraud;",
          "to comply with the law.",
        ],
        p: ["We do not sell your data, we do not show advertising and we do not use messages for profiling or for training models."],
      },
      {
        h: "4. Encryption and access to messages",
        p: [
          "Data is sent over secure connections (HTTPS/TLS). Messages are stored on the server and are <b>not end-to-end encrypted</b>: technically they are accessible to the service administrators. We open them only to review a report, investigate a violation, keep the service safe or comply with a legal request. Other users see only what the database access rules allow (chat members see the chat).",
          "Photos, videos and files from chats are stored at long random addresses. Anyone who has such a link can open the file, so do not share links to private files with strangers. When you delete your account, your files are deleted.",
        ],
      },
      {
        h: "5. Who receives data and why",
        p: ["We use services AVYRON cannot run without. Each receives only what its task needs:"],
        ul: [
          "<b>Supabase</b> — database, file storage and server functions. All data from section 2 is stored here.",
          "<b>Netlify</b> — hosting of the website and the web version of the app.",
          "<b>Telegram</b> — the AVYRON bot sends you the sign-in code; Telegram sees its own conversation with the bot.",
          "<b>AI service</b> (Groq or similar) — receives a voice recording when a Premium user taps “Transcribe”; the text of a single message when they tap “Translate”; and the text of the latest messages of a chat (up to 150) when they request a “Chat summary”. We send only what you requested, never the rest of your chats.",
          "<b>Call servers</b> — public STUN servers (Google, Cloudflare) see your IP address while a call is set up; a TURN relay is used when needed.",
          "<b>OpenStreetMap</b> — shows the map in location messages; its servers receive your IP address and the map area requested.",
          "<b>Push-notification services</b> of your browser and platform (Google, Apple, Mozilla) — deliver notifications.",
          "<b>Public authorities</b> — only when the law requires it or to protect people’s lives and safety.",
        ],
        p2: ["The servers of these services may be located outside your country."],
      },
      {
        h: "6. How long we keep data",
        ul: [
          "Account data and conversations are kept while your account exists.",
          "When you delete your account we delete your profile, your private chats, your messages in groups and channels, stories, uploaded files and device records. Details are on the “Delete account” page.",
          "We may keep reports of violations without your name and text for as long as safety requires. Device-block records may be kept so that a blocked offender cannot return.",
          "Copies in hosting backups disappear within the backup retention period (no more than 30 days).",
        ],
      },
      {
        h: "7. Your rights",
        p: [
          "At any time you can edit your profile, hide your online status, block a person, delete your messages and <a href=\"{{SITE}}/delete-account.html\">delete your account</a>. You may also ask for a copy of your data, for correction or deletion, object to processing and complain to the data-protection authority of your country. Write to us: {{EMAIL}}.",
        ],
      },
      {
        h: "8. Children",
        p: ["AVYRON is intended for people aged 16 or older. If we learn that an account was created by someone younger, we will delete it."],
      },
      {
        h: "9. Changes",
        p: ["If we change this policy we will update this page and its version number, and the app will ask you to accept the new edition."],
      },
      {
        h: "10. Contact",
        p: ["{{OPERATOR}}, {{EMAIL}}"],
      },
    ],
  },
};

const TERMS = {
  ru: {
    title: "Условия использования",
    lead: "Пользуясь AVYRON, вы принимаете эти условия. Если вы с ними не согласны, не пользуйтесь приложением.",
    sections: [
      {
        h: "1. Аккаунт",
        ul: [
          "Вам должно быть не меньше 16 лет.",
          "Вы входите по своему номеру телефона и отвечаете за всё, что происходит в вашем аккаунте. Не передавайте коды входа другим людям.",
          "Указывайте о себе правду и не выдавайте себя за другого человека или организацию.",
        ],
      },
      {
        h: "2. Что нельзя делать",
        p: ["В AVYRON запрещено публиковать и отправлять:"],
        ul: [
          "любые материалы, где изображено или описано сексуальное насилие над детьми или иной вред несовершеннолетним (мы сообщаем о таком властям);",
          "угрозы, призывы к насилию, терроризму и самоповреждению;",
          "травлю, унижения, разжигание ненависти;",
          "откровенные сексуальные материалы без согласия изображённых людей;",
          "мошенничество, фишинг, выманивание денег и кодов, вредоносные файлы и ссылки;",
          "спам и массовые рассылки;",
          "материалы, нарушающие чужие права или закон.",
        ],
        p2: ["Нельзя также обходить блокировки, создавать новые аккаунты ради возврата после блокировки и мешать работе сервиса."],
      },
      {
        h: "3. Ваш контент",
        p: ["Сообщения и файлы остаются вашими. Вы разрешаете AVYRON хранить их и передавать участникам ваших чатов, а также обрабатывать для работы сервиса (например, показывать превью и расшифровывать голосовые, переводить сообщения и составлять сводку чата по вашему запросу). Вы отвечаете за то, что отправляете."],
      },
      {
        h: "4. Жалобы и модерация",
        ul: [
          "Пожаловаться можно на сообщение, человека, группу или канал: в меню сообщения или в профиле. Жалобу видят только администраторы, автор о ней не узнает.",
          "Заблокированный вами человек не может писать и звонить вам, а его сообщения в группах скрыты у вас.",
          "Мы рассматриваем жалобы и стараемся ответить в течение 24 часов. Мы можем удалить контент, ограничить или закрыть доступ к аккаунту, включая блокировку устройства, и сообщить властям, если есть угроза жизни или это требует закон.",
        ],
      },
      {
        h: "5. AVYRON Premium",
        p: ["Сейчас возможности Premium открывает команда AVYRON, оплаты в приложении нет. Если оформление подписки появится, условия оплаты, продления и отмены будут показаны до покупки, а эти условия будут обновлены."],
      },
      {
        h: "6. Права на приложение",
        p: ["Приложение, его дизайн и код принадлежат {{OPERATOR}} или лицензируются ему. Вы получаете право пользоваться приложением для личного общения, но не копировать и не перепродавать его."],
      },
      {
        h: "7. Ограничение ответственности",
        p: ["Мы стараемся, чтобы AVYRON работала без сбоев, но не можем этого гарантировать: сервис предоставляется «как есть». В пределах, разрешённых законом, мы не отвечаем за потерю данных, перебои в работе и действия других пользователей. Это не ограничивает ваши права потребителя, которые нельзя ограничить по закону."],
      },
      {
        h: "8. Прекращение",
        p: ["Вы можете в любой момент <a href=\"{{SITE}}/delete-account.html\">удалить аккаунт</a>. Мы можем закрыть доступ, если вы нарушили эти условия или закон."],
      },
      {
        h: "9. Изменения",
        p: ["Мы можем изменить эти условия. Новую редакцию мы покажем в приложении, и для продолжения её нужно принять."],
      },
      {
        h: "10. Контакты",
        p: ["{{OPERATOR}}, {{EMAIL}}"],
      },
    ],
  },
  en: {
    title: "Terms of Use",
    lead: "By using AVYRON you accept these terms. If you do not agree, do not use the app.",
    sections: [
      {
        h: "1. Account",
        ul: [
          "You must be at least 16 years old.",
          "You sign in with your own phone number and you are responsible for everything that happens in your account. Do not share sign-in codes.",
          "Be truthful about who you are and do not impersonate a person or organization.",
        ],
      },
      {
        h: "2. What is not allowed",
        p: ["It is forbidden to publish or send on AVYRON:"],
        ul: [
          "any material showing or describing sexual abuse of children or other harm to minors (we report it to the authorities);",
          "threats, calls to violence, terrorism or self-harm;",
          "bullying, harassment, hate speech;",
          "explicit sexual material without the consent of the people shown;",
          "fraud, phishing, attempts to obtain money or codes, malicious files and links;",
          "spam and mass mailings;",
          "material that violates the rights of others or the law.",
        ],
        p2: ["You also must not evade blocks, create new accounts to return after a block, or interfere with the service."],
      },
      {
        h: "3. Your content",
        p: ["Your messages and files remain yours. You allow AVYRON to store them and deliver them to the members of your chats, and to process them to run the service (for example, to show previews and to transcribe voice messages, translate messages and summarize a chat on request). You are responsible for what you send."],
      },
      {
        h: "4. Reports and moderation",
        ul: [
          "You can report a message, a person, a group or a channel from the message menu or the profile. Only administrators see a report; the author is not told.",
          "A person you block cannot message or call you, and their messages in groups are hidden for you.",
          "We review reports and aim to respond within 24 hours. We may remove content, restrict or close access to an account, including blocking a device, and notify the authorities when a life is at risk or the law requires it.",
        ],
      },
      {
        h: "5. AVYRON Premium",
        p: ["Premium features are currently unlocked by the AVYRON team and there is no payment in the app. If subscriptions are introduced, the price, renewal and cancellation terms will be shown before purchase and these terms will be updated."],
      },
      {
        h: "6. Rights in the app",
        p: ["The app, its design and code belong to {{OPERATOR}} or are licensed to it. You may use the app for personal communication but may not copy or resell it."],
      },
      {
        h: "7. Limitation of liability",
        p: ["We work to keep AVYRON running without failures but cannot guarantee it: the service is provided “as is”. To the extent the law allows, we are not liable for data loss, outages or the actions of other users. This does not limit consumer rights that cannot be limited by law."],
      },
      {
        h: "8. Termination",
        p: ["You can <a href=\"{{SITE}}/delete-account.html\">delete your account</a> at any time. We may close access if you break these terms or the law."],
      },
      {
        h: "9. Changes",
        p: ["We may change these terms. We will show the new edition in the app and you will need to accept it to continue."],
      },
      {
        h: "10. Contact",
        p: ["{{OPERATOR}}, {{EMAIL}}"],
      },
    ],
  },
};

const DELETE = {
  ru: {
    title: "Удаление аккаунта и данных",
    lead: "Вы можете удалить аккаунт AVYRON и связанные с ним данные в любой момент. Это необратимо.",
    sections: [
      {
        h: "Как удалить аккаунт в приложении",
        ol: [
          "Войдите в AVYRON и откройте вкладку «Профиль».",
          "Выберите «Аккаунт и правила», затем «Удалить аккаунт».",
          "Прочитайте, что будет удалено, наберите слово УДАЛИТЬ и подтвердите.",
        ],
        p: ["Аккаунт удаляется сразу."],
      },
      {
        h: "Что удаляется",
        ul: [
          "профиль: имя, @username, фото, «о себе», номер телефона и настройки;",
          "ваши личные чаты и «Избранное» (они исчезают и у собеседников);",
          "ваши сообщения в группах и каналах, ваши истории и загруженные файлы;",
          "контакты, папки, журнал звонков, подписки на уведомления, записи об устройствах, список заблокированных вами людей и подписка Premium;",
          "привязка номера к боту входа в Telegram.",
        ],
      },
      {
        h: "Что может сохраниться",
        ul: [
          "жалобы на нарушения, очищенные от вашего имени и текста, пока это нужно для безопасности;",
          "записи о блокировке устройства, если ваш аккаунт был закрыт за нарушение;",
          "группа, в которой вы были владельцем, переходит администратору или старейшему участнику; канал без администратора удаляется;",
          "копии в резервных копиях хостинга, которые исчезают не позже чем через 30 дней.",
        ],
      },
      {
        h: "Нет доступа к приложению?",
        p: ["Напишите на {{EMAIL}} со словами «Удалить аккаунт AVYRON» и укажите номер телефона аккаунта. Чтобы убедиться, что запрос отправил владелец номера, мы можем попросить подтвердить его через бота AVYRON в Telegram. Ответим в течение 30 дней."],
      },
    ],
  },
  en: {
    title: "Delete your account and data",
    lead: "You can delete your AVYRON account and the data linked to it at any time. This cannot be undone.",
    sections: [
      {
        h: "How to delete your account in the app",
        ol: [
          "Sign in to AVYRON and open the “Profile” tab.",
          "Choose “Account & rules”, then “Delete account”.",
          "Read what will be deleted, type the word УДАЛИТЬ (“DELETE” in Russian) and confirm.",
        ],
        p: ["The account is deleted immediately."],
      },
      {
        h: "What is deleted",
        ul: [
          "your profile: name, @username, photo, bio, phone number and settings;",
          "your private chats and Saved messages (they also disappear for the people you talked to);",
          "your messages in groups and channels, your stories and uploaded files;",
          "contacts, folders, call log, notification subscriptions, device records, your list of blocked people and your Premium subscription;",
          "the link between your number and the Telegram sign-in bot.",
        ],
      },
      {
        h: "What may remain",
        ul: [
          "reports of violations, stripped of your name and text, for as long as safety requires;",
          "device-block records if your account was closed for a violation;",
          "a group you owned passes to an administrator or the longest-standing member; a channel with no administrator is deleted;",
          "copies in hosting backups, which disappear no later than 30 days later.",
        ],
      },
      {
        h: "No access to the app?",
        p: ["Write to {{EMAIL}} with “Delete my AVYRON account” and give the phone number of the account. To make sure the request comes from the owner of the number we may ask you to confirm it through the AVYRON bot in Telegram. We will reply within 30 days."],
      },
    ],
  },
};

// ──────────────────────────────── Вёрстка ───────────────────────────────────

const CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#0B0B14;color:#E8E8F2;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:#A78BFA}
header{border-bottom:1px solid #23233A;background:#10101C}
.wrap{max-width:780px;margin:0 auto;padding:0 20px}
header .wrap{display:flex;align-items:center;gap:12px;height:60px}
header img{width:32px;height:32px;border-radius:9px}
header b{letter-spacing:3px;font-size:17px}
header nav{margin-left:auto;display:flex;gap:16px;font-size:14px}
main{padding:28px 0 64px}
h1{font-size:30px;line-height:1.25;margin:28px 0 8px}
h2{font-size:19px;margin:30px 0 8px}
.lead{color:#B5B5CC;margin:0 0 6px}
.meta{color:#8A8AA6;font-size:13.5px;margin:0 0 4px}
ul,ol{padding-left:22px;margin:8px 0}
li{margin:6px 0}
.lang{display:inline-flex;gap:6px;margin:16px 0 0;font-size:14px}
.lang a{padding:5px 12px;border-radius:14px;background:#1B1B2C;text-decoration:none}
section.page + section.page{margin-top:56px;padding-top:40px;border-top:1px solid #23233A}
footer{border-top:1px solid #23233A;padding:22px 0;color:#8A8AA6;font-size:13.5px}
`;

const fill = (text, v) => text.replace(/\{\{EMAIL\}\}/g, v.emailLink).replace(/\{\{OPERATOR\}\}/g, esc(v.operator)).replace(/\{\{SITE\}\}/g, esc(v.site));

const renderBlock = (s, v) => {
  const out = [`<h2>${esc(s.h)}</h2>`];
  const paras = (arr) => (arr || []).forEach((t) => out.push(`<p>${fill(t, v)}</p>`));
  paras(s.p);
  if (s.ul) out.push(`<ul>${s.ul.map((t) => `<li>${fill(t, v)}</li>`).join("")}</ul>`);
  if (s.ol) out.push(`<ol>${s.ol.map((t) => `<li>${fill(t, v)}</li>`).join("")}</ol>`);
  paras(s.p2);
  return out.join("\n");
};

const renderLang = (id, lang, doc, v) => {
  const label = lang === "ru" ? "Версия" : "Version";
  const other = lang === "ru" ? `<a href="#en">English</a>` : `<a href="#ru">Русский</a>`;
  return `<section class="page" id="${id}" lang="${lang}">
<h1>${esc(doc.title)}</h1>
<p class="meta">${label}: ${esc(versionLabel(v.version, lang))}</p>
<p class="lead">${esc(doc.lead)}</p>
<div class="lang">${other}</div>
${doc.sections.map((s) => renderBlock(s, v)).join("\n")}
</section>`;
};

const renderPage = (doc, v) => `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow">
<title>${esc(doc.ru.title)} — AVYRON</title>
<link rel="icon" href="/icon-192.png">
<style>${CSS}</style>
</head>
<body>
<header><div class="wrap"><img src="/icon-192.png" alt="AVYRON"><b>AVYRON</b>
<nav><a href="/privacy.html">Конфиденциальность</a><a href="/terms.html">Условия</a><a href="/delete-account.html">Удаление</a><a href="/">Открыть AVYRON</a></nav></div></header>
<main><div class="wrap">
${renderLang("ru", "ru", doc.ru, v)}
${renderLang("en", "en", doc.en, v)}
</div></main>
<footer><div class="wrap">© ${esc(v.operator)} · ${v.emailLink}</div></footer>
</body>
</html>
`;

/**
 * @param {{ operator: string, email: string, site: string, version: string }} v
 * @returns {Record<string, string>} имя файла → готовый HTML
 */
const renderLegalPages = (v) => {
  const vars = { ...v, emailLink: `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` };
  return {
    "privacy.html": renderPage(PRIVACY, vars),
    "terms.html": renderPage(TERMS, vars),
    "delete-account.html": renderPage(DELETE, vars),
  };
};

module.exports = { renderLegalPages };
