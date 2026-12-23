/**
 * The signed-in user's one row in the `vaults` table (see supabase/migrations/001_vaults.sql).
 * Row-level security is what protects it; the user_id filters here only say which row is meant.
 */
import { RECORD_FIELDS } from './vault.js';

export class StoreError extends Error {}

function fail(error) {
  // 42P01: Postgres "no such table". PGRST205: the same, from the API's schema cache.
  if (['42P01', 'PGRST205'].includes(error.code))
    throw new StoreError('Saving is not set up on this server yet: the database table is missing. Nothing was saved.');
  // PGRST301 to 303: the API refused the sign-in itself.
  if (/^PGRST30[1-3]$/.test(error.code)) throw new StoreError('Your sign-in has expired. Sign out, sign in again, then open Saved year.');
  throw new StoreError('Could not reach your saved year. Check your connection and try again.');
}

export function vaultStore(client, userId) {
  const table = () => client.from('vaults');
  const only = (record) => Object.fromEntries(RECORD_FIELDS.map((f) => [f, record[f]]));
  return {
    /** @param {string} [columns] @returns {Promise<Object|null>} */
    async load(columns = '*') {
      const { data, error } = await table().select(columns).eq('user_id', userId).maybeSingle();
      if (error) fail(error);
      return data;
    },

    /**
     * Write the record, unless the stored copy is not the one it was based on.
     * @param {Object} record
     * @param {string|null|undefined} basedOn `updated_at` of the copy being replaced; null when there should be
     *   none; undefined to replace whatever is there (only after the user confirmed)
     * @returns {Promise<Object|null>} the stored row, or null when another tab or device got there first
     */
    async write(record, basedOn) {
      const row = only(record);
      let query;
      if (basedOn === null) query = table().insert({ user_id: userId, ...row });
      else if (basedOn === undefined) query = table().upsert({ user_id: userId, ...row });
      else query = table().update(row).eq('user_id', userId).eq('updated_at', basedOn);
      const { data, error } = await query.select('*').maybeSingle();
      if (data) return data;
      // The write may have worked although its answer was lost (a browser can also resend it by itself).
      // Every encryption has a new IV, so a stored row equal to ours is ours.
      const stored = await this.load();
      if (stored && RECORD_FIELDS.every((f) => stored[f] === row[f])) return stored;
      if (error && error.code !== '23505') fail(error); // 23505, insert: a row appeared in the meantime
      return null;
    },

    async remove() {
      const { error } = await table().delete().eq('user_id', userId);
      if (error) fail(error);
    },
  };
}
