/**
 * What ExFin is running on, where that changes what it should do.
 * @module
 */

/** ExFin was opened from its icon on the Home screen of an Android phone. */
export const ANDROID_APP = /Android/.test(navigator.userAgent) && matchMedia('(display-mode: standalone)').matches;
