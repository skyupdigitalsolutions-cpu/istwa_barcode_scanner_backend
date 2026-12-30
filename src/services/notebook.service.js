import { ObjectId } from 'mongodb';
import { OWNER } from '#shared';
import { AppError } from '../utils/AppError.js';
import { keyFromCode, lock, newKey, newSalt, unlock } from '../utils/lockBox.js';

const MAX_NOTES = 5000;
const show = ({ _id, name, created_by_name: by, created_at: at }) => ({ _id, name, created_by_name: by, created_at: at });
const notFound = () => new AppError(404, 'NOT_FOUND', 'This notebook was not found. Refresh the page.');

// Notes are stored encrypted. Their key is itself locked with the security code, which is never saved.
// Without the code nobody can read them, not even with the database.
export function notebookService({ notebooks, logger }) {
  async function openKey(id, code) {
    const notebook = await notebooks.findById(id);
    if (!notebook) throw notFound();
    const key = unlock(notebook.locked_key, await keyFromCode(code, notebook.salt.buffer), String(notebook._id));
    if (!key) {
      const message = 'This security code is wrong';
      throw new AppError(422, 'WRONG_CODE', message, [{ field: 'code', message }]);
    }
    return { notebook, key };
  }

  const placeOf = (id, entryId) => `${id}/${entryId}`;
  const lockNote = (id, entryId, { date, text }, key) => lock(JSON.stringify({ date, text }), key, placeOf(id, entryId));

  return {
    list: async () => (await notebooks.list()).map(show),

    async create({ name, code }, user) {
      const _id = new ObjectId();
      const salt = newSalt();
      const notebook = { _id, name, salt, locked_key: lock(newKey(), await keyFromCode(code, salt), String(_id)),
        created_by: user.id, created_by_name: user.name, created_at: new Date() };
      await notebooks.insert(notebook);
      return show(notebook);
    },

    async open(id, code) {
      const { notebook, key } = await openKey(id, code);
      const notes = (await notebooks.entries(id)).map((entry) => {
        const content = unlock(entry.locked, key, placeOf(id, entry._id));
        return content && { _id: entry._id, ...JSON.parse(content) };
      }).filter(Boolean);
      notes.sort((a, b) => b.date.localeCompare(a.date) || String(b._id).localeCompare(String(a._id)));
      return { ...show(notebook), notes };
    },

    async addNote(id, { code, ...note }) {
      const { key } = await openKey(id, code);
      if (await notebooks.countEntries(id) >= MAX_NOTES) throw new AppError(409, 'NOTEBOOK_FULL', 'This notebook is full. Please create a new one.');
      const _id = new ObjectId();
      await notebooks.insertEntry({ _id, notebook_id: new ObjectId(id), locked: lockNote(id, _id, note, key) });
      return { _id, ...note };
    },

    async changeNote(id, entryId, { code, ...note }) {
      const { key } = await openKey(id, code);
      if (!await notebooks.updateEntry(id, entryId, lockNote(id, entryId, note, key))) throw new AppError(404, 'NOT_FOUND', 'This note was not found.');
      return { _id: entryId, ...note };
    },

    async removeNote(id, entryId, code) {
      await openKey(id, code);
      await notebooks.removeEntry(id, entryId);
    },

    // With the code, or by the owner when the code is forgotten. The owner cannot read it either way.
    async remove(id, code, user) {
      if (code !== undefined || user.role !== OWNER) await openKey(id, code ?? '');
      await notebooks.remove(id);
      logger.info({ event: 'notebook_deleted', notebook_id: id, user_id: String(user.id) }, 'Notebook deleted');
    },
  };
}
