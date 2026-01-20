/**
 * Configuration for creating a FactStore instance
 */
export interface FactStoreConfig {
  /** Unique name for this store (used in logging) */
  name: string;

  /** Directory for storing the Vectra index */
  storageDir: string;

  /** OpenAI embedding model (default: 'text-embedding-3-small') */
  embeddingModel?: string;

  /** Embedding dimensions (default: 1536) */
  embeddingDimensions?: number;
}

/**
 * A fact stored in the FactStore.
 * Facts are natural language statements about the user, session, or domain.
 */
export interface Fact {
  /** Unique identifier (auto-generated UUID) */
  id: string;

  /** The fact as natural language text */
  content: string;

  /** Confidence score 0-1 (increases with reinforcement) */
  confidence: number;

  /** Creation timestamp (epoch ms) */
  createdAt: number;

  /** Last access timestamp (epoch ms) */
  lastAccessed: number;

  /** Number of times this fact was retrieved */
  accessCount: number;

  /** Optional metadata (type hints, source refs, etc.) */
  metadata?: Record<string, unknown>;

  /** Soft delete timestamp (epoch ms). undefined = active, timestamp = deleted */
  deletedAt?: number;
}

/**
 * Result of a fact query with similarity score
 */
export interface FactQueryResult extends Fact {
  /** Similarity score from vector search (0-1) */
  score: number;
}

/**
 * Statistics about a FactStore
 */
export interface FactStoreStats {
  factCount: number;
  avgConfidence: number;
  oldestFact: number;
  newestFact: number;
}

/**
 * Options for getRelevantFacts query
 */
export interface GetRelevantFactsOptions {
  /** Minimum confidence threshold (default: 0.3) */
  minConfidence?: number;
  /** Include similarity scores in output (default: false) */
  includeScores?: boolean;
}

/**
 * Timeline event for fact creation or deletion
 */
export interface FactTimelineEvent {
  timestamp: number;
  type: 'created' | 'deleted';
  factId: string;
}
