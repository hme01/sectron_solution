import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: ["node_modules/**", ".next/**", "src/generated/**", "src/lib/payroll/pap/generated/**", "backups/**", "artifact/dist/**", "next-env.d.ts"],
  },
];

export default config;
