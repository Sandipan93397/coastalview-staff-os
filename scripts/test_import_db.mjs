import { db } from '../apps/api/src/db/client.js';
console.log('db imported:', Boolean(db));
if (db) {
  console.log('db.reset type:', typeof db.reset);
}
