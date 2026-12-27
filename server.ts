import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-helium';
const USER_AGENT = 'NovaSearch-PWA/1.0 (+https://localhost)';

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<Record<string, unknown>>>();
const suggestCache = new Map<string, CacheEntry<string[]>>();
const aiAnswerCache = new Map<string, CacheEntry<string>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number, maxSize = 150): void {
  if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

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

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

function safeSiteName(domain: string): string {
  const base = domain.split('.')[0] || domain;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function ensureHttpUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return url;
    }
  } catch {
    // ignore
  }
  return null;
}

function relativeDateLabel(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  const ts = Date.parse(dateStr);
  if (!Number.isFinite(ts)) return 'Recent';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

async function fetchJson<T>(url: string, timeoutMs = 2500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface DdgResp {
  Heading?: string;
  AbstractText?: string;
  AbstractURL?: string;
  AbstractSource?: string;
  Answer?: string;
  OfficialWebsite?: string;
  Entity?: string;
  Infobox?: { content?: Array<{ label?: string; value?: unknown }> };
  RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
}

interface WikiResp {
  query?: {
    searchinfo?: { totalhits?: number };
    search?: Array<{ pageid: number; title: string; snippet: string; timestamp?: string }>;
  };
}

interface HnResp {
  hits?: Array<{
    objectID: string;
    title?: string;
    url?: string;
    points?: number;
    num_comments?: number;
    created_at?: string;
    story_text?: string;
  }>;
}

async function fetchWebSources(query: string) {
  const [ddg, wiki, hn] = await Promise.all([
    fetchJson<DdgResp>(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
    ),
    fetchJson<WikiResp>(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=7`
    ),
    fetchJson<HnResp>(
      `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=5`
    ),
  ]);

  const results: SearchLink[] = [];
  const seen = new Set<string>();
  const add = (title: string, rawUrl: string, snippet: string, date?: string) => {
    const url = ensureHttpUrl(rawUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);
    const domain = safeDomain(url);
    results.push({
      id: `r-${results.length}-${domain}`,
      title: stripHtml(title) || query,
      url,
      domain,
      siteName: safeSiteName(domain),
      snippet: stripHtml(snippet),
      date,
    });
  };

  if (ddg?.AbstractURL && ddg.AbstractText) {
    add(ddg.Heading || query, ddg.AbstractURL, ddg.AbstractText);
  }
  for (const item of wiki?.query?.search ?? []) {
    add(
      item.title,
      `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`,
      item.snippet,
      item.timestamp ? relativeDateLabel(item.timestamp) : undefined
    );
  }
  for (const hit of hn?.hits ?? []) {
    if (hit.title && hit.url) {
      add(
        hit.title,
        hit.url,
        hit.story_text
          ? stripHtml(hit.story_text).slice(0, 220)
          : `${hit.points ?? 0} points · ${hit.num_comments ?? 0} comments`,
        relativeDateLabel(hit.created_at)
      );
    }
  }
  for (const t of ddg?.RelatedTopics ?? []) {
    if (t.FirstURL && t.Text && results.length < 10) {
      add(t.Text.split(' - ')[0].slice(0, 72), t.FirstURL, t.Text);
    }
  }

  const knowledgePanel =
    ddg?.AbstractText && ddg?.Heading
      ? {
          title: ddg.Heading,
          subtitle: ddg.Entity || ddg.AbstractSource || 'Reference',
          description: ddg.AbstractText,
          officialUrl: ensureHttpUrl(ddg.OfficialWebsite || ddg.AbstractURL) || undefined,
          facts: (ddg.Infobox?.content ?? [])
            .filter((r) => r.label && typeof r.value === 'string' && r.value.length < 120)
            .slice(0, 6)
            .map((r) => ({ label: String(r.label), value: String(r.value) })),
        }
      : null;

  return { ddg, results: results.slice(0, 10), knowledgePanel };
}

async function fetchAutocomplete(q: string): Promise<string[]> {
  const key = q.toLowerCase();
  const cached = getCached(suggestCache, key);
  if (cached) return cached;
  const data = await fetchJson<[string, string[]]>(
    `https://ac.duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`,
    2000
  );
  const list = Array.isArray(data?.[1]) ? data[1].slice(0, 6) : [];
  if (list.length > 0) setCached(suggestCache, key, list, 10 * 60 * 1000, 200);
  return list;
}

function logShortError(route: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  console.warn(`[Nova Search] ${route}: ${msg.split('\n')[0].slice(0, 160)}`);
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// GET /api/status — Reports whether server-side Gemini API key is configured (no secret exposed)
app.get('/api/status', (_req: Request, res: Response) => {
  res.json({
    geminiConfigured: Boolean(ai),
    model: MODEL,
  });
});

// POST /api/suggest — Instant live autocomplete
app.post('/api/suggest', async (req: Request, res: Response) => {
  const q = typeof req.body?.q === 'string' ? req.body.q.trim() : '';
  if (q.length < 2) {
    res.json({ suggestions: [] });
    return;
  }
  const suggestions = await fetchAutocomplete(q);
  res.json({ suggestions });
});

// POST /api/search — Fast non-blocking live open web search (with TTL cache)
app.post('/api/search', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const vertical = typeof req.body?.vertical === 'string' ? req.body.vertical : 'all';
  const engine = req.body?.engine === 'web' ? 'web' : 'gemini';

  if (!query) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }

  const cacheKey = `${vertical}:${query.toLowerCase()}`;
  const cachedPayload = getCached<Record<string, unknown>>(searchCache, cacheKey);
  if (cachedPayload) {
    res.json({
      ...cachedPayload,
      engine,
      elapsedMs: Date.now() - startedAt,
      cached: true,
    });
    return;
  }

  try {
    if (vertical === 'images') {
      const [data, related] = await Promise.all([
        fetchJson<{
          results?: Array<{
            id: string;
            title?: string;
            url?: string;
            thumbnail?: string;
            foreign_landing_url?: string;
            creator?: string;
            source?: string;
            width?: number;
            height?: number;
          }>;
        }>(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=12`, 3000),
        fetchAutocomplete(query),
      ]);

      const images: ImageItem[] = (data?.results ?? []).map((p, idx) => {
        const url = ensureHttpUrl(p.foreign_landing_url || p.url) || 'https://openverse.org';
        return {
          id: `img-${p.id || idx}`,
          title: p.title || query,
          url,
          thumbnailUrl: ensureHttpUrl(p.thumbnail || p.url) || undefined,
          creator: p.creator || p.source || safeSiteName(safeDomain(url)),
          domain: safeDomain(url),
          dimensions: p.width && p.height ? `${p.width} × ${p.height}` : 'Photo',
        };
      });
      const payload = {
        query,
        vertical,
        engine,
        elapsedMs: Date.now() - startedAt,
        aiAnswer: '',
        aiUsed: false,
        webResults: [],
        images,
        news: [],
        places: [],
        knowledgePanel: null,
        related,
      };
      if (images.length > 0) setCached(searchCache, cacheKey, payload, 5 * 60 * 1000);
      res.json(payload);
      return;
    }

    if (vertical === 'news') {
      const [hn, wn, related] = await Promise.all([
        fetchJson<HnResp>(
          `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=8`,
          2500
        ),
        fetchJson<WikiResp>(
          `https://en.wikinews.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=6`,
          2500
        ),
        fetchAutocomplete(query),
      ]);
      const news: NewsItem[] = [
        ...(hn?.hits ?? [])
          .filter((h) => h.title && h.url)
          .map((h) => {
            const url = ensureHttpUrl(h.url) || `https://news.ycombinator.com/item?id=${h.objectID}`;
            return {
              id: `hn-${h.objectID}`,
              title: h.title || query,
              url,
              source: safeSiteName(safeDomain(url)),
              publishedAt: relativeDateLabel(h.created_at),
              summary: h.story_text
                ? stripHtml(h.story_text).slice(0, 200)
                : `${h.points ?? 0} points · ${h.num_comments ?? 0} comments`,
            };
          }),
        ...(wn?.query?.search ?? []).map((w) => ({
          id: `wn-${w.pageid}`,
          title: w.title,
          url: `https://en.wikinews.org/wiki/${encodeURIComponent(w.title.replace(/\s+/g, '_'))}`,
          source: 'Wikinews',
          publishedAt: relativeDateLabel(w.timestamp),
          summary: stripHtml(w.snippet),
        })),
      ];
      const payload = {
        query,
        vertical,
        engine,
        elapsedMs: Date.now() - startedAt,
        aiAnswer: '',
        aiUsed: false,
        webResults: [],
        images: [],
        news: news.slice(0, 12),
        places: [],
        knowledgePanel: null,
        related,
      };
      if (news.length > 0) setCached(searchCache, cacheKey, payload, 3 * 60 * 1000);
      res.json(payload);
      return;
    }

    if (vertical === 'places') {
      const [osm, related] = await Promise.all([
        fetchJson<
          Array<{
            place_id: number;
            display_name: string;
            name?: string;
            type?: string;
            class?: string;
            lat: string;
            lon: string;
            extratags?: { website?: string; opening_hours?: string; cuisine?: string };
          }>
        >(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&extratags=1&limit=8`,
          3000
        ),
        fetchAutocomplete(query),
      ]);
      const places: PlaceItem[] = (Array.isArray(osm) ? osm : []).map((p) => ({
        id: `place-${p.place_id}`,
        name: p.name || p.display_name.split(',')[0] || query,
        url:
          ensureHttpUrl(p.extratags?.website) ||
          `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=15/${p.lat}/${p.lon}`,
        category: (p.extratags?.cuisine || p.type || p.class || 'Place').replace(/_/g, ' '),
        address: p.display_name,
        hours: p.extratags?.opening_hours,
        coords: `${Number(p.lat).toFixed(4)}, ${Number(p.lon).toFixed(4)}`,
      }));
      const payload = {
        query,
        vertical,
        engine,
        elapsedMs: Date.now() - startedAt,
        aiAnswer: '',
        aiUsed: false,
        webResults: [],
        images: [],
        news: [],
        places,
        knowledgePanel: null,
        related,
      };
      if (places.length > 0) setCached(searchCache, cacheKey, payload, 5 * 60 * 1000);
      res.json(payload);
      return;
    }

    // Main All Search — return web results immediately; Gemini streams separately via /api/ai-stream
    const [{ ddg, results, knowledgePanel }, related] = await Promise.all([
      fetchWebSources(query),
      fetchAutocomplete(query),
    ]);

    const cachedAi = getCached(aiAnswerCache, query.toLowerCase());
    const fallbackSummary = ddg?.Answer || ddg?.AbstractText || results[0]?.snippet || '';
    const payload = {
      query,
      vertical,
      engine,
      elapsedMs: Date.now() - startedAt,
      aiAnswer: engine === 'gemini' && cachedAi ? cachedAi : fallbackSummary,
      aiUsed: Boolean(engine === 'gemini' && cachedAi),
      webResults: results,
      images: [],
      news: [],
      places: [],
      knowledgePanel,
      related: related.filter((s) => s.toLowerCase() !== query.toLowerCase()).slice(0, 6),
    };

    if (results.length > 0) {
      setCached(
        searchCache,
        cacheKey,
        { ...payload, aiAnswer: fallbackSummary, aiUsed: false },
        5 * 60 * 1000
      );
    }

    res.json(payload);
  } catch (err) {
    logShortError('/api/search', err);
    res.status(500).json({ error: 'Search failed. Please try again.' });
  }
});

// POST /api/ai-stream — Progressive SSE Gemini synthesis (non-blocking for web results)
app.post('/api/ai-stream', async (req: Request, res: Response) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const sources = Array.isArray(req.body?.sources) ? req.body.sources : [];

  if (!query) {
    res.status(400).json({ error: 'Missing query.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  const cacheKey = query.toLowerCase();
  const cached = getCached(aiAnswerCache, cacheKey);
  if (cached) {
    sendEvent({ type: 'delta', text: cached });
    sendEvent({ type: 'done', cached: true });
    res.end();
    return;
  }

  if (!ai) {
    sendEvent({ type: 'unavailable' });
    res.end();
    return;
  }

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const excerpt = sources
    .slice(0, 4)
    .map((r: { title?: string; domain?: string; snippet?: string }) =>
      `- ${String(r.title || '').slice(0, 100)} (${String(r.domain || '').slice(0, 60)}): ${String(r.snippet || '').slice(0, 180)}`
    )
    .join('\n');

  let fullText = '';
  const timeout = setTimeout(() => {
    if (!closed && !fullText) {
      sendEvent({ type: 'timeout' });
      res.end();
      closed = true;
    }
  }, 9000);

  try {
    const stream = await ai.interactions.create({
      model: MODEL,
      input: `Query: "${query}"\nContext:\n${excerpt || 'None'}\n\nGive a crisp, direct answer in concise Markdown (max 3 short bullets or 2 short sentences, bold key facts).`,
      generation_config: { thinking_level: 'minimal' },
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (closed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        sendEvent({ type: 'delta', text: event.delta.text });
      }
    }

    if (fullText.trim()) {
      setCached(aiAnswerCache, cacheKey, fullText.trim(), 10 * 60 * 1000);
    }
    if (!closed) {
      sendEvent({ type: 'done' });
      res.end();
    }
  } catch (err) {
    logShortError('/api/ai-stream', err);
    if (!closed) {
      sendEvent({ type: 'error' });
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
});

// POST /api/ai-answer — Fast follow-up conversational Gemini query
app.post('/api/ai-answer', async (req: Request, res: Response) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!question) {
    res.status(400).json({ error: 'Please enter a follow-up question.' });
    return;
  }

  try {
    const { results } = await fetchWebSources(question);
    const context = results
      .slice(0, 4)
      .map((r) => `- ${r.title} (${r.domain}): ${r.snippet}`)
      .join('\n');

    let reply = '';
    if (ai) {
      const convo = history
        .slice(-4)
        .map((m: { role?: string; content?: string }) =>
          `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m.content || '').slice(0, 300)}`
        )
        .join('\n');

      const aiCall = ai.interactions.create({
        model: MODEL,
        input: `${convo ? `Prior:\n${convo}\n\n` : ''}Follow-up: "${question}"\nContext:\n${context || 'None'}`,
        system_instruction: 'Answer concisely and directly in Markdown (short paragraphs or bullets).',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });

      const interaction = await Promise.race([
        aiCall,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 9000)),
      ]);
      if (interaction) {
        reply = (interaction.output_text ?? '').trim();
      }
    }

    if (!reply) {
      reply = results[0]?.snippet || 'No answer available right now.';
    }

    res.json({
      reply,
      sources: results.slice(0, 4).map((r) => ({ title: r.title, url: r.url, domain: r.domain })),
    });
  } catch (err) {
    logShortError('/api/ai-answer', err);
    res.status(500).json({ error: 'Could not generate a follow-up answer right now.' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nova Search server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Nova Search server:', err);
  process.exit(1);
});
