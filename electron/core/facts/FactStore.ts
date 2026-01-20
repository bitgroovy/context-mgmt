import { randomUUID } from 'crypto';
import { LocalIndex } from 'vectra';
import {
  FactStoreConfig,
  Fact,
  FactQueryResult,
  FactStoreStats,
  GetRelevantFactsOptions,
  FactTimelineEvent
} from './types';
import { getEmbedding } from './embeddings';

export class FactStore {
  private config: Required<FactStoreConfig>;
  private index: LocalIndex;
  private facts: Map<string, Fact> = new Map();
  private isDirty: boolean = false;
  private isLoaded: boolean = false;

  constructor(config: FactStoreConfig) {
    this.config = {
      embeddingModel: 'text-embedding-3-small',
      embeddingDimensions: 1536,
      ...config
    };

    this.index = new LocalIndex(config.storageDir);
  }

  // ============================================================
  // LIFECYCLE
  // ============================================================

  /**
   * Load the fact store from disk.
   */
  async load(): Promise<void> {
    if (this.isLoaded) return;

    if (!await this.index.isIndexCreated()) {
      await this.index.createIndex();
    }

    // Load all items from Vectra index
    const items = await this.index.listItems();

    for (const item of items) {
      const itemMeta = item.metadata as Record<string, unknown>;
      let extra: Record<string, unknown> | undefined;
      try {
        extra = itemMeta.extra ? JSON.parse(itemMeta.extra as string) : undefined;
      } catch {
        extra = undefined;
      }
      // deletedAt: 0 means not deleted, any positive value is the deletion timestamp
      const deletedAtValue = itemMeta.deletedAt as number | undefined;
      const fact: Fact = {
        id: item.id,
        content: itemMeta.content as string,
        confidence: (itemMeta.confidence as number) || 0.5,
        createdAt: (itemMeta.createdAt as number) || Date.now(),
        lastAccessed: (itemMeta.lastAccessed as number) || Date.now(),
        accessCount: (itemMeta.accessCount as number) || 0,
        metadata: extra,
        deletedAt: deletedAtValue && deletedAtValue > 0 ? deletedAtValue : undefined
      };
      this.facts.set(fact.id, fact);
    }

    this.isLoaded = true;
    console.log(`[${this.config.name}] Loaded ${this.facts.size} facts`);
  }

  /**
   * Save any pending changes.
   */
  async save(): Promise<void> {
    if (!this.isDirty) return;

    // Update metadata for all facts (access counts, etc.)
    for (const fact of this.facts.values()) {
      await this.index.upsertItem({
        id: fact.id,
        vector: await getEmbedding(fact.content),
        metadata: {
          content: fact.content,
          confidence: fact.confidence,
          createdAt: fact.createdAt,
          lastAccessed: fact.lastAccessed,
          accessCount: fact.accessCount,
          deletedAt: fact.deletedAt ?? 0,  // Use 0 to indicate not deleted
          extra: JSON.stringify(fact.metadata || {})
        }
      });
    }

    this.isDirty = false;
    console.log(`[${this.config.name}] Saved ${this.facts.size} facts`);
  }

  /**
   * Clear all facts from the store.
   */
  async clear(): Promise<void> {
    await this.index.deleteIndex();
    await this.index.createIndex();
    this.facts.clear();
    console.log(`[${this.config.name}] Cleared`);
  }

  /**
   * Seed this store from another store, pulling relevant facts.
   */
  async seedFrom(source: FactStore, context: string, limit: number = 10): Promise<void> {
    const relevantFacts = await source.query(context, limit);

    for (const fact of relevantFacts) {
      // Check if we already have a similar fact
      const existing = await this.findSimilar(fact.content, 0.9);
      if (existing.length === 0) {
        await this.addFact(fact.content, {
          ...fact.metadata,
          seededFrom: source.config.name
        });
      }
    }

    console.log(`[${this.config.name}] Seeded ${relevantFacts.length} facts from ${source.config.name}`);
  }

  // ============================================================
  // CRUD OPERATIONS
  // ============================================================

