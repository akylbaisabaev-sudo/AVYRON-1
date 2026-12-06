/**
 * Дополняет app.json тем, что нельзя записать статично.
 *
 *  • Файл google-services.json (Firebase) нужен Android для push-уведомлений. Он появится, когда вы создадите проект
 *    Firebase и положите файл рядом с этим файлом. Пока его нет, приложение собирается без уведомлений
 *    на Android — сборка из-за этого не ломается.
 *  • Среда уведомлений Apple: для магазина «production», для тестовых сборок «development».
 */
const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const googleServices = path.join(__dirname, "google-services.json");
  const hasGoogleServices = fs.existsSync(googleServices);
  const production = process.env.EAS_BUILD_PROFILE === "production";

  return {
    ...config,
    android: {
      ...config.android,
      ...(hasGoogleServices ? { googleServicesFile: "./google-services.json" } : {}),
    },
    plugins: (config.plugins || []).map((plugin) => {
      const [name, options] = Array.isArray(plugin) ? plugin : [plugin, undefined];
      if (name !== "expo-notifications") return plugin;
      return [name, { ...(options || {}), mode: production ? "production" : "development" }];
    }),
  };
};
