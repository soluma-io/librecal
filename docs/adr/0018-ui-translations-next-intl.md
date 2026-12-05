# ADR-0018: UI translations with next-intl, without URL prefixes

The dashboard, public booking pages, sign-in pages and emails can be shown in German. We use `next-intl` 4 without i18n routing, per-area ICU message files, and a client-side lookup for server text.

Last updated: 2026-12-05

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** [i18n guide](../04-development/i18n.md), [German glossary](../04-development/translations/de.md), [ADR-0007](./0007-instance-settings-in-db.md), [tech stack](../03-architecture/tech-stack.md), requirements I18N-001 to I18N-004 and NTF-008, upstream issue #35

## Context

The requirements name next-intl and ICU MessageFormat (I18N-002), and planned English and Turkish. The UI picker offered `{ en, tr }`, but no Turkish message existed. German-speaking users asked for a German UI (upstream issue #35).

Facts that shape the choice:

- Public links (`/{username}/{slug}`, `/team/...`, `/booking/{uid}`, `/forms/{id}`), embed snippets, email manage links and the reserved usernames all assume unprefixed paths. The pages have no SEO content that a language prefix would help.
- Every page is already dynamic (the root layout awaits `headers()`; no `cacheComponents`, `"use cache"` or ISR), so no cache can serve one visitor's language to another.
- The user setting already exists (`user.locale`, Settings, Language). Existing accounts store `en`.
- Emails are rendered by the pg-boss worker, outside Next.
- Server actions and Zod schemas that produce error text also back the REST API, whose answers must stay English.

## Decision

We use `next-intl` 4 in its mode without i18n routing, `en` and `de` at launch, English as default and fallback.

1. **Library.** `next-intl` covers Server Components, Server Actions and route handlers (`getTranslations`) and client components (`NextIntlClientProvider`). Its routing-free request config may read `headers()`, and `use-intl/core`'s `createTranslator` works without a framework, which the worker needs. It declares peer `next ^16`. Next's built-in approach is prefix routing plus hand-made dictionaries; it has no client translation, no ICU plurals and nothing for the worker.
2. **No locale prefix in URLs.** A language is forced with `?lang=de` (I18N-003). `proxy.ts` deletes any client-sent copy of the language header, then sets it from a supported `?lang`. In-site links a booker follows carry the parameter (`withLangParam`). `lang` is reserved and cannot be a routing-form field key.
3. **One rule for the locale.** `?lang`, then the signed-in user's saved language, then `Accept-Language`, then the instance default (the database setting wins, as in ADR-0007; then `DEFAULT_LOCALE`), then `en`. The function is pure and unit-tested. A booker has no session, so public pages follow `Accept-Language`.
4. **Emails use the recipient's stored locale, resolved in the worker.** Booking templates already carry a locale per recipient. Auth and team templates carry none: the handler looks the user up by address and falls back to the instance default, so their senders do not change. A booker without an account has a locale tag stored on the attendee row, from the page language and the browser tag.
5. **Server text stays English on the wire and is translated on the client.** The English text is the key. Each area has a `server` subtree of message values (today's exact strings, with `{name}` placeholders for interpolated text and for Zod's built-in defaults). `useServerText()` maps text before display, and unknown text passes through. A collector finds every sentence-like literal in the server files, and a test fails on any that is neither cataloged nor on an ignore list.
6. **Message layout.** `messages/<locale>/<area>.json`, 17 namespaces, one file pair per feature area, so two tasks never edit the same file. English is the type source. German is merged over English at load (runtime fallback). A parity test makes a gap, an ICU mismatch or an untranslated value a CI failure; `identical-ok.json` lists names that may equal English.
7. **Client bundles carry only their surface's namespaces:** sign-in pages `common, ui, auth`; public pages `common, ui, booking, manage, decision`; the dashboard everything except `auth` and `email`. Public pages do not ship dashboard strings (NFR-003).
8. **Turkish leaves the language list.** `SUPPORTED_LOCALES` is `en, de`. A stored `tr` resolves like any unsupported value. Turkish was planned but has no translation yet.
9. **Instance default.** One new nullable column, `instance_settings.default_locale`, set in Administration, Platform. New accounts start with the language of their signup request's `Accept-Language`, else the instance default.

The German register is "Sie" everywhere, with generic masculine and Intl-only dates; see the glossary.

## Consequences

### Positive

- No URL changes: existing links, embeds and email manage links keep working.
- English output is unchanged, so existing e2e specs keep passing.
- One resolution rule serves pages, actions and the worker.
- Adding a language is a code line, a copy of `messages/en`, a translation and the checks ([i18n guide](../04-development/i18n.md)).
- Gaps fail CI instead of shipping as English words in a German page.

### Negative

- New dependencies: `next-intl` and `use-intl` (its install includes `@swc/core` and `@parcel/watcher` for the extractor; the build check ensures neither reaches `.next/standalone`).
- Every UI string moves out of components, and every new string needs two files.
- Server text is matched on the exact English sentence: changing a server message's wording without its catalog entry shows English until the entry follows. The coverage test catches this.
- Booking titles, the REST API, webhook payloads and logs stay English on purpose. The default booking title is data fixed at creation; translating it would give mixed-language subjects.
- Existing hosts stay English until they pick Deutsch, since their stored language is `en`.

### Follow-ups

- Migration for `instance_settings.default_locale`, after the API lane's migrations.
- Optional: translate the default booking title if a per-host setting for it is wanted.
- Revisit `cacheComponents` for public booking pages ([README](./README.md), candidate ADRs): a cache key would have to include the locale.

## Alternatives considered

| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Next's built-in prefix routing (`app/[lang]/...`) with hand-made dictionaries | No dependency | Changes every public URL and embed; no client translation, no ICU plurals, nothing for the worker | Breaks existing links; more code to own |
| `next-intl` with locale-prefixed routing | Standard setup, SEO-friendly | Same URL changes; `RESERVED_USERNAMES` and embeds assume unprefixed paths | The pages have no SEO content to gain |
| Per-instance language only (no per-user or per-request choice) | Simplest | A German booker on an English instance stays English; hosts cannot differ | I18N-003 asks for `?lang` and a user setting |
| Translating server errors on the server | No client lookup | REST API shares the schemas and must stay English | Would fork the schemas or change API output |
| `next-i18next` | Familiar | Pages-router era | Listed as rejected in the tech stack |

## References

- `node_modules/next/dist/docs/01-app/02-guides/internationalization.md`
- [next-intl: without i18n routing](https://next-intl.dev/docs/getting-started/app-router/without-i18n-routing)
- [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/)
