import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  MapPin,
  Mic,
  MicOff,
  Moon,
  Newspaper,
  Search,
  Send,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AuthButton } from './components/AuthButton';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { SafeMarkdown } from './components/SafeMarkdown';
import {
  addCloudBookmark,
  deleteCloudSearch,
  ensureUserProfile,
  fetchSavedSearches,
  fetchUserBookmarks,
  removeCloudBookmark,
  saveCloudSearch,
  updateUserPreferences,
} from './lib/cloudStore';
import type {
  CloudBookmark,
  CloudSavedSearch,
  CloudUserProfile,
  EngineMode,
  SavedSearchMode,
} from './lib/cloudStore';
import { auth, signInWithGoogleChooser, signOutAccount, testConnection } from './lib/firebase';
import { safeHref } from './utils/instantTools';

type AppView = 'home' | 'results' | 'saved';
type Vertical = 'all' | 'images' | 'news' | 'places';
type SavedTab = 'bookmarks' | 'searches';

interface SearchLink {
  id: string;
  title: string;
  url: string;
  domain: string;
  siteName: string;
  snippet: string;
  date?: string;
}

interface ImageItem {
  id: string;
  title: string;
  url: string;
  thumbnailUrl?: string;
  creator: string;
  domain: string;
  dimensions: string;
}

interface PlaceItem {
  id: string;
  name: string;
  url: string;
  category: string;
  address: string;
  hours?: string;
  coords: string;
}

interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  summary: string;
}

interface KnowledgePanel {
  title: string;
  subtitle: string;
  description: string;
  officialUrl?: string;
  facts: Array<{ label: string; value: string }>;
}

interface SearchResponse {
  query: string;
  vertical: Vertical;
  engine: EngineMode;
  elapsedMs: number;
  aiAnswer: string;
  aiUsed: boolean;
  webResults: SearchLink[];
  images: ImageItem[];
  news: NewsItem[];
  places: PlaceItem[];
  knowledgePanel: KnowledgePanel | null;
  related: string[];
}

interface FollowUpMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: Array<{ title: string; url: string; domain: string }>;
}

const STORAGE_KEYS = {
  theme: 'nova_theme',
  engine: 'nova_engine',
  bookmarks: 'nova_local_bookmarks',
  searches: 'nova_local_searches',
};

const STARTER_QUERIES = [
  'How do solid-state batteries work?',
  'Recent breakthroughs in nuclear fusion',
  'Coffee shops in Tokyo',
  'Explain WebAssembly in plain English',
];

const VERTICAL_TABS: Array<{ id: Vertical; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'all', label: 'All', icon: Search },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'places', label: 'Places', icon: MapPin },
];

const SITE_COLORS = [
  'bg-blue-600',
  'bg-indigo-600',
  'bg-sky-600',
  'bg-emerald-600',
  'bg-slate-700',
  'bg-violet-600',
];

function colorForDomain(domain: string): string {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  return SITE_COLORS[hash % SITE_COLORS.length];
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatModeLabel(mode: SavedSearchMode): string {
  switch (mode) {
    case 'gemini':
      return 'Gemini AI';
    case 'web':
      return 'Live Web';
    case 'images':
      return 'Images';
    case 'news':
      return 'News';
    case 'places':
      return 'Places';
  }
}

function NovaLogo({ size = 28 }: { size?: number }) {
  const gradId = React.useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="55%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#${gradId})`} />
      <circle cx="28" cy="28" r="13" stroke="white" strokeWidth="5.5" />
      <path d="M38 38L49 49" stroke="white" strokeWidth="5.5" strokeLinecap="round" />
      <path
        d="M28 21L29.7 26.3L35 28L29.7 29.7L28 35L26.3 29.7L21 28L26.3 26.3L28 21Z"
        fill="#BAE6FD"
      />
    </svg>
  );
}

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (query: string) => void;
  suggestions: string[];
  onClearSuggestions: () => void;
  placeholder?: string;
  compact?: boolean;
  autoFocus?: boolean;
}

