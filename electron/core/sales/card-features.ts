import { SpendingRange } from './types';

// ============================================================
// CARD FEATURE TYPES
// ============================================================

export interface CardBenefit {
  feature: string;
  value: string;
  numericValue?: number;
}

export interface CardFees {
  annual: number;
  waiver: {
    threshold: number;
    description: string;
  };
}

export interface CardCalculations {
  weeklySpendForWaiver: number;
  monthlySpendForWaiver: number;
  cashbackRate: number;  // 0.10 for 10%
}

export interface CardFeatures {
  name: string;
  benefits: CardBenefit[];
  fees: CardFees;
  calculations: CardCalculations;
}

// ============================================================
// HDFC SWIGGY CARD FEATURES
// ============================================================

export const SWIGGY_CARD_FEATURES: CardFeatures = {
  name: "HDFC Swiggy Credit Card",
  benefits: [
    { feature: "Cashback on Swiggy", value: "10%", numericValue: 0.10 },
    { feature: "Free delivery", value: "All orders" },
    { feature: "Signup bonus", value: "₹500", numericValue: 500 }
  ],
  fees: {
    annual: 500,
    waiver: {
      threshold: 50000,
      description: "Waived on ₹50,000 annual spend"
    }
  },
  calculations: {
    weeklySpendForWaiver: 962,    // ₹50,000 / 52 weeks (rounded)
    monthlySpendForWaiver: 4167,  // ₹50,000 / 12 months (rounded)
    cashbackRate: 0.10            // 10%
  }
};

// ============================================================
// FORMATTING UTILITIES
// ============================================================

/**
 * Format currency in Indian Rupee format with thousand separators
 * Example: 50000 → "₹50,000"
 */
export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

/**
 * Format a spending range as a string
 * Example: {min: 300, max: 400} → "₹300-₹400"
 */
export function formatRange(range: SpendingRange): string {
  if (range.min === range.max) {
    return formatINR(range.min);
  }
  return `${formatINR(range.min)}-${formatINR(range.max)}`;
}

/**
 * Format a range with its midpoint for display
 * Example: {min: 46800, max: 83200, midpoint: 63700} → "₹46,800-₹83,200 (avg ₹63,700)"
 */
export function formatRangeWithMidpoint(range: SpendingRange): string {
  if (range.min === range.max) {
    return formatINR(range.min);
  }
  return `${formatINR(range.min)}-${formatINR(range.max)} (avg ${formatINR(Math.round(range.midpoint))})`;
}

/**
 * Get the card benefit summary for a given annual spend
 */
export function getCardBenefitSummary(annualSpend: number): {
  cashback: number;
  feeWaived: boolean;
  netBenefit: number;
  signupBonus: number;
} {
  const cashbackRate = SWIGGY_CARD_FEATURES.calculations.cashbackRate;
  const annualFee = SWIGGY_CARD_FEATURES.fees.annual;
  const feeWaiverThreshold = SWIGGY_CARD_FEATURES.fees.waiver.threshold;

  const cashback = Math.round(annualSpend * cashbackRate);
  const feeWaived = annualSpend >= feeWaiverThreshold;
  const netBenefit = cashback - (feeWaived ? 0 : annualFee);
  const signupBonus = SWIGGY_CARD_FEATURES.benefits.find(b => b.feature === "Signup bonus")?.numericValue || 500;

  return {
    cashback,
    feeWaived,
    netBenefit,
    signupBonus
  };
}
