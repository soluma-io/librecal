import base from "./eslint.config.mjs";

const UI_ATTR = "/^(aria-label|placeholder|title|alt|label|description|hint|heading|emptyText)$/";

export const i18nRules = {
  "react/jsx-no-literals": [
    "error",
    {
      noStrings: false,
      ignoreProps: true,
      allowedStrings: ["·", "—", "–", "…", "(", ")", ":", "•", "×", "→", "←", "%", "+", "-", "|", "@", "⋮"],
    },
  ],
  "no-restricted-syntax": [
    "error",
    { selector: `JSXAttribute[name.name=${UI_ATTR}] > Literal`, message: "Translate this text with next-intl (docs/04-development/i18n.md)." },
    { selector: `JSXAttribute[name.name=${UI_ATTR}] > JSXExpressionContainer > Literal[value=/[A-Za-z]{2}/]`, message: "Translate this text with next-intl." },
    { selector: `JSXAttribute[name.name=${UI_ATTR}] > JSXExpressionContainer > TemplateLiteral`, message: "Translate this text with next-intl (ICU arguments, not template literals)." },
    { selector: "JSXElement > JSXExpressionContainer > Literal[value=/[A-Za-z]{2}/]", message: "Translate this text with next-intl." },
    { selector: "Property[key.name=/^(label|title|description|placeholder|emptyText|heading|text)$/] > Literal[value=/[A-Za-z]{2}/]", message: "Translate option and item labels with next-intl." },
    { selector: "CallExpression[callee.object.name='toast'] > Literal", message: "Translate toast text with next-intl." },
  ],
};

export const publicPageRules = {
  "no-restricted-imports": [
    "error",
    { paths: [{ name: "next-intl", importNames: ["useFormatter"], message: "Public pages format dates with Intl and the booker's zone (lib/format.ts)." }] },
  ],
};

const config = [
  ...base,
  { files: ["**/*.tsx"], ignores: ["**/*.test.tsx"], rules: i18nRules },
  { files: ["features/bookings/components/**/*.tsx", "app/(site)/**/*.tsx"], rules: publicPageRules },
];

export default config;