function SearchInput({
  value,
  onChange,
  onSubmit,
  suggestions,
  onClearSuggestions,
  placeholder = 'Ask Gemini or search the live web...',
  compact = false,
  autoFocus = false,
}: SearchInputProps) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [listening, setListening] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const supportsVoice =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  useEffect(() => {
    setActiveIndex(-1);
  }, [suggestions]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechCtor = (
      window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => {
            lang: string;
            interimResults: boolean;
            maxAlternatives: number;
            onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
          };
        }
      ).webkitSpeechRecognition;
    if (!SpeechCtor) return;

    const rec = new SpeechCtor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        onChange(transcript);
        onSubmit(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const showDropdown = focused && suggestions.length > 0;

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const chosen = activeIndex >= 0 ? suggestions[activeIndex] : value;
          if (chosen.trim()) {
            setFocused(false);
            onClearSuggestions();
            onSubmit(chosen.trim());
          }
        }}
        className={`flex items-center gap-2 bg-white dark:bg-[#141923] search-shadow transition-shadow ${
          compact ? 'h-10 rounded-xl px-3' : 'h-14 rounded-2xl px-4 sm:px-5'
        }`}
      >
        <Search className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} text-slate-400 shrink-0`} />
        <input
          type="text"
          value={value}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (!showDropdown) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % suggestions.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
            } else if (e.key === 'Escape') {
              setFocused(false);
            }
          }}
          placeholder={placeholder}
          aria-label="Search query"
          className={`flex-1 min-w-0 bg-transparent outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 ${
            compact ? 'text-sm' : 'text-base'
          }`}
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              onClearSuggestions();
            }}
            aria-label="Clear search"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {supportsVoice && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice search' : 'Start voice search'}
            className={`p-1.5 rounded-lg transition-colors ${
              listening
                ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/60'
                : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        )}
        <button
          type="submit"
          aria-label="Search"
          className={`inline-flex items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors shrink-0 ${
            compact ? 'h-7 px-3 text-xs' : 'h-9 px-4 text-sm'
          }`}
        >
          Search
        </button>
      </form>

      {showDropdown && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 mt-2 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-slate-700/80 shadow-xl py-1.5 z-40 overflow-hidden"
        >
          {suggestions.map((item, idx) => (
            <li key={item}>
              <button
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(item);
                  setFocused(false);
                  onClearSuggestions();
                  onSubmit(item);
                }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                  idx === activeIndex
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{item}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ImageTile({ image, onOpen }: { image: ImageItem; onOpen: (item: ImageItem) => void }) {
  const [failed, setFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onOpen(image)}
      className="group text-left rounded-2xl overflow-hidden bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 transition-all"
    >
      <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-slate-900 overflow-hidden relative">
        {image.thumbnailUrl && !failed ? (
          <img
            src={image.thumbnailUrl}
            alt={image.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-blue-600/15 to-sky-500/20 text-blue-700 dark:text-sky-300">
            <ImageIcon className="w-8 h-8 opacity-70" />
          </div>
        )}
      </div>
      <div className="p-3 space-y-0.5">
        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
          {image.title}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
          {image.creator} · {image.domain}
        </div>
      </div>
    </button>
  );
}

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [savedTab, setSavedTab] = useState<SavedTab>('bookmarks');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [engine, setEngine] = useState<EngineMode>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.engine) === 'web' ? 'web' : 'gemini';
    } catch {
      return 'gemini';
    }
  });

  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CloudUserProfile | null>(null);

  const [bookmarks, setBookmarks] = useState<CloudBookmark[]>(() =>
    readLocalJson<CloudBookmark[]>(STORAGE_KEYS.bookmarks, [])
  );
  const [savedSearches, setSavedSearches] = useState<CloudSavedSearch[]>(() =>
    readLocalJson<CloudSavedSearch[]>(STORAGE_KEYS.searches, [])
  );

  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [vertical, setVertical] = useState<Vertical>('all');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [result, setResult] = useState<SearchResponse | null>(null);

  const [followUps, setFollowUps] = useState<FollowUpMessage[]>([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [followUpLoading, setFollowUpLoading] = useState(false);

  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ImageItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [aiStreaming, setAiStreaming] = useState(false);

  const searchCacheRef = useRef<Map<string, SearchResponse>>(new Map());
  const suggestCacheRef = useRef<Map<string, string[]>>(new Map());
  const searchAbortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  // Apply dark mode class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist local engine preference when signed out
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.engine, engine);
    } catch {
      // ignore
    }
  }, [engine]);

  // Check server Gemini API status & Firestore connectivity once
  useEffect(() => {
    void testConnection();
    fetch('/api/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { geminiConfigured?: boolean } | null) => {
        if (data && typeof data.geminiConfigured === 'boolean') {
          setGeminiConfigured(data.geminiConfigured);
        }
      })
      .catch(() => {
        // leave false gracefully
      });
  }, []);

  // Auth listener — loads cloud profile, bookmarks, and saved searches on sign-in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setBookmarks(readLocalJson<CloudBookmark[]>(STORAGE_KEYS.bookmarks, []));
        setSavedSearches(readLocalJson<CloudSavedSearch[]>(STORAGE_KEYS.searches, []));
        return;
      }

      try {
        const userProfile = await ensureUserProfile(nextUser, {
          defaultEngine: engine,
          defaultRegion: 'Global',
          safeSearch: true,
          theme,
        });
        setProfile(userProfile);
        setEngine(userProfile.defaultEngine);
        setTheme(userProfile.theme);

        const [cloudBms, cloudSrs] = await Promise.all([
          fetchUserBookmarks(nextUser.uid),
          fetchSavedSearches(nextUser.uid),
        ]);
        setBookmarks(cloudBms);
        setSavedSearches(cloudSrs);
      } catch {
        showToast('Signed in, but could not load synced library right now.');
      }
    });
    return () => unsubscribe();
    // Intentionally subscribe once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fast cached live autocomplete
  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed.length < 2 || trimmed === activeQuery) {
      setSuggestions([]);
      return;
    }
    const cacheKey = trimmed.toLowerCase();
    const cached = suggestCacheRef.current.get(cacheKey);
    if (cached) {
      setSuggestions(cached);
      return;
    }
    const timer = window.setTimeout(() => {
      fetch('/api/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: trimmed }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { suggestions?: string[] } | null) => {
          if (Array.isArray(data?.suggestions)) {
            suggestCacheRef.current.set(cacheKey, data.suggestions);
            setSuggestions(data.suggestions);
          }
        })
        .catch(() => {
          // ignore autocomplete failure
        });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [queryInput, activeQuery]);

  // Stop speech synthesis on unmount or new search
  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  useEffect(() => stopSpeech, [stopSpeech]);

  const streamGeminiAnswer = useCallback(
    async (query: string, sources: SearchLink[], cacheKey: string) => {
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;
      setAiStreaming(true);

      let accumulated = '';
      try {
        const res = await fetch('/api/ai-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query,
            sources: sources.slice(0, 4).map((s) => ({
              title: s.title,
              domain: s.domain,
              snippet: s.snippet,
            })),
          }),
        });
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              const event = JSON.parse(raw) as { type?: string; text?: string };
              if (event.type === 'delta' && event.text) {
                accumulated += event.text;
                const snapshot = accumulated;
                setResult((prev) => {
                  if (!prev || prev.query.toLowerCase() !== query.toLowerCase() || prev.vertical !== 'all') {
                    return prev;
                  }
                  const updated = { ...prev, aiAnswer: snapshot, aiUsed: true };
                  searchCacheRef.current.set(cacheKey, updated);
                  return updated;
                });
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          // keep instant web summary silently on timeout/error
        }
      } finally {
        if (aiAbortRef.current === controller) {
          setAiStreaming(false);
        }
      }
    },
    []
  );

  const runSearch = useCallback(
    async (rawQuery: string, targetVertical: Vertical = 'all', targetEngine: EngineMode = engine) => {
      const clean = rawQuery.trim();
      if (!clean) return;
      stopSpeech();
      searchAbortRef.current?.abort();
      aiAbortRef.current?.abort();
      setAiStreaming(false);
      setQueryInput(clean);
      setActiveQuery(clean);
      setVertical(targetVertical);
      setView('results');
      setSuggestions([]);
      setSearchError('');
      setFollowUps([]);
      setFollowUpInput('');

      const cacheKey = `${targetVertical}:${targetEngine}:${clean.toLowerCase()}`;
      const cached = searchCacheRef.current.get(cacheKey);
      if (cached) {
        setResult({ ...cached, elapsedMs: 1 });
        setLoading(false);
        if (targetVertical === 'all' && targetEngine === 'gemini' && !cached.aiUsed && geminiConfigured) {
          void streamGeminiAnswer(clean, cached.webResults, cacheKey);
        }
        return;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;
      setLoading(true);

      try {
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ query: clean, vertical: targetVertical, engine: targetEngine }),
        });
        const data = (await res.json()) as SearchResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Search failed. Please try again.');
        }
        searchCacheRef.current.set(cacheKey, data);
        setResult(data);
        setLoading(false);

        if (targetVertical === 'all' && targetEngine === 'gemini' && !data.aiUsed && geminiConfigured) {
          void streamGeminiAnswer(clean, data.webResults, cacheKey);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setSearchError(err instanceof Error ? err.message : 'Unable to reach search right now.');
        setLoading(false);
      }
    },
    [engine, geminiConfigured, stopSpeech, streamGeminiAnswer]
  );

  const handleEngineChange = useCallback(
    (nextEngine: EngineMode) => {
      setEngine(nextEngine);
      if (user) {
        setProfile((prev) => (prev ? { ...prev, defaultEngine: nextEngine } : prev));
        void updateUserPreferences(user.uid, { defaultEngine: nextEngine }).catch(() => {});
      }
      if (view === 'results' && activeQuery && vertical === 'all') {
        void runSearch(activeQuery, 'all', nextEngine);
      }
    },
    [activeQuery, runSearch, user, vertical, view]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (user) {
      setProfile((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
      void updateUserPreferences(user.uid, { theme: nextTheme }).catch(() => {});
    }
  }, [theme, user]);

  const handleSignIn = useCallback(async () => {
    await signInWithGoogleChooser();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutAccount();
    showToast('Signed out');
  }, [showToast]);

  const bookmarkedUrls = useMemo(() => new Set(bookmarks.map((b) => b.url)), [bookmarks]);

  const isCurrentSearchSaved = useMemo(() => {
    if (!activeQuery) return false;
    const mode: SavedSearchMode = vertical === 'all' ? engine : vertical;
    return savedSearches.some(
      (s) => s.query.toLowerCase() === activeQuery.toLowerCase() && s.mode === mode
    );
  }, [activeQuery, engine, savedSearches, vertical]);

  const toggleBookmark = async (link: SearchLink) => {
    const existing = bookmarks.find((b) => b.url === link.url);
    if (existing) {
      if (user) {
        try {
          await removeCloudBookmark(user.uid, existing.id);
          setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
          showToast('Bookmark removed');
        } catch {
          showToast('Could not remove bookmark.');
        }
      } else {
        const next = bookmarks.filter((b) => b.id !== existing.id);
        setBookmarks(next);
        localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(next));
        showToast('Bookmark removed');
      }
      return;
    }

    if (user) {
      try {
        const added = await addCloudBookmark(user.uid, {
          title: link.title,
          url: link.url,
          domain: link.domain,
          snippet: link.snippet,
        });
        setBookmarks((prev) => [added, ...prev]);
        showToast('Saved to your Google account');
      } catch {
        showToast('Could not save bookmark.');
      }
    } else {
      const added: CloudBookmark = {
        id: `local_bm_${Date.now()}`,
        ownerId: 'local',
        title: link.title,
        url: link.url,
        domain: link.domain,
        snippet: link.snippet,
        createdAtMs: Date.now(),
      };
      const next = [added, ...bookmarks].slice(0, 50);
      setBookmarks(next);
      localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(next));
      showToast('Saved locally — sign in to sync');
    }
  };

  const handleSaveCurrentSearch = async () => {
    if (!activeQuery) return;
    const mode: SavedSearchMode = vertical === 'all' ? engine : vertical;
    const summary = result?.aiAnswer?.slice(0, 260) || result?.webResults[0]?.snippet || '';

    const existing = savedSearches.find(
      (s) => s.query.toLowerCase() === activeQuery.toLowerCase() && s.mode === mode
    );
    if (existing) {
      if (user) {
        try {
          await deleteCloudSearch(user.uid, existing.id);
          setSavedSearches((prev) => prev.filter((s) => s.id !== existing.id));
          showToast('Removed saved search');
        } catch {
          showToast('Could not remove saved search.');
        }
      } else {
        const next = savedSearches.filter((s) => s.id !== existing.id);
        setSavedSearches(next);
        localStorage.setItem(STORAGE_KEYS.searches, JSON.stringify(next));
        showToast('Removed saved search');
      }
      return;
    }

    if (user) {
      try {
        const saved = await saveCloudSearch(user.uid, { query: activeQuery, mode, summary });
        setSavedSearches((prev) => [saved, ...prev]);
        showToast('Search saved to your account');
      } catch {
        showToast('Could not save search.');
      }
    } else {
      const saved: CloudSavedSearch = {
        id: `local_sr_${Date.now()}`,
        ownerId: 'local',
        query: activeQuery,
        mode,
        summary,
        createdAtMs: Date.now(),
      };
      const next = [saved, ...savedSearches].slice(0, 40);
      setSavedSearches(next);
      localStorage.setItem(STORAGE_KEYS.searches, JSON.stringify(next));
      showToast('Saved locally — sign in to sync');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    if (user) {
      try {
        await removeCloudBookmark(user.uid, id);
        setBookmarks((prev) => prev.filter((b) => b.id !== id));
      } catch {
        showToast('Could not delete bookmark.');
      }
    } else {
      const next = bookmarks.filter((b) => b.id !== id);
      setBookmarks(next);
      localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(next));
    }
  };

  const handleDeleteSearch = async (id: string) => {
    if (user) {
      try {
        await deleteCloudSearch(user.uid, id);
        setSavedSearches((prev) => prev.filter((s) => s.id !== id));
      } catch {
        showToast('Could not delete saved search.');
      }
    } else {
      const next = savedSearches.filter((s) => s.id !== id);
      setSavedSearches(next);
      localStorage.setItem(STORAGE_KEYS.searches, JSON.stringify(next));
    }
  };

  const handleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = followUpInput.trim();
    if (!question || followUpLoading) return;

    const userMsg: FollowUpMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: question,
    };
    const historyPayload = [
      ...(result?.aiAnswer
        ? [
            { role: 'user', content: activeQuery },
            { role: 'assistant', content: result.aiAnswer },
          ]
        : []),
      ...followUps.map((m) => ({ role: m.role, content: m.content })),
    ];

    setFollowUps((prev) => [...prev, userMsg]);
    setFollowUpInput('');
    setFollowUpLoading(true);

    try {
      const res = await fetch('/api/ai-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history: historyPayload }),
      });
      const data = (await res.json()) as {
        reply?: string;
        sources?: Array<{ title: string; url: string; domain: string }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not answer follow-up.');
      }
      setFollowUps((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'No response received.',
          sources: data.sources,
        },
      ]);
    } catch {
      setFollowUps((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: 'Unable to fetch a follow-up answer right now. Please try again.',
        },
      ]);
    } finally {
      setFollowUpLoading(false);
    }
  };

  const handleCopyAnswer = async () => {
    if (!result?.aiAnswer) return;
    try {
      await navigator.clipboard.writeText(result.aiAnswer);
      setCopiedAnswer(true);
      showToast('Answer copied');
      window.setTimeout(() => setCopiedAnswer(false), 1800);
    } catch {
      showToast('Copy unavailable in this browser');
    }
  };

  const handleSpeakAnswer = () => {
    if (!result?.aiAnswer || !('speechSynthesis' in window)) return;
    if (speaking) {
      stopSpeech();
      return;
    }
    const plain = result.aiAnswer.replace(/[#*`_\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
    const utterance = new SpeechSynthesisUtterance(plain);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const savedCount = bookmarks.length + savedSearches.length;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFBFD] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 dark:border-slate-800/80 bg-[#FAFBFD]/90 dark:bg-[#0B0E14]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand Left */}
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              searchAbortRef.current?.abort();
              aiAbortRef.current?.abort();
              setAiStreaming(false);
              setView('home');
              setSuggestions([]);
            }}
            className="flex items-center gap-2.5 shrink-0 whitespace-nowrap group"
          >
            <NovaLogo size={30} />
            <span className="font-display font-bold text-lg tracking-tight text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-400 transition-colors">
              Nova Search
            </span>
          </button>

          {/* Compact Search Bar Center (only outside home on md+) */}
          {view !== 'home' && (
            <div className="hidden md:block flex-1 max-w-xl mx-2">
              <SearchInput
                compact
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => void runSearch(q, view === 'results' ? vertical : 'all', engine)}
                suggestions={suggestions}
                onClearSuggestions={() => setSuggestions([])}
                placeholder="Search again..."
              />
            </div>
          )}

          {/* Actions Right */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setView(view === 'saved' ? (result ? 'results' : 'home') : 'saved')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                view === 'saved'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Saved</span>
              {savedCount > 0 && (
                <span
                  className={`tabular-nums text-[11px] ${
                    view === 'saved' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {savedCount}
                </span>
              )}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <AuthButton
              user={user}
              profile={profile}
              geminiConfigured={geminiConfigured}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              onChangeEngine={handleEngineChange}
              onOpenLibrary={() => setView('saved')}
            />
          </div>
        </div>

        {/* Mobile inline search bar for results/saved */}
        {view !== 'home' && (
          <div className="md:hidden px-4 pb-3">
            <SearchInput
              compact
              value={queryInput}
              onChange={setQueryInput}
              onSubmit={(q) => void runSearch(q, view === 'results' ? vertical : 'all', engine)}
              suggestions={suggestions}
              onClearSuggestions={() => setSuggestions([])}
              placeholder="Search again..."
            />
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">
        {/* HOME VIEW */}
        {view === 'home' && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 pt-16 sm:pt-24 pb-16 flex flex-col items-center text-center">
            <div className="mb-5">
              <NovaLogo size={64} />
            </div>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white">
              Nova Search
            </h1>
            <p className="mt-3 text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-xl">
              Direct answers synthesized with Gemini alongside live open web results, images, news, and places.
            </p>

            {/* Primary Search Bar */}
            <div className="w-full mt-9 text-left">
              <SearchInput
                autoFocus
                value={queryInput}
                onChange={setQueryInput}
                onSubmit={(q) => void runSearch(q, 'all', engine)}
                suggestions={suggestions}
                onClearSuggestions={() => setSuggestions([])}
              />
            </div>

            {/* Engine Switcher */}
            <div className="mt-5 inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800">
              {([
                { id: 'gemini', label: 'Gemini AI', icon: Sparkles },
                { id: 'web', label: 'Live Web', icon: Globe },
              ] as const).map((item) => {
                const Icon = item.icon;
                const active = engine === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleEngineChange(item.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Starter Queries */}
            <div className="w-full mt-10 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
              {STARTER_QUERIES.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void runSearch(prompt, 'all', engine)}
                  className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 text-sm text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <span className="truncate">{prompt}</span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-sky-400 shrink-0 transition-transform group-hover:translate-x-0.5" />
                </button>
              ))}
            </div>

            {/* Recent Saved Searches Strip */}
            {savedSearches.length > 0 && (
              <div className="w-full mt-10 text-left">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {user ? 'Synced recent searches' : 'Recent saved searches'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSavedTab('searches');
                      setView('saved');
                    }}
                    className="text-xs font-medium text-blue-700 dark:text-sky-400 hover:underline"
                  >
                    View all
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedSearches.slice(0, 4).map((sr) => (
                    <button
                      key={sr.id}
                      type="button"
                      onClick={() => {
                        const targetVert: Vertical =
                          sr.mode === 'images' || sr.mode === 'news' || sr.mode === 'places'
                            ? sr.mode
                            : 'all';
                        const targetEng: EngineMode = sr.mode === 'web' ? 'web' : engine;
                        void runSearch(sr.query, targetVert, targetEng);
                      }}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#141923]/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-left transition-colors"
                    >
                      <span className="text-sm text-slate-800 dark:text-slate-200 truncate">
                        {sr.query}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {formatModeLabel(sr.mode)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quiet Account Sync Note when signed out */}
            {!user && (
              <div className="mt-10 pt-6 border-t border-slate-200/70 dark:border-slate-800 w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Sign in with Google to choose an account and sync your saved searches, bookmarks, and search mode.
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignIn().catch(() => {})}
                  className="font-medium text-blue-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Choose an account
                </button>
              </div>
            )}
          </section>
        )}

        {/* RESULTS VIEW */}
        {view === 'results' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16">
            {/* Vertical Tabs */}
            <div className="flex items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 overflow-x-auto">
              <nav className="flex items-center gap-1" aria-label="Search categories">
                {VERTICAL_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = vertical === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => void runSearch(activeQuery, tab.id, engine)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-blue-600 text-blue-700 dark:border-sky-400 dark:text-sky-400'
                          : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {tab.label}
                    </button>
                  );
                })}
              </nav>

              <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                {result && !loading && (
                  <span className="tabular-nums">
                    {vertical === 'all'
                      ? `${result.aiUsed ? 'Gemini AI' : 'Live Web'} · ${result.webResults.length} results`
                      : vertical === 'images'
                      ? `${result.images.length} images`
                      : vertical === 'news'
                      ? `${result.news.length} stories`
                      : `${result.places.length} places`}{' '}
                    · {(result.elapsedMs / 1000).toFixed(2)}s
                  </span>
                )}
                {activeQuery && (
                  <button
                    type="button"
                    onClick={() => void handleSaveCurrentSearch()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-colors ${
                      isCurrentSearchSaved
                        ? 'text-blue-700 dark:text-sky-400 bg-blue-50 dark:bg-blue-950/60'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${isCurrentSearchSaved ? 'fill-current' : ''}`}
                    />
                    {isCurrentSearchSaved ? 'Saved' : 'Save search'}
                  </button>
                )}
              </div>
            </div>

            {/* Loading State */}
            {loading && (
              <div className="mt-8 space-y-5 max-w-3xl">
                <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-6 space-y-3 animate-pulse">
                  <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3.5 w-11/12 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
                {[0, 1, 2].map((k) => (
                  <div key={k} className="space-y-2 animate-pulse px-1">
                    <div className="h-3 w-40 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
                  </div>
                ))}
              </div>
            )}

            {/* Error State */}
            {!loading && searchError && (
              <div className="mt-8 max-w-xl rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 p-5 space-y-3">
                <p className="text-sm text-rose-800 dark:text-rose-200">{searchError}</p>
                <button
                  type="button"
                  onClick={() => void runSearch(activeQuery, vertical, engine)}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors"
                >
                  Retry search
                </button>
              </div>
            )}

            {/* ALL VERTICAL */}
            {!loading && !searchError && result && vertical === 'all' && (
              <div
                className={`mt-6 grid gap-8 items-start ${
                  result.knowledgePanel
                    ? 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px]'
                    : 'grid-cols-1 max-w-3xl'
                }`}
              >
                <div className="space-y-6 min-w-0">
                  {/* Answer Card */}
                  {result.aiAnswer && (
                    <article className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <div className="inline-flex items-center gap-2 text-sm font-display font-semibold text-slate-900 dark:text-white">
                          {result.aiUsed || aiStreaming ? (
                            <Sparkles className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                          ) : (
                            <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          )}
                          <span>{result.aiUsed ? 'Gemini AI Answer' : 'Live Web Summary'}</span>
                          {aiStreaming && (
                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                              {result.aiUsed ? 'Streaming...' : 'Refining with Gemini...'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={handleSpeakAnswer}
                            aria-label={speaking ? 'Stop reading answer' : 'Read answer aloud'}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            {speaking ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyAnswer()}
                            aria-label="Copy answer"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            {copiedAnswer ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <SafeMarkdown content={result.aiAnswer} className="text-[15px]" />

                      {!result.aiUsed && engine === 'gemini' && !geminiConfigured && (
                        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                          Showing direct live web summary. Configure GEMINI_API_KEY in Settings &gt; Secrets to enable Gemini AI answers.
                        </p>
                      )}

                      {/* Follow-up Thread */}
                      {followUps.length > 0 && (
                        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                          {followUps.map((msg) => (
                            <div
                              key={msg.id}
                              className={
                                msg.role === 'user'
                                  ? 'text-sm font-medium text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800/70 rounded-xl px-4 py-2.5'
                                  : 'text-sm space-y-2'
                              }
                            >
                              {msg.role === 'user' ? (
                                msg.content
                              ) : (
                                <>
                                  <SafeMarkdown content={msg.content} />
                                  {msg.sources && msg.sources.length > 0 && (
                                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                                      {msg.sources.map((src) => (
                                        <a
                                          key={src.url}
                                          href={safeHref(src.url)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="hover:text-blue-700 dark:hover:text-sky-400 underline underline-offset-2"
                                        >
                                          {src.domain}
                                        </a>
                                      ))}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          ))}
                          {followUpLoading && (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Thinking...
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Follow-up Input */}
                      <form
                        onSubmit={(e) => void handleFollowUp(e)}
                        className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={followUpInput}
                          onChange={(e) => setFollowUpInput(e.target.value)}
                          placeholder="Ask a follow-up question..."
                          className="flex-1 min-w-0 h-10 rounded-xl bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-700 px-3.5 text-sm outline-none focus:border-blue-500 dark:focus:border-sky-400 transition-colors"
                        />
                        <button
                          type="submit"
                          disabled={!followUpInput.trim() || followUpLoading}
                          aria-label="Send follow-up"
                          className="h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white inline-flex items-center justify-center transition-colors shrink-0"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </form>
                    </article>
                  )}

                  {/* Web Results */}
                  <div className="space-y-5">
                    {result.webResults.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        No web matches found for &ldquo;{result.query}&rdquo;. Try a broader phrase.
                      </div>
                    ) : (
                      result.webResults.map((item) => {
                        const saved = bookmarkedUrls.has(item.url);
                        return (
                          <article
                            key={item.id}
                            className="group rounded-2xl bg-white dark:bg-[#141923] border border-transparent hover:border-slate-200 dark:hover:border-slate-800 p-4 -mx-1 transition-colors"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                                  <span
                                    className={`h-5 w-5 rounded-md ${colorForDomain(item.domain)} text-white text-[10px] font-semibold flex items-center justify-center shrink-0`}
                                  >
                                    {item.siteName.charAt(0).toUpperCase()}
                                  </span>
                                  <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                                    {item.siteName}
                                  </span>
                                  <span className="truncate">· {item.domain}</span>
                                  {item.date && <span className="shrink-0">· {item.date}</span>}
                                </div>
                                <a
                                  href={safeHref(item.url)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 font-display text-lg font-semibold text-blue-700 dark:text-sky-400 hover:underline leading-snug"
                                >
                                  <span>{item.title}</span>
                                </a>
                                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                                  {item.snippet}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void toggleBookmark(item)}
                                aria-label={saved ? 'Remove bookmark' : 'Bookmark link'}
                                className={`p-2 rounded-lg shrink-0 transition-colors ${
                                  saved
                                    ? 'text-blue-600 dark:text-sky-400 bg-blue-50 dark:bg-blue-950/60'
                                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                              </button>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>

                  {/* Related Searches */}
                  {result.related.length > 0 && (
                    <div className="pt-4">
                      <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white mb-3">
                        Related searches
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {result.related.map((rel) => (
                          <button
                            key={rel}
                            type="button"
                            onClick={() => void runSearch(rel, 'all', engine)}
                            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 text-sm text-slate-700 dark:text-slate-200 text-left transition-colors"
                          >
                            <span className="truncate">{rel}</span>
                            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Knowledge Panel Right Rail */}
                {result.knowledgePanel && (
                  <aside className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4 lg:sticky lg:top-24">
                    <div>
                      <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                        {result.knowledgePanel.title}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {result.knowledgePanel.subtitle}
                      </p>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {result.knowledgePanel.description}
                    </p>
                    {result.knowledgePanel.facts.length > 0 && (
                      <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {result.knowledgePanel.facts.map((fact) => (
                          <div key={fact.label} className="py-2 flex justify-between gap-3">
                            <dt className="font-medium text-slate-500 dark:text-slate-400 shrink-0">
                              {fact.label}
                            </dt>
                            <dd className="text-slate-800 dark:text-slate-200 text-right">
                              {fact.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {result.knowledgePanel.officialUrl && (
                      <a
                        href={safeHref(result.knowledgePanel.officialUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-sky-400 hover:underline"
                      >
                        Visit source
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </aside>
                )}
              </div>
            )}

            {/* IMAGES VERTICAL */}
            {!loading && !searchError && result && vertical === 'images' && (
              <div className="mt-6">
                {result.images.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No images found for &ldquo;{result.query}&rdquo;.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {result.images.map((img) => (
                      <ImageTile key={img.id} image={img} onOpen={setLightboxImage} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* NEWS VERTICAL */}
            {!loading && !searchError && result && vertical === 'news' && (
              <div className="mt-6 max-w-3xl space-y-4">
                {result.news.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No recent stories found for &ldquo;{result.query}&rdquo;.
                  </div>
                ) : (
                  result.news.map((story) => (
                    <article
                      key={story.id}
                      className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-5"
                    >
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                        {story.source} · {story.publishedAt}
                      </div>
                      <a
                        href={safeHref(story.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-display text-lg font-semibold text-blue-700 dark:text-sky-400 hover:underline leading-snug block"
                      >
                        {story.title}
                      </a>
                      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {story.summary}
                      </p>
                    </article>
                  ))
                )}
              </div>
            )}

            {/* PLACES VERTICAL */}
            {!loading && !searchError && result && vertical === 'places' && (
              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl">
                {result.places.length === 0 ? (
                  <div className="md:col-span-2 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No places found for &ldquo;{result.query}&rdquo;.
                  </div>
                ) : (
                  result.places.map((place) => (
                    <article
                      key={place.id}
                      className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                            {place.name}
                          </h3>
                          <MapPin className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 capitalize mt-0.5">
                          {place.category}
                        </div>
                        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {place.address}
                        </p>
                        {place.hours && (
                          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                            Hours: {place.hours}
                          </p>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {place.coords}
                        </span>
                        <a
                          href={safeHref(place.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-sky-400 hover:underline"
                        >
                          Open map
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </article>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {/* SAVED LIBRARY VIEW */}
        {view === 'saved' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <button
                  type="button"
                  onClick={() => setView(result ? 'results' : 'home')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to search
                </button>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  Saved Library
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {user
                    ? `Synced securely to ${user.email}`
                    : 'Saved locally in this browser. Sign in with Google to sync across devices.'}
                </p>
              </div>

              {!user && (
                <button
                  type="button"
                  onClick={() => void handleSignIn().catch(() => {})}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Continue with Google
                </button>
              )}
            </div>

            {/* Tabs */}
            <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800">
              {([
                { id: 'bookmarks', label: `Bookmarks (${bookmarks.length})` },
                { id: 'searches', label: `Saved Searches (${savedSearches.length})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSavedTab(tab.id)}
                  className={`px-4 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors tabular-nums ${
                    savedTab === tab.id
                      ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Bookmarks List */}
            {savedTab === 'bookmarks' && (
              <div className="space-y-3">
                {bookmarks.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No bookmarks yet. Click the bookmark icon on any web result to save it here.
                  </div>
                ) : (
                  bookmarks.map((bm) => (
                    <article
                      key={bm.id}
                      className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-4 flex items-start justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                          {bm.domain}
                        </div>
                        <a
                          href={safeHref(bm.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-display font-semibold text-blue-700 dark:text-sky-400 hover:underline block truncate"
                        >
                          {bm.title}
                        </a>
                        {bm.snippet && (
                          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                            {bm.snippet}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBookmark(bm.id)}
                        aria-label="Delete bookmark"
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </article>
                  ))
                )}
              </div>
            )}

            {/* Saved Searches List */}
            {savedTab === 'searches' && (
              <div className="space-y-3">
                {savedSearches.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No saved searches yet. Click &ldquo;Save search&rdquo; on any results page to keep it here.
                  </div>
                ) : (
                  savedSearches.map((sr) => (
                    <article
                      key={sr.id}
                      className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200/80 dark:border-slate-800 p-4 flex items-start justify-between gap-4"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const targetVert: Vertical =
                            sr.mode === 'images' || sr.mode === 'news' || sr.mode === 'places'
                              ? sr.mode
                              : 'all';
                          const targetEng: EngineMode = sr.mode === 'web' ? 'web' : engine;
                          void runSearch(sr.query, targetVert, targetEng);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                          {formatModeLabel(sr.mode)}
                        </div>
                        <div className="font-display font-semibold text-slate-900 dark:text-white hover:text-blue-700 dark:hover:text-sky-400 transition-colors">
                          {sr.query}
                        </div>
                        {sr.summary && (
                          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                            {sr.summary}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSearch(sr.id)}
                        aria-label="Delete saved search"
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </article>
                  ))
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="relative bg-slate-950 max-h-[65vh] flex items-center justify-center overflow-hidden">
              {lightboxImage.thumbnailUrl && (
                <img
                  src={lightboxImage.thumbnailUrl}
                  alt={lightboxImage.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] w-auto object-contain"
                />
              )}
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
                className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-display font-semibold text-sm text-slate-900 dark:text-white truncate">
                  {lightboxImage.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {lightboxImage.creator} · {lightboxImage.dimensions} · {lightboxImage.domain}
                </div>
              </div>
              <a
                href={safeHref(lightboxImage.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                Open source
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 text-xs font-medium shadow-xl"
        >
          {toast}
        </div>
      )}

      <OfflineBanner />
    </div>
  );
}
