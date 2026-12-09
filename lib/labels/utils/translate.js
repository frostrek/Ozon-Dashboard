import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import translateGoogle from 'translate-google';
import { getMongoDb } from '../../mongo';

const CACHE_FILE = path.join(process.cwd(), 'translate-cache.json');
const MONGO_TRANSLATION_COL = 'app_translation_cache';
let memoryCache = null;

function textHash(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

async function readMongoTranslationCache(texts) {
  if (!texts.length) return new Map();
  try {
    const db = await getMongoDb();
    const hashes = texts.map(textHash);
    const docs = await db
      .collection(MONGO_TRANSLATION_COL)
      .find({ _id: { $in: hashes } })
      .toArray();
    const byHash = new Map(docs.map((d) => [d._id, d.en]));
    const out = new Map();
    for (let i = 0; i < texts.length; i += 1) {
      const en = byHash.get(hashes[i]);
      if (en && typeof en === 'string' && !hasCyrillic(en)) {
        out.set(texts[i], en);
      }
    }
    return out;
  } catch {
    return new Map();
  }
}

function writeMongoTranslationCache(pairs) {
  if (!pairs.length) return;
  getMongoDb()
    .then((db) => {
      const ops = pairs.map(([src, en]) => ({
        updateOne: {
          filter: { _id: textHash(src) },
          update: { $set: { src, en, updated_at: new Date().toISOString() } },
          upsert: true,
        },
      }));
      return db.collection(MONGO_TRANSLATION_COL).bulkWrite(ops, { ordered: false });
    })
    .catch(() => {});
}

function loadCache() {
  if (memoryCache) return memoryCache;
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      memoryCache = new Map(Object.entries(data));
    } else {
      memoryCache = new Map();
    }
  } catch {
    memoryCache = new Map();
  }
  return memoryCache;
}

let saveTimer = null;

function saveCache() {
  if (!memoryCache || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!memoryCache) return;
    const payload = JSON.stringify(Object.fromEntries(memoryCache), null, 2);
    fs.promises.writeFile(CACHE_FILE, payload, 'utf8').catch(() => {});
  }, 1500);
}

function hasCyrillic(text) {
  return /[а-яА-ЯёЁ]/.test(String(text || ''));
}

/**
 * 1. Official Google Translate API (when API key is provided)
 */
async function translateWithGoogleCloud(texts, apiKey) {
  const url = `https://translation.googleapis.com/language/translate/v2?key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: texts,
      target: 'en',
      source: 'ru',
      format: 'text',
    }),
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error?.message || `Google Translate API HTTP ${response.status}`);
  }
  const data = await response.json();
  const translations = data?.data?.translations;
  if (!Array.isArray(translations) || translations.length !== texts.length) {
    throw new Error('Google Translate API returned unexpected format');
  }
  return translations.map((t) => t.translatedText);
}

/**
 * 2. Google Chrome Dict API (fast, high quality, free endpoint)
 */
async function translateWithGoogleDict(text) {
  const url = new URL('https://clients5.google.com/translate_a/t');
  url.searchParams.set('client', 'dict-chrome-ex');
  url.searchParams.set('sl', 'ru');
  url.searchParams.set('tl', 'en');
  url.searchParams.set('q', text);

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(2_500),
  });
  if (res.status === 429) {
    throw new Error('Google Translate 429 rate limit');
  }
  if (!res.ok) {
    throw new Error(`Google Translate HTTP ${res.status}`);
  }
  const data = await res.json();
  const translated = Array.isArray(data) ? data[0] : null;
  if (!translated || typeof translated !== 'string') {
    throw new Error('Google Translate returned empty response');
  }
  return translated;
}

/**
 * 3. Grok AI (xAI) translation fallback
 */
async function translateWithGrok(texts, apiKey) {
  const res = await fetch('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'grok-2-latest',
      messages: [
        {
          role: 'system',
          content: 'You are an expert translator. Translate the following Russian e-commerce product titles to natural English. Return ONLY a valid JSON array of strings in the exact same order and length.',
        },
        { role: 'user', content: JSON.stringify(texts) },
      ],
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Grok API returned HTTP ${res.status}`);
  }
  const data = await res.json();
  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const parsed = JSON.parse(jsonStr);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Grok response did not match expected array length');
  }
  return parsed.map((item) => String(item || '').trim());
}