  /**
   * Add a new fact to the store.
   * Automatically deduplicates near-identical facts.
   */
  async addFact(content: string, metadata?: Record<string, unknown>): Promise<Fact> {
    // Check for near-duplicate
    const similar = await this.findSimilar(content, 0.92);
    if (similar.length > 0) {
      console.log(`[${this.config.name}] Near-duplicate found, reinforcing instead`);
      return this.reinforceFact(similar[0].id);
    }

    const now = Date.now();
    const fact: Fact = {
      id: randomUUID(),
      content,
      confidence: 0.5,
      createdAt: now,
      lastAccessed: now,
      accessCount: 0,
      metadata
    };

    // Get embedding and store
    const vector = await getEmbedding(content);
    await this.index.upsertItem({
      id: fact.id,
      vector,
      metadata: {
        content: fact.content,
        confidence: fact.confidence,
        createdAt: fact.createdAt,
        lastAccessed: fact.lastAccessed,
        accessCount: fact.accessCount,
        deletedAt: 0,  // New facts are not deleted
        extra: JSON.stringify(fact.metadata || {})
      }
    });

    this.facts.set(fact.id, fact);
    console.log(`[${this.config.name}] Added fact: "${content.slice(0, 50)}..."`);

    return fact;
  }

  /**
   * Update a fact's content.
   */
  async updateFact(id: string, newContent: string): Promise<Fact> {
    const fact = this.facts.get(id);
    if (!fact) {
      throw new Error(`Fact ${id} not found`);
    }

    fact.content = newContent;
    fact.lastAccessed = Date.now();

    // Re-embed and update
    const vector = await getEmbedding(newContent);
    await this.index.upsertItem({
      id: fact.id,
      vector,
      metadata: {
        content: fact.content,
        confidence: fact.confidence,
        createdAt: fact.createdAt,
        lastAccessed: fact.lastAccessed,
        accessCount: fact.accessCount,
        deletedAt: fact.deletedAt ?? 0,  // 0 means not deleted
        extra: JSON.stringify(fact.metadata || {})
      }
    });

    return fact;
  }

  /**
   * Soft delete a fact (marks as deleted but preserves for history).
   */
  async softDeleteFact(id: string): Promise<void> {
    const fact = this.facts.get(id);
    if (!fact) return;

    // Mark as deleted instead of removing
    fact.deletedAt = Date.now();
    this.isDirty = true;

    // Update in Vectra index
    await this.index.upsertItem({
      id: fact.id,
      vector: await getEmbedding(fact.content),
      metadata: {
        content: fact.content,
        confidence: fact.confidence,
        createdAt: fact.createdAt,
        lastAccessed: fact.lastAccessed,
        accessCount: fact.accessCount,
        deletedAt: fact.deletedAt,  // This is always defined here since we just set it
        extra: JSON.stringify(fact.metadata || {})
      }
    });

    console.log(`[${this.config.name}] Soft deleted fact: ${id}`);
  }

  /**
   * Hard delete a fact from the store (removes permanently).
   */
  async removeFact(id: string): Promise<void> {
    if (!this.facts.has(id)) return;

    await this.index.deleteItem(id);
    this.facts.delete(id);
  }

  /**
   * Reinforce a fact (increase confidence, update access time).
   */
  async reinforceFact(id: string): Promise<Fact> {
    const fact = this.facts.get(id);
    if (!fact) {
      throw new Error(`Fact ${id} not found`);
    }

    fact.confidence = Math.min(1, fact.confidence + 0.1);
    fact.lastAccessed = Date.now();
    fact.accessCount++;
    this.isDirty = true;

    return fact;
  }

  /**
   * Weaken a fact (decrease confidence).
   */
  async weakenFact(id: string, amount: number = 0.15): Promise<Fact | null> {
    const fact = this.facts.get(id);
    if (!fact) {
      throw new Error(`Fact ${id} not found`);
    }

    fact.confidence = Math.max(0, fact.confidence - amount);
    this.isDirty = true;

    // Remove if confidence drops to 0
    if (fact.confidence <= 0) {
      await this.removeFact(id);
      return null;
    }

    return fact;
  }

  // ============================================================
  // QUERY METHODS
  // ============================================================

  /**
   * Query for relevant facts using semantic similarity.
   * Excludes soft-deleted facts.
   */
  async query(context: string, limit: number = 5): Promise<FactQueryResult[]> {
    if (this.facts.size === 0) {
      return [];
    }

    const vector = await getEmbedding(context);
    // queryItems signature: (vector, query, topK, filter?, isBm25?)
    // Request more than limit to account for deleted facts
    const results = await this.index.queryItems(vector, context, limit * 2);

    const facts: FactQueryResult[] = [];

    for (const result of results) {
      const fact = this.facts.get(result.item.id);
      // Skip deleted facts
      if (fact && !fact.deletedAt) {
        // Update access stats
        fact.lastAccessed = Date.now();
        fact.accessCount++;

        facts.push({
          ...fact,
          score: result.score
        });

        // Stop once we have enough active facts
        if (facts.length >= limit) break;
      }
    }

    this.isDirty = true;
    return facts;
  }

