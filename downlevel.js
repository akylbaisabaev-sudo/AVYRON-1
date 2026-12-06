/**
 * Делает собранный JS понятным старым браузерам и телефонам.
 *
 * Expo собирает сайт с «новым» синтаксисом (?. ?? поля классов…). Safari до 14–15,
 * старые Android WebView и Samsung Internet на нём падают с SyntaxError, и вместо
 * приложения человек видит вечную заставку. Здесь мы переписываем только синтаксис
 * (без полифилов) так, чтобы код запускался с iOS 12 / Chrome 66.
 *
 * Использование: node downlevel.js <файл.js>   (build-web.js вызывает это сам)
 */
const fs = require("fs");

const downlevel = (file) => {
  const babel = require("@babel/core");
  const src = fs.readFileSync(file, "utf8");
  const loose = { loose: true };
  const out = babel.transformSync(src, {
    babelrc: false,
    configFile: false,
    sourceType: "script",
    comments: false,
    compact: true,
    sourceMaps: false,
    plugins: [
      require.resolve("@babel/plugin-transform-optional-chaining"),
      require.resolve("@babel/plugin-transform-nullish-coalescing-operator"),
      require.resolve("@babel/plugin-transform-logical-assignment-operators"),
      require.resolve("@babel/plugin-transform-optional-catch-binding"),
      [require.resolve("@babel/plugin-transform-class-properties"), loose],
      [require.resolve("@babel/plugin-transform-private-methods"), loose],
      [require.resolve("@babel/plugin-transform-private-property-in-object"), loose],
      require.resolve("@babel/plugin-transform-class-static-block"),
    ],
  });
  if (!out || !out.code) throw new Error("Babel вернул пустой результат для " + file);
  return out.code;
};

module.exports = { downlevel };

if (require.main === module) {
  const file = process.argv[2];
  const dest = process.argv[3] || file;
  const t = Date.now();
  const code = downlevel(file);
  fs.writeFileSync(dest, code);
  console.log(`✓ ${file} → ${dest}: ${(code.length / 1024).toFixed(0)} КБ за ${((Date.now() - t) / 1000).toFixed(1)} с`);
}