/**
 * 4. Free MyMemory translation fallback
 */
async function translateWithMyMemory(text) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', text.slice(0, 450));
  url.searchParams.set('langpair', 'ru|en');
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error('MyMemory HTTP error');
  const data = await res.json();
  const translated = String(data?.responseData?.translatedText || '').trim();
  if (!translated || /invalid|quota|query length/i.test(translated)) throw new Error('MyMemory quota exceeded');
  return translated;
}

/**
 * Single text translation with Google first, then Grok fallback
 */
export async function translateText(text) {
  if (!text || text === 'Unknown Product' || !hasCyrillic(text)) {
    return text;
  }

  const cache = loadCache();
  if (cache.has(text)) {
    return cache.get(text);
  }

  // 1. Google Translate First
  const googleApiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  if (googleApiKey) {
    try {
      const [res] = await translateWithGoogleCloud([text], googleApiKey);
      if (res) {
        cache.set(text, res);
        saveCache();
        return res;
      }
    } catch (err) {
      console.warn(`[Translate] Google Cloud API error (${err.message}). Trying fallback.`);
    }
  }

  try {
    const res = await translateWithGoogleDict(text);
    if (res) {
      cache.set(text, res);
      saveCache();
      return res;
    }
  } catch (err) {
    console.warn(`[Translate] Google Dict error (${err.message}). Switching to Grok/fallback.`);
  }

  try {
    const res = await translateGoogle(text, { to: 'en' });
    if (res) {
      cache.set(text, res);
      saveCache();
      return res;
    }
  } catch {
    // continue to Grok
  }

  // 2. Grok Fallback when Google exceeds limits or fails
  const grokApiKey = process.env.GROK_API_KEY;
  if (grokApiKey) {
    try {
      const [res] = await translateWithGrok([text], grokApiKey);
      if (res) {
        cache.set(text, res);
        saveCache();
        return res;
      }
    } catch (err) {
      console.warn(`[Translate] Grok error (${err.message}).`);
    }
  }

  // 3. MyMemory Fallback
  try {
    const res = await translateWithMyMemory(text);
    if (res) {
      cache.set(text, res);
      saveCache();
      return res;
    }
  } catch {
    // Keep original
  }

  return text;
}

/**
 * Bulk translation for product listings (Google Translate first -> Grok fallback)
 */
