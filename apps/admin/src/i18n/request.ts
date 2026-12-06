import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, resolveLocale } from "./locale";
import { messagesFor } from "./messages";

/**
 * next-intl request config (no i18n routing): the active locale comes from the
 * `comdigit-locale` cookie, defaulting to `en`. Messages are the nested
 * `@comdigit/i18n` catalogue for that locale, so no admin string is hard-coded.
 */
export default getRequestConfig(async () => {
  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  return { locale, messages: messagesFor(locale) };
});
