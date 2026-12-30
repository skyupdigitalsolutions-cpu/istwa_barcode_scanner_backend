import { DEFAULT_SETTINGS } from '#shared';
import { emptyAsNull } from '../utils/emptyAsNull.js';

export function settingsService({ settings, photos, logger }) {
  const get = async (session) => {
    const saved = await settings.get(session);
    return { ...DEFAULT_SETTINGS, ...saved, configured: Boolean(saved?.gstin) };
  };

  return {
    get,
    async save(input, user) {
      await settings.save(emptyAsNull(['phone', 'low_stock_limit'], input));
      logger.info({ event: 'settings_changed', user_id: String(user.id) }, 'Settings changed');
      return get();
    },
    async setLogo(buffer) {
      // The old logo file is kept because earlier invoices still show it.
      await settings.save({ logo_key: await photos.save(buffer) });
      return get();
    },
  };
}
