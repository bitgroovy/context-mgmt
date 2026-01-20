import {
  SalesExtractedFact,
  SalesExtractionResult,
  LLMExtractionResponse,
  SpendingPattern,
  SpendingRange,
  SalesFactType
} from './types';
import { SWIGGY_CARD_FEATURES, formatINR, formatRange } from './card-features';
import {
  getSalesProspectFacts,
  getSalesSessionProspect,
  saveProspectStore,
  saveSalesSessionStores
} from '../memory/sales-layers';
import { getSalesTranscript, SalesTranscriptTurn } from '../memory/sales-transcript';

// ============================================================
// DEBOUNCE STATE
// ============================================================

let pendingExtraction: NodeJS.Timeout | null = null;
let lastExtractionTime = 0;
const DEBOUNCE_MS = 3000; // Wait 3s after last turn before extracting

// ============================================================
// LLM EXTRACTION
// ============================================================

const SALES_EXTRACTION_PROMPT = `You are a sales intelligence extractor for a credit card sales conversation.

Analyze the conversation turn and extract SALES-RELEVANT information about the prospect.

Extract these categories:

1. DEMOGRAPHICS
   - location: City/area where they live
   - livingStatus: Family situation ("lives alone", "family of 4", "married couple")
   - workStatus: Employment type ("employed", "freelancer", "startup founder", "student")

2. SPENDING PATTERNS (Critical for sales pitch!)
   - orderFrequency: How often they order food ("3-4 times/week", "daily", "twice a week")
   - orderValueRange: Typical order amount ("₹300-400", "around ₹350", "usually ₹500")
   - otherSpending: Other relevant spending habits

3. FINANCIAL PROFILE
   - budgetConscious: Are they cost-conscious? (true/false)
   - goals: Financial goals mentioned (["saving for house", "reducing expenses"])
   - existingCards: Credit cards they already have (["HDFC Regalia", "SBI Card"])
   - satisfaction: How they feel about current cards ("happy", "frustrated with fees")

4. OBJECTIONS (Red flags for the sale)
   - Any concerns or objections raised ("too many cards", "annual fee concerns", "privacy worries")

5. CONCERNS (Different from objections - questions or hesitations)
   - Any questions or uncertainties expressed

6. ENGAGEMENT SIGNALS
   - level: Interest level ("high", "medium", "low")
   - positiveSignals: Positive reactions (["asked about benefits", "interested in cashback"])
   - buySignals: Ready to purchase? (true/false)

Rules:
- Only extract what is EXPLICITLY stated or STRONGLY implied
- Do NOT infer demographics from name/voice
- For spending, preserve the original phrasing when possible
- Use null for fields with no data (not empty strings)
- Return valid JSON only

Respond with JSON:
{
  "demographics": { "location": "...", "livingStatus": "...", "workStatus": "..." },
  "spending": { "orderFrequency": "...", "orderValueRange": "...", "otherSpending": "..." },
  "financial": { "budgetConscious": true/false, "goals": [...], "existingCards": [...], "satisfaction": "..." },
  "objections": [...],
  "concerns": [...],
  "engagement": { "level": "...", "positiveSignals": [...], "buySignals": true/false }
}`;

/**
 * Extract sales-relevant facts from a conversation turn using LLM.
 */
async function extractFactsFromTurnLLM(
  prospectUtterance: string,
  agentResponse: string,
  recentContext?: string
): Promise<LLMExtractionResponse> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.warn('[SalesFactExtractor] No API key, skipping extraction');
    return {};
  }

  const contextSection = recentContext
    ? `Recent conversation context:\n${recentContext}\n\n`
    : '';

  const userMessage = `${contextSection}Current turn:
Prospect: "${prospectUtterance}"
Agent: "${agentResponse}"

Extract any sales-relevant facts:`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SALES_EXTRACTION_PROMPT },
          { role: 'user', content: userMessage }
        ],
        temperature: 0.3
      })
    });

    if (!response.ok) {
      console.error('[SalesFactExtractor] API error:', response.status);
      return {};
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;

    if (!content) return {};

    const parsed = JSON.parse(content) as LLMExtractionResponse;
    return parsed;
  } catch (error) {
    console.error('[SalesFactExtractor] Extraction error:', error);
    return {};
  }
}

