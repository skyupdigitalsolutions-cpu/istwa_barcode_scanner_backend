import { ObjectId } from 'mongodb';

// One line in the recycle bin.
export const trashItem = (type, { name, detail = null, ...extra }, user) => ({ _id: new ObjectId(), type, name, detail, ...extra,
  deleted_by: user.id, deleted_by_name: user.name, deleted_at: new Date() });
