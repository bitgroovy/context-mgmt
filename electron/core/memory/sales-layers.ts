import { FactStore } from '../facts';
import {
  getL3ProspectModelPath,
  getL2SessionProspectPath,
  getL0SessionHistoryPath
} from '../../config/sales-storage';

// L3: Prospect model store (singleton per prospect)
let _prospectFacts: FactStore | null = null;
let _currentProspectId: string | null = null;

// L2 + L0: Session-scoped stores
let _sessionProspect: FactStore | null = null;   // L2
let _sessionHistory: FactStore | null = null;    // L0
let _currentSessionNumber: 1 | 2 | 3 | null = null;

let _initialized = false;

// ============================================================
// GETTERS
// ============================================================

export function getSalesProspectFacts(): FactStore | null {
  return _prospectFacts;
}

export function getSalesSessionProspect(): FactStore | null {
  return _sessionProspect;
}

export function getSalesSessionHistory(): FactStore | null {
  return _sessionHistory;
}

export function getCurrentProspectId(): string | null {
  return _currentProspectId;
}

export function getCurrentSessionNumber(): 1 | 2 | 3 | null {
  return _currentSessionNumber;
}

export function isSalesMemoryInitialized(): boolean {
  return _initialized;
}

// ============================================================
// L3 PROSPECT STORE MANAGEMENT
// ============================================================

/**
 * Load or create L3 prospect store for a given prospect ID.
 * If the same prospect is already loaded, does nothing.
 */
export async function loadProspectStore(prospectId: string): Promise<void> {
  // If same prospect is already loaded, skip
  if (_currentProspectId === prospectId && _prospectFacts !== null) {
    console.log(`[Sales Memory] L3 prospect store already loaded for: ${prospectId}`);
    return;
  }

  // If different prospect is loaded, save and clear first
  if (_prospectFacts !== null && _currentProspectId !== prospectId) {
    await saveProspectStore();
    _prospectFacts = null;
    _currentProspectId = null;
  }

  // Load or create the L3 store for this prospect
  const storePath = getL3ProspectModelPath(prospectId);
  _prospectFacts = new FactStore({
    name: `L3_prospect_${prospectId}`,
    storageDir: storePath
  });
  await _prospectFacts.load();
  _currentProspectId = prospectId;

  console.log(`[Sales Memory] L3 prospect store loaded: ${prospectId}`);
}

/**
 * Save L3 prospect store to disk.
 */
export async function saveProspectStore(): Promise<void> {
  if (_prospectFacts) {
    await _prospectFacts.save();
    console.log(`[Sales Memory] L3 prospect store saved: ${_currentProspectId}`);
  }
}

// ============================================================
// SESSION STORES MANAGEMENT
// ============================================================

/**
 * Initialize L0 and L2 session stores for a given prospect and session number.
 * L2 is seeded from L3 with relevant prospect facts.
 */
export async function initializeSalesSessionStores(
  prospectId: string,
  sessionNumber: 1 | 2 | 3
): Promise<void> {
  // Ensure L3 is loaded for this prospect
  await loadProspectStore(prospectId);

  // Save any existing session stores first
  await saveSalesSessionStores();

  // Create L0: Fresh session history
  const l0Path = getL0SessionHistoryPath(prospectId, sessionNumber);
  _sessionHistory = new FactStore({
    name: `L0_session_${prospectId}_${sessionNumber}`,
    storageDir: l0Path
  });
  await _sessionHistory.load();

  // Create L2: Session prospect facts (seeded from L3)
  const l2Path = getL2SessionProspectPath(prospectId, sessionNumber);
  _sessionProspect = new FactStore({
    name: `L2_session_prospect_${prospectId}_${sessionNumber}`,
    storageDir: l2Path
  });
  await _sessionProspect.load();

  // Seed L2 from L3 with relevant prospect context
  if (_prospectFacts) {
    await _sessionProspect.seedFrom(_prospectFacts, 'sales context', 20);
  }

  _currentSessionNumber = sessionNumber;
  _initialized = true;

  console.log(`[Sales Memory] Session stores initialized: prospect=${prospectId}, session=${sessionNumber}`);
}

/**
 * Save L0 and L2 session stores to disk.
 */
export async function saveSalesSessionStores(): Promise<void> {
  if (_sessionHistory) {
    await _sessionHistory.save();
  }
  if (_sessionProspect) {
    await _sessionProspect.save();
  }
  if (_currentSessionNumber !== null) {
    console.log(`[Sales Memory] Session stores saved for session ${_currentSessionNumber}`);
  }
}

/**
 * Clear all session state (for clean shutdown or prospect switch).
 */
export function clearSessionState(): void {
  _sessionHistory = null;
  _sessionProspect = null;
  _currentSessionNumber = null;
  _initialized = false;
  console.log('[Sales Memory] Session state cleared');
}

/**
 * Clear all state including L3 (for complete reset).
 */
export function clearAllState(): void {
  clearSessionState();
  _prospectFacts = null;
  _currentProspectId = null;
  console.log('[Sales Memory] All state cleared');
}