// ============================================================
// PARSING FUNCTIONS
// ============================================================

/**
 * Parse spending frequency from natural language
 * Examples: "3-4 times/week", "twice a week", "daily", "about 5 times"
 */
export function parseSpendingFrequency(text: string | undefined): SpendingRange | null {
  if (!text) return null;

  const normalized = text.toLowerCase();

  // Handle "X-Y times/week" or "X to Y times" pattern
  const rangeMatch = normalized.match(/(\d+)\s*[-to]+\s*(\d+)\s*times?/);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    return { min, max, midpoint: (min + max) / 2 };
  }

  // Handle "X times a week" pattern
  const singleMatch = normalized.match(/(\d+)\s*times?/);
  if (singleMatch) {
    const val = parseInt(singleMatch[1], 10);
    return { min: val, max: val, midpoint: val };
  }

  // Handle word-based frequencies
  const wordFreq: Record<string, number> = {
    'daily': 7,
    'everyday': 7,
    'every day': 7,
    'twice': 2,
    'once': 1,
    'thrice': 3
  };

  for (const [word, val] of Object.entries(wordFreq)) {
    if (normalized.includes(word)) {
      return { min: val, max: val, midpoint: val };
    }
  }

  return null;
}

/**
 * Parse money amount from natural language
 * Examples: "₹300-400", "around ₹350", "usually 500 rupees"
 */
export function parseMoneyAmount(text: string | undefined): SpendingRange | null {
  if (!text) return null;

  // Remove currency symbols and normalize
  const normalized = text.replace(/[₹Rs.]/gi, '').replace(/,/g, '').trim();

  // Handle range: "300-400", "300 to 400"
  const rangeMatch = normalized.match(/(\d+)\s*[-to]+\s*(\d+)/);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    return { min, max, midpoint: (min + max) / 2 };
  }

  // Handle single value: "around 350", "usually 500"
  const singleMatch = normalized.match(/(\d+)/);
  if (singleMatch) {
    const val = parseInt(singleMatch[1], 10);
    // Add 10% variance for "around" or "about"
    if (text.match(/around|about|usually|typically|roughly/i)) {
      const variance = Math.round(val * 0.1);
      return { min: val - variance, max: val + variance, midpoint: val };
    }
    return { min: val, max: val, midpoint: val };
  }

  return null;
}

// ============================================================
// DERIVED FACT COMPUTATION
// ============================================================

/**
 * Compute derived spending facts from raw extraction.
 * This is the core "storage-time intelligence" function.
 */
