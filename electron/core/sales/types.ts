// ============================================================
// SPENDING PATTERN TYPES
// ============================================================

export interface SpendingRange {
  min: number;
  max: number;
  midpoint: number;
}

export interface SpendingPattern {
  orderFrequency?: string;           // Raw: "3-4 times/week"
  ordersPerWeek?: SpendingRange;     // Parsed: { min: 3, max: 4, midpoint: 3.5 }
  averageOrderValue?: SpendingRange; // Parsed: { min: 300, max: 400, midpoint: 350 }
  weeklySpend?: SpendingRange;       // Computed
  monthlySpend?: SpendingRange;      // Computed
  annualSpend?: SpendingRange;       // Computed
  potentialCashback?: SpendingRange; // 10% of annual
  feeWaiverEligible?: boolean;       // annualSpend > 50000
  netAnnualBenefit?: SpendingRange;  // cashback - fee (if applicable)
}

// ============================================================
// EXTRACTED FACT CATEGORIES
// ============================================================

export interface SalesFactCategories {
  // Demographics
  location?: string;
  livingStatus?: string;    // "lives alone", "family of 4"
  workStatus?: string;      // "employed", "freelancer", "founder"

  // Spending patterns (raw and computed)
  spendingPattern?: SpendingPattern;

  // Financial Profile
  budgetConscious?: boolean;
  financialGoals?: string[];
  existingCards?: string[];
  cardSatisfaction?: string;

  // Objection Signals
  objections?: string[];     // "too many cards", "worried about fees"
  concerns?: string[];

  // Engagement Signals
  interestLevel?: 'high' | 'medium' | 'low';
  readyToBuy?: boolean;
  positiveSignals?: string[];
}

// ============================================================
// EXTRACTION TYPES
// ============================================================

export type SalesFactType =
  | 'demographic'
  | 'spending_pattern'
  | 'financial_profile'
  | 'objection'
  | 'engagement';

export interface SalesExtractedFact {
  type: SalesFactType;
  content: string;
  category?: keyof SalesFactCategories;
  rawValue?: string | number | boolean;
  computedFrom?: string;   // For derived facts, e.g., "ordersPerWeek * averageOrderValue"
  confidence?: number;
}

export interface SalesExtractionResult {
  rawFacts: SalesExtractedFact[];
  derivedFacts: SalesExtractedFact[];
  categories: Partial<SalesFactCategories>;
}

// ============================================================
// LLM EXTRACTION RESPONSE
// ============================================================

export interface LLMDemographics {
  location?: string;
  livingStatus?: string;
  workStatus?: string;
}

export interface LLMSpending {
  orderFrequency?: string;        // "3-4 times/week", "daily", "twice a week"
  orderValueRange?: string;       // "₹300-400", "around ₹350"
  otherSpending?: string;         // Any other spending patterns mentioned
}

export interface LLMFinancial {
  budgetConscious?: boolean;
  goals?: string[];
  existingCards?: string[];
  satisfaction?: string;
}

export interface LLMEngagement {
  level?: 'high' | 'medium' | 'low';
  positiveSignals?: string[];
  buySignals?: boolean;
}

export interface LLMExtractionResponse {
  demographics?: LLMDemographics;
  spending?: LLMSpending;
  financial?: LLMFinancial;
  objections?: string[];
  concerns?: string[];
  engagement?: LLMEngagement;
}
