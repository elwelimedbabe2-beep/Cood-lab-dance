// The song list. Songs come from two places:
//   1. files shipped with the site (assets/audio, named in tracks.json);
//   2. files the visitor adds from their own device, remembered in IndexedDB.
//      Those never leave the device.

import { SONG } from './config.js';

const DB = 'codelab', STORE = 'songs';

const request = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

let database;
function db() {
  database ||= new Promise((ok, fail) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onsuccess = () => ok(open.result);
    open.onerror = () => fail(open.error);
  });
  return database;
}
const store = async (mode) => (await db()).transaction(STORE, mode).objectStore(STORE);

export class SongLibrary {
  constructor() {
    this.defaultId = '';
    this.catalogue = [];
    this.saved = new Map();       // id -> { id, title, blob }
    this._ready = null;
  }

  load() {
    this._ready ||= this._load();
    return this._ready;
  }

  async _load() {
    try {
      const res = await fetch(SONG.manifest, { cache: 'no-store' });
      const json = await res.json();
      this.catalogue = json.tracks;
      this.defaultId = json.default;
    } catch (err) {
      console.warn('Song list could not be read:', err);
    }
    try {
      for (const item of await request((await store('readonly')).getAll())) this.saved.set(item.id, item);
    } catch (err) {
      console.warn('Saved songs are not available in this browser mode:', err);
    }
  }

  /** Catalogue first, then the visitor's own songs. */
  list() {
    const known = this.catalogue.map((t) => ({ ...t, isDefault: t.id === this.defaultId, own: false }));
    const extra = [...this.saved.values()]
      .filter((s) => !this.catalogue.some((t) => t.id === s.id))
      .map((s) => ({ id: s.id, title: s.title, artist: '', own: true }));
    return known.concat(extra);
  }

  find(id) { return this.list().find((s) => s.id === id); }

  /** Audio bytes of a song. */
  async data(id) {
    const track = this.catalogue.find((t) => t.id === id);
    if (!track) return this.saved.get(id).blob.arrayBuffer();
    const url = new URL(track.file, new URL(SONG.manifest, location.href));
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${track.file}`);
    return res.arrayBuffer();
  }

  /** Remember a file added by the visitor. */
  async save(file) {
    const key = `own:${file.name}`;
    const item = { id: key, title: file.name.replace(/\.[^.]+$/, ''), blob: file };
    this.saved.set(key, item);
    try { await request((await store('readwrite')).put(item)); }
    catch (err) { console.warn('Song kept for this visit only:', err); }
    return key;
  }

  async remove(id) {
    this.saved.delete(id);
    try { await request((await store('readwrite')).delete(id)); }
    catch (err) { console.warn('Could not remove the saved song:', err); }
  }
}