export function computeDerivedFacts(
  rawExtraction: LLMExtractionResponse
): { pattern: SpendingPattern | null; facts: SalesExtractedFact[] } {
  const facts: SalesExtractedFact[] = [];

  if (!rawExtraction.spending) {
    return { pattern: null, facts };
  }

  const { orderFrequency, orderValueRange } = rawExtraction.spending;

  // Parse frequency and value
  const ordersPerWeek = parseSpendingFrequency(orderFrequency);
  const averageOrderValue = parseMoneyAmount(orderValueRange);

  // Need both to compute derived facts
  if (!ordersPerWeek || !averageOrderValue) {
    // Still store raw facts if we have them
    if (orderFrequency) {
      facts.push({
        type: 'spending_pattern',
        content: `Prospect orders food ${orderFrequency}`,
        rawValue: orderFrequency
      });
    }
    if (orderValueRange) {
      facts.push({
        type: 'spending_pattern',
        content: `Typical order value: ${orderValueRange}`,
        rawValue: orderValueRange
      });
    }
    return { pattern: null, facts };
  }

  // Compute weekly spend
  const weeklySpend: SpendingRange = {
    min: Math.round(ordersPerWeek.min * averageOrderValue.min),
    max: Math.round(ordersPerWeek.max * averageOrderValue.max),
    midpoint: Math.round(ordersPerWeek.midpoint * averageOrderValue.midpoint)
  };

  // Compute monthly spend (4.33 weeks/month)
  const monthlySpend: SpendingRange = {
    min: Math.round(weeklySpend.min * 4.33),
    max: Math.round(weeklySpend.max * 4.33),
    midpoint: Math.round(weeklySpend.midpoint * 4.33)
  };

  // Compute annual spend
  const annualSpend: SpendingRange = {
    min: Math.round(weeklySpend.min * 52),
    max: Math.round(weeklySpend.max * 52),
    midpoint: Math.round(weeklySpend.midpoint * 52)
  };

  // Compute potential cashback (10%)
  const cashbackRate = SWIGGY_CARD_FEATURES.calculations.cashbackRate;
  const potentialCashback: SpendingRange = {
    min: Math.round(annualSpend.min * cashbackRate),
    max: Math.round(annualSpend.max * cashbackRate),
    midpoint: Math.round(annualSpend.midpoint * cashbackRate)
  };

  // Check fee waiver eligibility (use midpoint for reasonable assessment)
  const feeWaiverThreshold = SWIGGY_CARD_FEATURES.fees.waiver.threshold;
  const feeWaiverEligible = annualSpend.midpoint >= feeWaiverThreshold;

  // Compute net benefit (considering fee waiver)
  const annualFee = SWIGGY_CARD_FEATURES.fees.annual;
  const feeDeduction = feeWaiverEligible ? 0 : annualFee;
  const netAnnualBenefit: SpendingRange = {
    min: potentialCashback.min - feeDeduction,
    max: potentialCashback.max - feeDeduction,
    midpoint: potentialCashback.midpoint - feeDeduction
  };

  const pattern: SpendingPattern = {
    orderFrequency,
    ordersPerWeek,
    averageOrderValue,
    weeklySpend,
    monthlySpend,
    annualSpend,
    potentialCashback,
    feeWaiverEligible,
    netAnnualBenefit
  };

  // Generate derived fact strings for storage
  facts.push({
    type: 'spending_pattern',
    content: `Prospect orders Swiggy ${orderFrequency}`,
    rawValue: orderFrequency
  });

  facts.push({
    type: 'spending_pattern',
    content: `Average order value: ${formatRange(averageOrderValue)}`,
    computedFrom: 'orderValueRange'
  });

  facts.push({
    type: 'spending_pattern',
    content: `Weekly Swiggy spend: ${formatRange(weeklySpend)}`,
    computedFrom: 'ordersPerWeek × averageOrderValue'
  });

  facts.push({
    type: 'spending_pattern',
    content: `Monthly Swiggy spend: ${formatRange(monthlySpend)}`,
    computedFrom: 'weeklySpend × 4.33'
  });

  facts.push({
    type: 'spending_pattern',
    content: `Annual Swiggy spend: ${formatRange(annualSpend)}`,
    computedFrom: 'weeklySpend × 52'
  });

  facts.push({
    type: 'spending_pattern',
    content: `Potential 10% cashback: ${formatRange(potentialCashback)} annually`,
    computedFrom: 'annualSpend × 0.10'
  });

  if (feeWaiverEligible) {
    facts.push({
      type: 'spending_pattern',
      content: `Exceeds ${formatINR(feeWaiverThreshold)} fee waiver threshold - annual fee will be waived`,
      computedFrom: 'annualSpend comparison'
    });
  } else {
    facts.push({
      type: 'spending_pattern',
      content: `Below ${formatINR(feeWaiverThreshold)} fee waiver threshold - ${formatINR(annualFee)} annual fee applies`,
      computedFrom: 'annualSpend comparison'
    });
  }

  facts.push({
    type: 'spending_pattern',
    content: `Net annual benefit: ${formatRange(netAnnualBenefit)} (cashback${feeWaiverEligible ? ', fee waived' : ` - ${formatINR(annualFee)} fee`})`,
    computedFrom: 'cashback - fee'
  });

  return { pattern, facts };
}

// ============================================================
// RAW FACT EXTRACTION
// ============================================================

/**
 * Build extraction result with raw facts from LLM response
 */
