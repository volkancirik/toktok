// Read-only access to the SQLite files that some agents keep.
const warn = process.emitWarning;
process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : warn.call(process, w, ...a));
const { DatabaseSync } = await import('node:sqlite');

const open = new Map();
export function query(file, sql, ...args) {
  let db = open.get(file);
  if (!db) { db = new DatabaseSync(file, { readOnly: true }); open.set(file, db); }
  try { return db.prepare(sql).all(...args); } catch (e) { open.delete(file); try { db.close(); } catch { /* closed */ } throw e; }
}
export function release(file) { try { open.get(file)?.close(); } catch { /* closed */ } open.delete(file); }
