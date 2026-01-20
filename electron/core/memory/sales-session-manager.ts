import { randomUUID } from 'crypto';
import {
  loadProspectStore,
  initializeSalesSessionStores,
  saveSalesSessionStores,
  saveProspectStore,
  clearSessionState,
  getCurrentProspectId,
  getCurrentSessionNumber,
  isSalesMemoryInitialized
} from './sales-layers';

export type SessionNumber = 1 | 2 | 3;

/**
 * Generate a unique prospect ID.
 * Uses UUID for guaranteed uniqueness.
 */
export function generateProspectId(): string {
  return randomUUID();
}

/**
 * Initialize sales memory system for a prospect and session.
 * This is the main entry point for starting a sales conversation.
 *
 * Flow:
 * 1. Load L3 prospect store (if not already loaded for this prospect)
 * 2. Create L0 session history store (fresh)
 * 3. Create L2 session prospect store
 * 4. Seed L2 from L3 with relevant facts
 * 5. Mark as initialized
 */
export async function initializeSalesMemory(
  prospectId: string,
  sessionNumber: SessionNumber
): Promise<void> {
  console.log(`[Sales Session] Initializing memory: prospect=${prospectId}, session=${sessionNumber}`);

  // Load L3 prospect store (idempotent if same prospect)
  await loadProspectStore(prospectId);

  // Initialize session stores (L0, L2) and seed L2 from L3
  await initializeSalesSessionStores(prospectId, sessionNumber);

  console.log(`[Sales Session] Memory initialized successfully`);
}

/**
 * End the current sales session and save all stores.
 *
 * Flow:
 * 1. Save L0, L2 stores
 * 2. Save L3 prospect store
 * 3. Clear session state (but keep L3 loaded)
 */
export async function endSalesSession(): Promise<void> {
  if (!isSalesMemoryInitialized()) {
    console.log('[Sales Session] No active session to end');
    return;
  }

  const prospectId = getCurrentProspectId();
  const sessionNumber = getCurrentSessionNumber();

  console.log(`[Sales Session] Ending session: prospect=${prospectId}, session=${sessionNumber}`);

  // Save all stores
  await saveSalesSessionStores();
  await saveProspectStore();

  // Clear session state (L0, L2) but keep L3 loaded
  clearSessionState();

  console.log('[Sales Session] Session ended successfully');
}

/**
 * Switch to a different session number for the same prospect.
 * Saves current session before switching.
 */
export async function switchSalesSession(sessionNumber: SessionNumber): Promise<void> {
  const currentProspectId = getCurrentProspectId();

  if (!currentProspectId) {
    throw new Error('No prospect loaded. Call initializeSalesMemory first.');
  }

  const currentSession = getCurrentSessionNumber();
  if (currentSession === sessionNumber) {
    console.log(`[Sales Session] Already on session ${sessionNumber}`);
    return;
  }

  console.log(`[Sales Session] Switching from session ${currentSession} to ${sessionNumber}`);

  // Save current session stores
  await saveSalesSessionStores();

  // Initialize new session stores (L3 stays loaded)
  await initializeSalesSessionStores(currentProspectId, sessionNumber);

  console.log(`[Sales Session] Switched to session ${sessionNumber}`);
}

/**
 * Switch to a different prospect.
 * Saves current session and prospect before switching.
 */
export async function switchProspect(
  newProspectId: string,
  sessionNumber: SessionNumber = 1
): Promise<void> {
  const currentProspectId = getCurrentProspectId();

  if (currentProspectId === newProspectId) {
    console.log(`[Sales Session] Already on prospect ${newProspectId}`);
    // Still might need to switch session
    await switchSalesSession(sessionNumber);
    return;
  }

  console.log(`[Sales Session] Switching from prospect ${currentProspectId} to ${newProspectId}`);

  // End current session (saves everything)
  await endSalesSession();

  // Initialize new prospect and session
  await initializeSalesMemory(newProspectId, sessionNumber);
}

/**
 * Get current session info for debugging/display.
 */
export function getSessionInfo(): {
  prospectId: string | null;
  sessionNumber: SessionNumber | null;
  initialized: boolean;
} {
  return {
    prospectId: getCurrentProspectId(),
    sessionNumber: getCurrentSessionNumber() as SessionNumber | null,
    initialized: isSalesMemoryInitialized()
  };
}

// Re-export for convenience
export { getCurrentProspectId, getCurrentSessionNumber, isSalesMemoryInitialized };
