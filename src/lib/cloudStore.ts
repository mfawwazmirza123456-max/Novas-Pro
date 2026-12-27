import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';

export type EngineMode = 'gemini' | 'web';
export type SavedSearchMode = 'gemini' | 'web' | 'images' | 'news' | 'places';

export interface CloudUserProfile {
  ownerId: string;
  displayName: string;
  email: string;
  photoURL?: string;
  defaultEngine: EngineMode;
  defaultRegion: string;
  safeSearch: boolean;
  theme: 'light' | 'dark';
}

export interface CloudBookmark {
  id: string;
  ownerId: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  createdAtMs: number;
}

export interface CloudSavedSearch {
  id: string;
  ownerId: string;
  query: string;
  mode: SavedSearchMode;
  summary: string;
  createdAtMs: number;
}

function clamp(str: string, max: number): string {
  return str.trim().slice(0, max);
}

function validHttpUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return url.slice(0, 1000);
    }
  } catch {
    // ignore
  }
  return 'https://example.org';
}

function safeDocId(seed: string): string {
  const cleaned = seed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return cleaned || `id_${Date.now()}`;
}

export async function ensureUserProfile(
  user: User,
  defaults: { defaultEngine: EngineMode; defaultRegion: string; safeSearch: boolean; theme: 'light' | 'dark' }
): Promise<CloudUserProfile> {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<CloudUserProfile>;
      return {
        ownerId: user.uid,
        displayName: String(data.displayName || user.displayName || 'User'),
        email: String(data.email || user.email || ''),
        photoURL: data.photoURL || user.photoURL || undefined,
        defaultEngine: data.defaultEngine === 'web' ? 'web' : 'gemini',
        defaultRegion: String(data.defaultRegion || defaults.defaultRegion),
        safeSearch: typeof data.safeSearch === 'boolean' ? data.safeSearch : true,
        theme: data.theme === 'dark' ? 'dark' : 'light',
      };
    }

    const payload = {
      ownerId: user.uid,
      displayName: clamp(user.displayName || user.email?.split('@')[0] || 'User', 120),
      email: clamp(user.email || '', 200),
      ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
      defaultEngine: defaults.defaultEngine,
      defaultRegion: clamp(defaults.defaultRegion || 'Global', 64),
      safeSearch: Boolean(defaults.safeSearch),
      theme: defaults.theme,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      ownerId: user.uid,
      displayName: payload.displayName,
      email: payload.email,
      photoURL: user.photoURL || undefined,
      defaultEngine: payload.defaultEngine,
      defaultRegion: payload.defaultRegion,
      safeSearch: payload.safeSearch,
      theme: payload.theme,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<Pick<CloudUserProfile, 'defaultEngine' | 'defaultRegion' | 'safeSearch' | 'theme'>>
): Promise<void> {
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const safeUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.defaultEngine === 'gemini' || updates.defaultEngine === 'web') {
    safeUpdates.defaultEngine = updates.defaultEngine;
  }
  if (typeof updates.defaultRegion === 'string' && updates.defaultRegion.trim()) {
    safeUpdates.defaultRegion = clamp(updates.defaultRegion, 64);
  }
  if (typeof updates.safeSearch === 'boolean') {
    safeUpdates.safeSearch = updates.safeSearch;
  }
  if (updates.theme === 'light' || updates.theme === 'dark') {
    safeUpdates.theme = updates.theme;
  }
  try {
    await updateDoc(ref, safeUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function fetchUserBookmarks(uid: string): Promise<CloudBookmark[]> {
  const path = `users/${uid}/bookmarks`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() ?? Date.now();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          title: String(data.title || ''),
          url: String(data.url || ''),
          domain: String(data.domain || ''),
          snippet: String(data.snippet || ''),
          createdAtMs: ts,
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addCloudBookmark(
  uid: string,
  item: { title: string; url: string; domain: string; snippet: string }
): Promise<CloudBookmark> {
  const id = safeDocId(`bm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `users/${uid}/bookmarks/${id}`;
  const clean = {
    ownerId: uid,
    title: clamp(item.title || 'Saved link', 300),
    url: validHttpUrl(item.url),
    domain: clamp(item.domain || 'web', 200),
    snippet: clamp(item.snippet || '', 600),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'bookmarks', id), clean);
    return {
      id,
      ownerId: uid,
      title: clean.title,
      url: clean.url,
      domain: clean.domain,
      snippet: clean.snippet,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeCloudBookmark(uid: string, bookmarkId: string): Promise<void> {
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchSavedSearches(uid: string): Promise<CloudSavedSearch[]> {
  const path = `users/${uid}/searches`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          query: String(data.query || ''),
          mode: (['gemini', 'web', 'images', 'news', 'places'].includes(data.mode)
            ? data.mode
            : 'gemini') as SavedSearchMode,
          summary: String(data.summary || ''),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudSearch(
  uid: string,
  item: { query: string; mode: SavedSearchMode; summary: string }
): Promise<CloudSavedSearch> {
  const id = safeDocId(`sr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `users/${uid}/searches/${id}`;
  const clean = {
    ownerId: uid,
    query: clamp(item.query, 300),
    mode: item.mode,
    summary: clamp(item.summary || '', 1500),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'searches', id), clean);
    return {
      id,
      ownerId: uid,
      query: clean.query,
      mode: clean.mode,
      summary: clean.summary,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSearch(uid: string, searchId: string): Promise<void> {
  const path = `users/${uid}/searches/${searchId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'searches', searchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
