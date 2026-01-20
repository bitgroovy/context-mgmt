import OpenAI from 'openai';

// Lazy-load OpenAI client to allow dotenv to load first
let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI();
  }
  return openaiClient;
}

// Simple LRU cache to avoid re-embedding identical content
const cache = new Map<string, number[]>();
const MAX_CACHE_SIZE = 500;

/**
 * Get embedding for a single text string.
 */
export async function getEmbedding(text: string): Promise<number[]> {
  // Check cache using first 200 chars as key
  const cacheKey = text.slice(0, 200);
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey)!;
  }

  const openai = getOpenAI();
  const response = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: text,
    dimensions: 1536
  });

  const vector = response.data[0].embedding;

  // Cache with LRU eviction
  if (cache.size >= MAX_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    if (firstKey) {
      cache.delete(firstKey);
    }
  }
  cache.set(cacheKey, vector);

  return vector;
}

/**
 * Get embeddings for multiple texts in a batch.
 * More efficient than calling getEmbedding multiple times.
 */
export async function getEmbeddings(texts: string[]): Promise<number[][]> {
  const uncached: { index: number; text: string }[] = [];
  const results: number[][] = new Array(texts.length);

  // Check cache for all texts
  texts.forEach((text, index) => {
    const cacheKey = text.slice(0, 200);
    if (cache.has(cacheKey)) {
      results[index] = cache.get(cacheKey)!;
    } else {
      uncached.push({ index, text });
    }
  });

  // Batch embed uncached texts
  if (uncached.length > 0) {
    const openai = getOpenAI();
    const response = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: uncached.map(u => u.text),
      dimensions: 1536
    });

    uncached.forEach((item, i) => {
      const vector = response.data[i].embedding;
      results[item.index] = vector;

      // Cache the result
      const cacheKey = item.text.slice(0, 200);
      if (cache.size >= MAX_CACHE_SIZE) {
        const firstKey = cache.keys().next().value;
        if (firstKey) {
          cache.delete(firstKey);
        }
      }
      cache.set(cacheKey, vector);
    });
  }

  return results;
}

/**
 * Clear the embedding cache.
 */
export function clearEmbeddingCache(): void {
  cache.clear();
}
