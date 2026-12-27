/**
 * the DOMPurify config every {@html} sink of note-derived html shares. DOMPurify's default
 * url allowlist plus `asset:`, the scheme Tauri serves vault media on (macOS and linux;
 * windows uses http://asset.localhost, which the default already keeps)
 */
import type { Config } from 'dompurify';

/** DOMPurify's IS_ALLOWED_URI with `asset` added to the scheme list */
// eslint-disable-next-line no-useless-escape
const ALLOWED_URI: RegExp = /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|asset):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

export const PURIFY_CONFIG: Config = { ALLOWED_URI_REGEXP: ALLOWED_URI };