  /**
   * Find facts similar to the given content.
   * Used for deduplication. Excludes soft-deleted facts.
   */
  async findSimilar(content: string, threshold: number = 0.85): Promise<FactQueryResult[]> {
    if (this.facts.size === 0) {
      return [];
    }

    const vector = await getEmbedding(content);
    // queryItems signature: (vector, query, topK, filter?, isBm25?)
    const results = await this.index.queryItems(vector, content, 10);

    return results
      .filter((r: { score: number }) => r.score >= threshold)
      .map((r: { item: { id: string }; score: number }) => {
        const fact = this.facts.get(r.item.id);
        // Exclude deleted facts
        if (!fact || fact.deletedAt) return null;
        return { ...fact, score: r.score };
      })
      .filter((f): f is FactQueryResult => f !== null);
  }

  /**
   * Get relevant facts as formatted text, ready for LLM prompts.
   * This is the primary method for building context.
   */
  async getRelevantFacts(
    context: string,
    limit: number = 5,
    options: GetRelevantFactsOptions = {}
  ): Promise<string> {
    const { minConfidence = 0.3, includeScores = false } = options;

    const facts = await this.query(context, limit);

    // Filter by confidence
    const filtered = facts.filter(f => f.confidence >= minConfidence);

    if (filtered.length === 0) {
      return '';
    }

    // Format as bullet list
    const lines = filtered.map(f => {
      let line = `• ${f.content}`;
      if (includeScores) {
        line += ` [conf: ${f.confidence.toFixed(2)}]`;
      }
      return line;
    });

    return lines.join('\n');
  }

  // ============================================================
  // GETTERS
  // ============================================================

  /**
   * Get a fact by ID.
   */
  getFact(id: string): Fact | null {
    return this.facts.get(id) || null;
  }

  /**
   * Get all facts in the store.
   * @param includeDeleted - If true, include soft-deleted facts (default: false)
   */
  getAllFacts(includeDeleted: boolean = false): Fact[] {
    const all = Array.from(this.facts.values());
    if (includeDeleted) return all;
    return all.filter(f => !f.deletedAt);
  }

  /**
   * Get facts that existed at a specific point in time.
   * A fact "existed" if it was created before the timestamp and not yet deleted.
   * @param timestamp - Point in time (epoch ms)
   * @param includeDeleted - If true, show all facts created by this time (even if deleted before)
   */
  getFactsAtTime(timestamp: number, includeDeleted: boolean = false): Fact[] {
    return Array.from(this.facts.values()).filter(f => {
      // Fact existed at this time if created before and not yet deleted
      const existedAtTime = f.createdAt <= timestamp &&
                            (!f.deletedAt || f.deletedAt > timestamp);
      if (includeDeleted) {
        return f.createdAt <= timestamp;  // Show all facts created by this time
      }
      return existedAtTime;
    });
  }

  /**
   * Get timeline events for all facts (creation and deletion events).
   * Used by the Context Inspector for time-travel visualization.
   */
  getTimelineEvents(): FactTimelineEvent[] {
    const events: FactTimelineEvent[] = [];

    for (const fact of this.facts.values()) {
      events.push({ timestamp: fact.createdAt, type: 'created', factId: fact.id });
      if (fact.deletedAt) {
        events.push({ timestamp: fact.deletedAt, type: 'deleted', factId: fact.id });
      }
    }

    return events.sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Get statistics about the store (only counts active, non-deleted facts).
   */
  getStats(): FactStoreStats {
    // Only count non-deleted facts
    const facts = Array.from(this.facts.values()).filter(f => !f.deletedAt);

    return {
      factCount: facts.length,
      avgConfidence: facts.length > 0
        ? facts.reduce((sum, f) => sum + f.confidence, 0) / facts.length
        : 0,
      oldestFact: facts.length > 0
        ? Math.min(...facts.map(f => f.createdAt))
        : 0,
      newestFact: facts.length > 0
        ? Math.max(...facts.map(f => f.createdAt))
        : 0
    };
  }

  /**
   * Get the store name.
   */
  getName(): string {
    return this.config.name;
  }
}
