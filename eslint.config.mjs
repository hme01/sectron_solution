import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    // Oberfläche der Desktop-App: klassische Skripte mit gemeinsamem Namensraum (Reihenfolge siehe artifact/app.html)
    files: ["artifact/js/**/*.js"],
    languageOptions: { sourceType: "script" },
    rules: { "@typescript-eslint/no-unused-vars": "off" },
  },
  {
    // Testskripte laufen direkt mit Node (CommonJS)
    files: ["artifact/test/**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    ignores: ["node_modules/**", ".next/**", "src/generated/**", "src/lib/payroll/pap/generated/**", "backups/**", "artifact/dist/**", "artifact/node_modules/**", "next-env.d.ts"],
  },
];

export default config;
