/** The cookie that keeps a preview space for the visit. Not hidden from scripts: the browser side sends it too. */
export const PREVIEW_COOKIE = 'garage_preview';

/** A preview space name, the way the registry writes it (pr-123, or a lower-case slug). Anything else is nothing. */
const SPACE = /^(pr-[0-9]{1,6}|(?!pr-|off$)[a-z][a-z0-9-]{1,29}[a-z0-9])$/;
export const previewFrom = (value: string | null | undefined): string | undefined => (value && SPACE.test(value) ? value : undefined);
