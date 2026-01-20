import { app } from 'electron';
import * as path from 'path';

// Get user data path lazily (after app ready)
let userDataPath: string | null = null;

function getUserDataPath(): string {
  if (!userDataPath) {
    userDataPath = app.getPath('userData');
  }
  return userDataPath;
}

// Sales Agent isolated storage root
export function getSalesAgentRoot(): string {
  return path.join(getUserDataPath(), 'sales-agent');
}

// Prospect paths
export function getProspectPath(prospectId: string): string {
  return path.join(getSalesAgentRoot(), 'prospects', prospectId);
}

export function getL3ProspectModelPath(prospectId: string): string {
  return path.join(getProspectPath(prospectId), 'L3_prospect_model');
}

// Session paths
export function getSessionPath(prospectId: string, sessionNumber: 1 | 2 | 3): string {
  return path.join(getProspectPath(prospectId), 'sessions', `session-${sessionNumber}`);
}

export function getL2SessionProspectPath(prospectId: string, sessionNumber: 1 | 2 | 3): string {
  return path.join(getSessionPath(prospectId, sessionNumber), 'L2_session_prospect');
}

export function getL0SessionHistoryPath(prospectId: string, sessionNumber: 1 | 2 | 3): string {
  return path.join(getSessionPath(prospectId, sessionNumber), 'L0_session_history');
}

// Transcript paths
export function getTranscriptPath(prospectId: string, sessionNumber: 1 | 2 | 3): string {
  return path.join(getSalesAgentRoot(), 'transcripts', prospectId, `session-${sessionNumber}.json`);
}

export function getTranscriptsDir(): string {
  return path.join(getSalesAgentRoot(), 'transcripts');
}

export function getProspectsDir(): string {
  return path.join(getSalesAgentRoot(), 'prospects');
}
