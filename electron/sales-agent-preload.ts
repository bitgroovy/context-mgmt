import { contextBridge, ipcRenderer } from 'electron';

/**
 * Sales Agent preload script.
 * Exposes a safe API to the renderer process via contextBridge.
 *
 * Phase 1: Minimal API for testing IPC communication.
 * Phase 2: Memory and session management APIs.
 * Phase 6: Voice processing pipeline.
 */
contextBridge.exposeInMainWorld('salesAgent', {
  // Basic ping for testing IPC
  ping: () => ipcRenderer.invoke('sales:ping'),

  // App info
  getAppInfo: () => ipcRenderer.invoke('sales:appInfo'),

  // Platform info (available synchronously in preload)
  getPlatformInfo: () => ({
    platform: process.platform,
    electronVersion: process.versions.electron
  }),

  // ============================================================
  // SESSION MANAGEMENT (Phase 2)
  // ============================================================

  // Initialize a session for a prospect
  initSession: (prospectId: string, sessionNumber: 1 | 2 | 3) =>
    ipcRenderer.invoke('sales:initSession', prospectId, sessionNumber),

  // End the current session
  endSession: () => ipcRenderer.invoke('sales:endSession'),

  // Switch to a different session number (same prospect)
  switchSession: (sessionNumber: 1 | 2 | 3) =>
    ipcRenderer.invoke('sales:switchSession', sessionNumber),

  // Switch to a different prospect
  switchProspect: (prospectId: string, sessionNumber: 1 | 2 | 3 = 1) =>
    ipcRenderer.invoke('sales:switchProspect', prospectId, sessionNumber),

  // Get current session info
  getSessionInfo: () => ipcRenderer.invoke('sales:getSessionInfo'),

  // Generate a new prospect ID
  generateProspectId: () => ipcRenderer.invoke('sales:generateProspectId'),

  // ============================================================
  // MEMORY QUERIES (for debugging/display)
  // ============================================================

  // Get all facts from L3 prospect store
  getProspectFacts: () => ipcRenderer.invoke('sales:getProspectFacts'),

  // Get all facts from L2 session prospect store
  getSessionProspectFacts: () => ipcRenderer.invoke('sales:getSessionProspectFacts'),

  // Get all facts from L0 session history store
  getSessionHistoryFacts: () => ipcRenderer.invoke('sales:getSessionHistoryFacts'),

  // ============================================================
  // TRANSCRIPT
  // ============================================================

  // Append a turn to the transcript
  appendTranscript: (
    prospectId: string,
    sessionNumber: 1 | 2 | 3,
    turn: { prospect: { utterance: string }; agent: { response: string; factsUsed?: string[]; tokensUsed?: number; latencyMs?: number } }
  ) => ipcRenderer.invoke('sales:appendTranscript', prospectId, sessionNumber, turn),

  // Get transcript for a session
  getTranscript: (prospectId: string, sessionNumber: 1 | 2 | 3) =>
    ipcRenderer.invoke('sales:getTranscript', prospectId, sessionNumber),

  // List all prospects with transcripts
  listProspects: () => ipcRenderer.invoke('sales:listProspects'),

  // List all sessions for a prospect
  listSessions: (prospectId: string) => ipcRenderer.invoke('sales:listSessions', prospectId),

  // ============================================================
  // VOICE PROCESSING (Phase 6)
  // ============================================================

  // Start a new call - agent speaks first with greeting
  // Returns: { success, prospectId, sessionNumber, greeting, audio, metrics }
  startCall: () => ipcRenderer.invoke('sales:startCall'),

  // Continue with same prospect in a new session (2 or 3)
  // Returns: { success, prospectId, sessionNumber, greeting, audio, metrics }
  continueSession: (prospectId: string, sessionNumber: 1 | 2 | 3) =>
    ipcRenderer.invoke('sales:continueSession', prospectId, sessionNumber),

  // Process voice input and get agent response
  // Pipeline: Audio → STT → Context → LLM → TTS → Memory
  processVoice: (audioData: ArrayBuffer) =>
    ipcRenderer.invoke('sales:process', audioData)
});
