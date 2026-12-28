import type { Kind } from '../core/ids';
import type { TutorialState } from './tutorial';

export interface Telegram {
  id: number;
  kind: 'tutorial' | 'story' | 'market' | 'rival';
  title: string;
  text: string;
  /** Game tick it arrived. */
  tick: number;
  /** Money paid with it, shown with the coin (a charter bonus). */
  money?: number;
}

/** UI state stored next to the core's own bytes. */
export interface SaveMeta {
  tutorial: TutorialState;
  telegrams: Telegram[];
  slotMemory: Kind[];
  camera: { x: number; y: number; zoom: number } | null;
  /** Kinds unlocked but not yet chosen as a tool: their slot and variant carry a dot. */
  fresh?: Kind[];
}

export interface SaveRecord {
  bytes: Uint8Array;
  at: number;
  meta: SaveMeta;
}

const DB = 'pixembly';
const STORE = 'saves';
const LATEST = 'latest';
const PREVIOUS = 'previous';

let dbPromise: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser has no storage for saves'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Storage is blocked in this browser'));
  }).catch((e: unknown) => {
    dbPromise = undefined;
    throw e;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Saving failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving was cancelled; storage may be full'));
  });
}

function get(store: IDBObjectStore, key: string): Promise<SaveRecord | undefined> {
  return new Promise((resolve, reject) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as SaveRecord | undefined);
    req.onerror = () => reject(req.error ?? new Error('Could not read the save'));
  });
}

/** Writes `rec` as the newest save; the one it replaces becomes the fallback. */
export async function writeSave(rec: SaveRecord): Promise<void> {
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const old = store.get(LATEST);
  old.onsuccess = () => {
    if (old.result) store.put(old.result, PREVIOUS);
    store.put(rec, LATEST);
  };
  await done(tx);
}

/** Newest first. */
export async function readSaves(): Promise<SaveRecord[]> {
  const db = await open();
  const tx = db.transaction(STORE, 'readonly');
  const store = tx.objectStore(STORE);
  const [latest, previous] = await Promise.all([get(store, LATEST), get(store, PREVIOUS)]);
  return [latest, previous].filter((r): r is SaveRecord => r !== undefined);
}

/** True when at least one save (newest or fallback) exists. */
export async function hasSave(): Promise<boolean> {
  try {
    return (await readSaves()).length > 0;
  } catch {
    return false;
  }
}
