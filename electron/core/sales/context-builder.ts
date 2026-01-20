import {
  getSalesSessionProspect,
  getSalesSessionHistory
} from '../memory/sales-layers';
import {
  SWIGGY_CARD_FEATURES,
  formatINR,
  getCardBenefitSummary
} from './card-features';
import { SpendingRange } from './types';

// ============================================================
// TYPES
// ============================================================

export interface SalesContextOptions {
  prospectLimit?: number;       // Override default fact limit
  historyLimit?: number;        // Override history limit
  includeGuidelines?: boolean;  // Include session-specific guidelines
}

export interface SalesContextResult {
  prospectFacts: string;      // From L2 session prospect
  recentHistory: string;      // From L0 session history
  cardFeatures: string;       // Static card info (always included)
  computedBenefits: string;   // Pre-calculated benefits summary
  objections: string;         // Any objections raised (for Session 3)
  combined: string;           // Full formatted context for LLM
  factsRetrieved: number;     // Count for metrics
  estimatedTokens: number;    // Rough token estimate
}

// ============================================================
// SESSION CONFIGURATION
// ============================================================

const SESSION_LIMITS = {
  1: { prospect: 5, history: 10, objections: 0 },   // Discovery: allow some prospect facts + full history
  2: { prospect: 10, history: 12, objections: 0 },  // Pitch: spending + profile facts + full history
  3: { prospect: 12, history: 12, objections: 5 }   // Objection: full context + full history
};

// ============================================================
// GUIDELINES CONSTANTS
// ============================================================

const DISCOVERY_GUIDELINES = `DISCOVERY GOALS:
Learn about the prospect's Swiggy usage, food ordering habits, and financial situation.
Ask about: location, work, food ordering frequency, typical order value, existing cards.
Keep it conversational - don't interrogate.`;

const PITCH_GUIDELINES = `PITCH GUIDELINES:
Use the prospect's actual numbers naturally in conversation.
DON'T say "You mentioned..." or "Based on what you told me..."
DO say things like "With your 3-4 orders per week, that's ₹6,370 back annually."
Connect benefits to their specific situation.`;

const OBJECTION_GUIDELINES = `OBJECTION HANDLING GUIDELINES:
Address concerns with integrated understanding, not rehearsed rebuttals.
Connect your response to their specific situation and spending patterns.
Example: "The ₹500 fee concern makes sense, but at your spending level it's automatically waived."`;

// ============================================================
// HELPER FUNCTIONS
// ============================================================

/**
 * Format static card features for context
 */
export function formatCardFeatures(): string {
  const card = SWIGGY_CARD_FEATURES;
  const lines = [
    card.name,
    ...card.benefits.map(b => `• ${b.feature}: ${b.value}`),
    `• Annual fee: ${formatINR(card.fees.annual)} (${card.fees.waiver.description})`
  ];
  return lines.join('\n');
}

/**
 * Parse annual spend range from stored fact text
 * E.g., "Annual Swiggy spend: ₹46,800-₹83,200" → {min: 46800, max: 83200, midpoint: 65000}
 */
function extractSpendingFromFact(factContent: string): SpendingRange | null {
  // Match patterns like "₹46,800-₹83,200" or "₹50,000"
  const rangeMatch = factContent.match(/₹([\d,]+)\s*-\s*₹([\d,]+)/);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1].replace(/,/g, ''), 10);
    const max = parseInt(rangeMatch[2].replace(/,/g, ''), 10);
    return { min, max, midpoint: (min + max) / 2 };
  }

  // Single value
  const singleMatch = factContent.match(/₹([\d,]+)/);
  if (singleMatch) {
    const val = parseInt(singleMatch[1].replace(/,/g, ''), 10);
    return { min: val, max: val, midpoint: val };
  }

  return null;
}

/**
 * Format computed benefits based on annual spend
 */
export function formatComputedBenefits(annualSpendRange: SpendingRange | null): string {
  if (!annualSpendRange) return '';

  const summary = getCardBenefitSummary(annualSpendRange.midpoint);

  const lines = [
    `Based on estimated annual spend of ${formatINR(Math.round(annualSpendRange.midpoint))}:`,
    `• Annual cashback: ${formatINR(summary.cashback)}`,
    `• Fee waiver: ${summary.feeWaived ? 'Eligible (exceeds ₹50,000 threshold)' : 'Not eligible - ₹500 annual fee applies'}`,
    `• Net annual benefit: ${formatINR(summary.netBenefit)}${summary.feeWaived ? '' : ' (after fee)'}`,
    `• Plus ₹${summary.signupBonus} signup bonus`
  ];
  return lines.join('\n');
}

/**
 * Extract annual spend range from stored facts and format benefits
 */
async function getProspectComputedBenefits(): Promise<string> {
  const store = getSalesSessionProspect();
  if (!store) return '';

  // Query for annual spend fact
  const spendFacts = await store.query('annual Swiggy spend', 2);
  if (spendFacts.length === 0) return '';

  // Parse spending range from fact content
  const annualSpendRange = extractSpendingFromFact(spendFacts[0].content);
  if (!annualSpendRange) return '';

  return formatComputedBenefits(annualSpendRange);
}