export async function translateBulk(textsArray) {
  if (!textsArray || textsArray.length === 0) return [];

  const cache = loadCache();
  const needsTranslation = [];
  const translationMap = new Map();

  for (const text of textsArray) {
    const cached = cache.get(text);
    if (!text || text === 'Unknown Product' || !hasCyrillic(text)) {
      translationMap.set(text, text);
    } else if (cached && !hasCyrillic(cached)) {
      translationMap.set(text, cached);
    } else if (!translationMap.has(text)) {
      needsTranslation.push(text);
      translationMap.set(text, null);
    }
  }

  if (needsTranslation.length > 0) {
    const mongoHits = await readMongoTranslationCache(needsTranslation);
    if (mongoHits.size > 0) {
      for (let i = needsTranslation.length - 1; i >= 0; i -= 1) {
        const src = needsTranslation[i];
        const hit = mongoHits.get(src);
        if (hit) {
          translationMap.set(src, hit);
          cache.set(src, hit);
          needsTranslation.splice(i, 1);
        }
      }
    }
  }

  const newlyTranslatedPairs = [];
  if (needsTranslation.length > 0) {
    let success = false;

    // 1. TRY GOOGLE TRANSLATE FIRST (chunked at 80 for Google Cloud v2 limits)
    const googleApiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
    if (googleApiKey) {
      try {
        for (let i = 0; i < needsTranslation.length; i += 80) {
          const chunk = needsTranslation.slice(i, i + 80);
          const results = await translateWithGoogleCloud(chunk, googleApiKey);
          for (let j = 0; j < chunk.length; j++) {
            const trans = results[j] || chunk[j];
            translationMap.set(chunk[j], trans);
            cache.set(chunk[j], trans);
          }
        }
        success = true;
      } catch (err) {
        console.warn(`[Translate] Google Cloud bulk error: ${err.message}. Trying next Google endpoint.`);
      }
    }

    if (!success) {
      try {
        // Run Google Dict in batches of 15
        const batchSize = 15;
        for (let i = 0; i < needsTranslation.length; i += batchSize) {
          const batch = needsTranslation.slice(i, i + batchSize);
          const results = await Promise.all(
            batch.map(async (str) => {
              try {
                return await translateWithGoogleDict(str);
              } catch {
                return null;
              }
            })
          );
          for (let j = 0; j < batch.length; j++) {
            if (results[j]) {
              translationMap.set(batch[j], results[j]);
              cache.set(batch[j], results[j]);
            }
          }
        }
        const remaining = needsTranslation.filter((t) => !translationMap.get(t));
        if (remaining.length === 0) {
          success = true;
        }
      } catch (err) {
        console.warn(`[Translate] Google Dict bulk rate-limited/failed: ${err.message}.`);
      }
    }

    // 2. SWITCH TO GROQ / GROK WHEN GOOGLE EXCEEDS LIMIT / FAILS (chunked at 40)
    const stillNeeded = needsTranslation.filter((t) => !translationMap.get(t));
    if (stillNeeded.length > 0 && process.env.GROQ_API_KEY) {
      try {
        for (let i = 0; i < stillNeeded.length; i += 40) {
          const chunk = stillNeeded.slice(i, i + 40);
          const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
            },
            body: JSON.stringify({
              model: 'llama-3.3-70b-versatile',
              temperature: 0.1,
              messages: [
                {
                  role: 'system',
                  content: 'Translate Russian shipping text, customer names, addresses, and product titles to natural English. Return ONLY a JSON array of strings in the exact same order and length.',
                },
                { role: 'user', content: JSON.stringify(chunk) },
              ],
            }),
            signal: AbortSignal.timeout(30_000),
          });
          if (!groqRes.ok) continue;
          const groqData = await groqRes.json();
          const raw = String(groqData?.choices?.[0]?.message?.content || '').trim();
          const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
          const parsed = JSON.parse(jsonStr);
          if (Array.isArray(parsed) && parsed.length === chunk.length) {
            for (let j = 0; j < chunk.length; j++) {
              const trans = String(parsed[j] || '').trim() || chunk[j];
              translationMap.set(chunk[j], trans);
              if (!hasCyrillic(trans)) cache.set(chunk[j], trans);
            }
          }
        }
      } catch (err) {
        console.warn(`[Translate] Groq fallback failed: ${err.message}.`);
      }
    }

    const stillNeededAfterGroq = needsTranslation.filter((t) => !translationMap.get(t));
    if (stillNeededAfterGroq.length > 0) {
      const grokApiKey = process.env.GROK_API_KEY;
      if (grokApiKey) {
        try {
          console.log(`[Translate] Switching to Grok API for ${stillNeededAfterGroq.length} items.`);
          const grokResults = await translateWithGrok(stillNeededAfterGroq, grokApiKey);
          for (let i = 0; i < stillNeededAfterGroq.length; i++) {
            const trans = grokResults[i] || stillNeededAfterGroq[i];
            translationMap.set(stillNeededAfterGroq[i], trans);
            if (!hasCyrillic(trans)) cache.set(stillNeededAfterGroq[i], trans);
          }
        } catch (err) {
          console.warn(`[Translate] Grok fallback failed: ${err.message}.`);
        }
      }
    }

    // 3. FINAL FAST FALLBACK: bounded concurrency (10) with strict timeout
    const finalLeftover = needsTranslation.filter((t) => !translationMap.get(t));
    for (let i = 0; i < finalLeftover.length; i += 10) {
      const chunk = finalLeftover.slice(i, i + 10);
      await Promise.allSettled(
        chunk.map(async (text) => {
          try {
            const trans = await Promise.race([
              translateGoogle(text, { to: 'en' }),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 4000)),
            ]);
            if (trans && typeof trans === 'string' && !hasCyrillic(trans)) {
              translationMap.set(text, trans);
              cache.set(text, trans);
              return;
            }
          } catch {}
          translationMap.set(text, text);
        })
      );
    }

    for (const src of needsTranslation) {
      const val = translationMap.get(src);
      if (val && typeof val === 'string' && !hasCyrillic(val)) {
        newlyTranslatedPairs.push([src, val]);
      }
    }
    if (newlyTranslatedPairs.length > 0) {
      writeMongoTranslationCache(newlyTranslatedPairs);
    }
    saveCache();
  }

  return textsArray.map((t) => translationMap.get(t) || t);
}
