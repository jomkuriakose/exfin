/**
 * Ending ExFin's access at Google. Kept apart from drive.ts so that the sync code can use it too.
 * @module
 */

/**
 * Tells Google that a key is no longer to be trusted. Giving up the lasting key ends the hourly ones as well.
 * @param key the lasting or hourly key. Nothing happens without one.
 * @returns when Google has answered, or could not be reached. It never fails: there is nothing more to do here then.
 */
export async function revoke(key: string | null | undefined): Promise<void> {
  if (key)
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: key }),
    }).catch(() => {});
}
