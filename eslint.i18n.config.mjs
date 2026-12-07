import base, { i18nRules, publicPageRules } from "./eslint.config.mjs";

// The base config applies the rules under app/, components/ and features/; this one applies them to
// any .tsx file, for `eslint -c eslint.i18n.config.mjs <dir>` runs.
const config = [
  ...base,
  { files: ["**/*.tsx"], ignores: ["**/*.test.tsx"], rules: i18nRules },
  { files: ["features/bookings/components/**/*.tsx", "app/(site)/**/*.tsx"], rules: publicPageRules },
];

export default config;