/**
 * Estimate token count (rough approximation)
 * ~4 characters per token for English text
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Count bullet points/facts in a facts string
 */
function countFacts(factsString: string): number {
  if (!factsString.trim()) return 0;
  // Count bullet points or lines
  const bulletCount = (factsString.match(/^[•\-\*]/gm) || []).length;
  if (bulletCount > 0) return bulletCount;
  return factsString.split('\n').filter(l => l.trim()).length;
}

// ============================================================
// CONTEXT ASSEMBLY
// ============================================================

interface AssemblyParams {
  sessionNumber: 1 | 2 | 3;
  cardFeatures: string;
  prospectFacts: string;
  computedBenefits: string;
  objections: string;
  recentHistory: string;
  includeGuidelines: boolean;
}

/**
 * Assemble all context sections into a single formatted string
 */
function assembleSalesContext(params: AssemblyParams): string {
  const sections: string[] = [];

  // Card features (always included)
  sections.push(`CARD INFORMATION:\n${params.cardFeatures}`);

  // Session 1: Discovery goals
  if (params.sessionNumber === 1) {
    if (params.includeGuidelines) {
      sections.push(DISCOVERY_GUIDELINES);
    }
  }

  // Session 2+: Prospect profile
  if (params.sessionNumber >= 2 && params.prospectFacts.trim()) {
    sections.push(`PROSPECT PROFILE:\n${params.prospectFacts}`);
  }

  // Session 2+: Computed benefits
  if (params.sessionNumber >= 2 && params.computedBenefits.trim()) {
    sections.push(`PERSONALIZED BENEFITS:\n${params.computedBenefits}`);
  }

  // Session 3: Objections
  if (params.sessionNumber === 3 && params.objections.trim()) {
    sections.push(`OBJECTIONS RAISED:\n${params.objections}`);
  }

  // Recent conversation history
  if (params.recentHistory.trim()) {
    sections.push(`RECENT CONVERSATION:\n${params.recentHistory}`);
  }

  // Session-specific guidelines (for Session 2+)
  if (params.includeGuidelines && params.sessionNumber >= 2) {
    sections.push(params.sessionNumber === 2 ? PITCH_GUIDELINES : OBJECTION_GUIDELINES);
  }

  return sections.join('\n\n');
}

// ============================================================
// MAIN ENTRY POINT
// ============================================================

/**
 * Build context for sales LLM inference based on session type.
 *
 * Session 1 (Discovery): Card features only - minimal context for new prospect
 * Session 2 (Pitch): Prospect facts + computed benefits for tailored pitch
 * Session 3 (Objection): Full context + objection history for handling concerns
 */
export async function buildSalesContext(
  utterance: string,
  sessionNumber: 1 | 2 | 3,
  options?: SalesContextOptions
): Promise<SalesContextResult> {
  const limits = SESSION_LIMITS[sessionNumber];
  const prospectLimit = options?.prospectLimit ?? limits.prospect;
  const historyLimit = options?.historyLimit ?? limits.history;
  const includeGuidelines = options?.includeGuidelines ?? true;

  // 1. Always format card features
  const cardFeatures = formatCardFeatures();

  // 2. Initialize results
  let prospectFacts = '';
  let recentHistory = '';
  let objections = '';
  let computedBenefits = '';

  // 3. Query memory layers (only for Session 2+)
  if (sessionNumber > 1) {
    const sessionProspect = getSalesSessionProspect();
    const sessionHistory = getSalesSessionHistory();

    // Query in parallel for performance
    const queries: Promise<string>[] = [
      prospectLimit > 0 && sessionProspect
        ? sessionProspect.getRelevantFacts(utterance, prospectLimit)
        : Promise.resolve(''),
      historyLimit > 0 && sessionHistory
        ? sessionHistory.getRelevantFacts(utterance, historyLimit)
        : Promise.resolve(''),
      sessionNumber === 3 && limits.objections > 0 && sessionProspect
        ? sessionProspect.getRelevantFacts('objection concern worried fee problem', limits.objections)
        : Promise.resolve('')
    ];

    const [prospectResult, historyResult, objectionResult] = await Promise.all(queries);

    prospectFacts = prospectResult || '';
    recentHistory = historyResult || '';
    objections = objectionResult || '';

    // 4. Get computed benefits (if we have spending data)
    computedBenefits = await getProspectComputedBenefits();
  }

  // 5. Assemble combined context
  const combined = assembleSalesContext({
    sessionNumber,
    cardFeatures,
    prospectFacts,
    computedBenefits,
    objections,
    recentHistory,
    includeGuidelines
  });

  // 6. Count facts and estimate tokens
  const factsRetrieved = countFacts(prospectFacts) + countFacts(recentHistory);
  const estimatedTokens = estimateTokens(combined);

  console.log(`[SalesContext] Session ${sessionNumber}: ${factsRetrieved} facts, ~${estimatedTokens} tokens`);

  return {
    prospectFacts,
    recentHistory,
    cardFeatures,
    computedBenefits,
    objections,
    combined,
    factsRetrieved,
    estimatedTokens
  };
}
