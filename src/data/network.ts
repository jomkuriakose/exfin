/**
 * When this device may use the internet. A choice for one device, so it is not synced: a phone abroad can stay
 * offline while the computer at home goes on as before.
 * @module
 */
import { getData, local } from './store';

/**
 * auto: sync after every change. manual: sync only when asked. offline: exchange nothing with ExFin's server or
 * Google Drive until the person goes online again.
 */
export type Network = 'auto' | 'manual' | 'offline';
/** The choice on this device. */
export const network = (): Network => (getData().device.network as Network | undefined) ?? 'auto';
/** Saves the choice. */
export const setNetwork = (n: Network) => local.set('network', n);
/** Said wherever something needs the internet while it is turned off. */
export const CHOSE_OFFLINE = 'You chose to work offline. Go online on the Settings page first.';
