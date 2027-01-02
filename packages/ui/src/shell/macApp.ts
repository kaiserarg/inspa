/** The desktop app on a Mac, the one place with a menu bar to answer (apps/desktop, mac_menu.rs). */
export const isMacApp = (desktop: boolean): boolean => desktop && typeof navigator !== "undefined" && /^Mac/.test(navigator.platform);
