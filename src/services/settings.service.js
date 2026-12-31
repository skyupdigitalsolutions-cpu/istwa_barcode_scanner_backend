import { DEFAULT_SETTINGS, gstRateFor } from '#shared';
import { emptyAsNull } from '../utils/emptyAsNull.js';

export function settingsService({ settings, photos, whatsapp, logger }) {
  const get = async (session) => {
    const saved = await settings.get(session);
    const all = { ...DEFAULT_SETTINGS, ...saved };
    // The footer of the invoice always shows the website and email, so empty ones get the usual values.
    for (const key of ['website', 'email']) all[key] ||= DEFAULT_SETTINGS[key];
    return { ...all, default_gst_bp: gstRateFor({}, all), configured: Boolean(saved?.gstin), whatsapp_ready: whatsapp.isReady };
  };

  return {
    get,
    async save(input, user) {
      await settings.save(emptyAsNull(['phone', 'website', 'email', 'low_stock_limit'], input));
      logger.info({ event: 'settings_changed', user_id: String(user.id) }, 'Settings changed');
      return get();
    },
    // Kept like the logo: earlier invoices still show the signature they were made with.
    async setSignature(buffer, user) {
      await settings.save({ signature_key: await photos.saveSignature(buffer) });
      logger.info({ event: 'signature_changed', user_id: String(user.id) }, 'Signature changed');
      return get();
    },
    async setLogo(buffer) {
      // The old logo file is kept because earlier invoices still show it.
      await settings.save({ logo_key: await photos.saveLogo(buffer) });
      return get();
    },
    async removeLogo() {
      await settings.save({ logo_key: null });
      return get();
    },
    async removeSignature(user) {
      await settings.save({ signature_key: null });
      logger.info({ event: 'signature_removed', user_id: String(user.id) }, 'Signature removed');
      return get();
    },
    async keepPictures() {
      const saved = await settings.get();
      await photos.copyToDatabase(saved?.logo_key);
      await photos.copyToDatabase(saved?.signature_key);
    },
  };
}