function buildExtractionResult(rawExtraction: LLMExtractionResponse): SalesExtractionResult {
  const result: SalesExtractionResult = {
    rawFacts: [],
    derivedFacts: [],
    categories: {}
  };

  // Demographics
  if (rawExtraction.demographics) {
    const { location, livingStatus, workStatus } = rawExtraction.demographics;
    if (location) {
      result.rawFacts.push({
        type: 'demographic',
        content: `Prospect is located in ${location}`,
        category: 'location',
        rawValue: location
      });
      result.categories.location = location;
    }
    if (livingStatus) {
      result.rawFacts.push({
        type: 'demographic',
        content: `Prospect ${livingStatus}`,
        category: 'livingStatus',
        rawValue: livingStatus
      });
      result.categories.livingStatus = livingStatus;
    }
    if (workStatus) {
      result.rawFacts.push({
        type: 'demographic',
        content: `Prospect is ${workStatus}`,
        category: 'workStatus',
        rawValue: workStatus
      });
      result.categories.workStatus = workStatus;
    }
  }

  // Financial profile
  if (rawExtraction.financial) {
    const { budgetConscious, goals, existingCards, satisfaction } = rawExtraction.financial;
    if (budgetConscious !== undefined) {
      result.rawFacts.push({
        type: 'financial_profile',
        content: budgetConscious ? 'Prospect is budget-conscious' : 'Prospect is not particularly budget-conscious',
        category: 'budgetConscious',
        rawValue: budgetConscious
      });
      result.categories.budgetConscious = budgetConscious;
    }
    if (goals && goals.length > 0) {
      result.rawFacts.push({
        type: 'financial_profile',
        content: `Prospect's financial goals: ${goals.join(', ')}`,
        category: 'financialGoals',
        rawValue: goals.join(', ')
      });
      result.categories.financialGoals = goals;
    }
    if (existingCards && existingCards.length > 0) {
      result.rawFacts.push({
        type: 'financial_profile',
        content: `Prospect has existing cards: ${existingCards.join(', ')}`,
        category: 'existingCards',
        rawValue: existingCards.join(', ')
      });
      result.categories.existingCards = existingCards;
    }
    if (satisfaction) {
      result.rawFacts.push({
        type: 'financial_profile',
        content: `Prospect's card satisfaction: ${satisfaction}`,
        category: 'cardSatisfaction',
        rawValue: satisfaction
      });
      result.categories.cardSatisfaction = satisfaction;
    }
  }

  // Objections
  if (rawExtraction.objections && rawExtraction.objections.length > 0) {
    for (const objection of rawExtraction.objections) {
      result.rawFacts.push({
        type: 'objection',
        content: `Prospect objection: ${objection}`,
        category: 'objections',
        rawValue: objection
      });
    }
    result.categories.objections = rawExtraction.objections;
  }

  // Concerns
  if (rawExtraction.concerns && rawExtraction.concerns.length > 0) {
    for (const concern of rawExtraction.concerns) {
      result.rawFacts.push({
        type: 'objection', // Using same type for concerns
        content: `Prospect concern: ${concern}`,
        category: 'concerns',
        rawValue: concern
      });
    }
    result.categories.concerns = rawExtraction.concerns;
  }

  // Engagement
  if (rawExtraction.engagement) {
    const { level, positiveSignals, buySignals } = rawExtraction.engagement;
    if (level) {
      result.rawFacts.push({
        type: 'engagement',
        content: `Prospect interest level: ${level}`,
        category: 'interestLevel',
        rawValue: level
      });
      result.categories.interestLevel = level;
    }
    if (positiveSignals && positiveSignals.length > 0) {
      result.rawFacts.push({
        type: 'engagement',
        content: `Positive signals: ${positiveSignals.join(', ')}`,
        category: 'positiveSignals',
        rawValue: positiveSignals.join(', ')
      });
      result.categories.positiveSignals = positiveSignals;
    }
    if (buySignals) {
      result.rawFacts.push({
        type: 'engagement',
        content: 'Prospect shows buying intent',
        category: 'readyToBuy',
        rawValue: true
      });
      result.categories.readyToBuy = true;
    }
  }

  return result;
}

