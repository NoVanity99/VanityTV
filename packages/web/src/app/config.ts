/**
 * VanityTV is built for one server. Set VITE_SERVER_URL in .env.local to
 * point a development build somewhere else.
 */
export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL || 'http://vanitytv.asuscomm.com:8443';

/** Where packaged apps look for newer versions (GitHub releases). */
export const UPDATE_REPOSITORY = 'NoVanity99/VanityTV';
