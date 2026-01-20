// Types
export * from './types';

// Card features
export {
  SWIGGY_CARD_FEATURES,
  formatINR,
  formatRange,
  formatRangeWithMidpoint,
  getCardBenefitSummary
} from './card-features';
export type { CardFeatures, CardBenefit, CardFees, CardCalculations } from './card-features';

// Fact extractor
export {
  triggerAsyncSalesFactUpdate,
  parseSpendingFrequency,
  parseMoneyAmount,
  computeDerivedFacts
} from './fact-extractor';

// Context builder
export {
  buildSalesContext,
  formatCardFeatures,
  formatComputedBenefits,
  estimateTokens
} from './context-builder';
export type { SalesContextResult, SalesContextOptions } from './context-builder';

// Inference
export {
  generateSalesResponse,
  generateOpeningGreeting,
  getSalesSystemPrompt
} from './inference';
export type { SalesInferenceResult, SalesInferenceMetrics, ConversationTurn } from './inference';