// ============================================================
// STORAGE
// ============================================================

/**
 * Store extracted sales facts in L3 prospect store AND propagate to L2 session store.
 * This ensures facts extracted mid-session are available for context building.
 */
async function storeSalesFacts(
  facts: SalesExtractedFact[],
  prospectId: string
): Promise<void> {
  if (facts.length === 0) return;

  const l3Store = getSalesProspectFacts();
  const l2Store = getSalesSessionProspect();

  if (!l3Store) {
    console.warn('[SalesFactExtractor] No prospect store available');
    return;
  }

  const metadata = {
    extractedAt: Date.now(),
    source: 'conversation',
    prospectId
  };

  for (const fact of facts) {
    try {
      const factMetadata = {
        ...metadata,
        type: fact.type,
        category: fact.category,
        rawValue: fact.rawValue,
        computedFrom: fact.computedFrom
      };

      // Store in L3 (permanent prospect model)
      await l3Store.addFact(fact.content, factMetadata);

      // Also propagate to L2 (session store) so it's immediately available
      // for context building in the current session
      if (l2Store) {
        await l2Store.addFact(fact.content, factMetadata);
      }

      console.log(`[SalesFactExtractor] Stored in L3${l2Store ? '+L2' : ''}: "${fact.content.slice(0, 60)}..."`);
    } catch (error) {
      console.error('[SalesFactExtractor] Failed to store fact:', error);
    }
  }

  // Save both stores
  await saveProspectStore();
  if (l2Store) {
    await saveSalesSessionStores();
  }
}

// ============================================================
// CONTEXT BUILDING
// ============================================================

/**
 * Build recent conversation context from transcript.
 * Default limit increased to 10 to support multi-turn conversations.
 */
function buildRecentContext(transcript: SalesTranscriptTurn[], limit: number = 10): string {
  const recent = transcript.slice(-limit);
  return recent.map(t =>
    `Prospect: ${t.prospect.utterance}\nAgent: ${t.agent.response}`
  ).join('\n\n');
}

// ============================================================
// MAIN ENTRY POINT
// ============================================================

/**
 * Main async update flow - called after each conversation turn.
 * Implements debouncing to avoid extraction on every rapid utterance.
 */
export function triggerAsyncSalesFactUpdate(
  prospectUtterance: string,
  agentResponse: string,
  prospectId: string,
  sessionNumber: 1 | 2 | 3
): void {
  // Clear any pending extraction
  if (pendingExtraction) {
    clearTimeout(pendingExtraction);
  }

  // Schedule extraction with debounce
  pendingExtraction = setTimeout(async () => {
    const now = Date.now();

    // Additional rate limiting
    if (now - lastExtractionTime < DEBOUNCE_MS) {
      return;
    }
    lastExtractionTime = now;

    try {
      console.log('[SalesFactExtractor] Starting async extraction...');

      // Get recent transcript for context (uses default limit of 10 turns)
      const transcript = await getSalesTranscript(prospectId, sessionNumber);
      const recentContext = buildRecentContext(transcript);

      // Extract facts using LLM
      const rawExtraction = await extractFactsFromTurnLLM(
        prospectUtterance,
        agentResponse,
        recentContext
      );

      // Build extraction result with raw facts
      const result = buildExtractionResult(rawExtraction);

      // Compute derived spending facts
      const { pattern, facts: derivedFacts } = computeDerivedFacts(rawExtraction);
      result.derivedFacts = derivedFacts;
      if (pattern) {
        result.categories.spendingPattern = pattern;
      }

      // Combine all facts
      const allFacts = [...result.rawFacts, ...result.derivedFacts];

      if (allFacts.length > 0) {
        console.log(`[SalesFactExtractor] Extracted ${allFacts.length} facts (${result.rawFacts.length} raw, ${result.derivedFacts.length} derived)`);

        // Store facts in L3
        await storeSalesFacts(allFacts, prospectId);
      } else {
        console.log('[SalesFactExtractor] No facts extracted from this turn');
      }
    } catch (error) {
      console.error('[SalesFactExtractor] Async update error:', error);
    }
  }, DEBOUNCE_MS);
}
