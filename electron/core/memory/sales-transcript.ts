import * as fs from 'fs/promises';
import * as path from 'path';
import {
  getTranscriptPath,
  getTranscriptsDir,
  getProspectsDir
} from '../../config/sales-storage';

export type SessionNumber = 1 | 2 | 3;

export interface SalesTranscriptTurn {
  timestamp: number;
  sessionNumber: SessionNumber;
  prospect: {
    utterance: string;
  };
  agent: {
    response: string;
    factsUsed?: string[];
    tokensUsed?: number;
    latencyMs?: number;
  };
}

/**
 * Append a turn to the sales transcript for a given prospect and session.
 */
export async function appendToSalesTranscript(
  prospectId: string,
  sessionNumber: SessionNumber,
  turn: Omit<SalesTranscriptTurn, 'timestamp' | 'sessionNumber'>
): Promise<void> {
  const filePath = getTranscriptPath(prospectId, sessionNumber);

  // Ensure directory exists
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  let transcript: SalesTranscriptTurn[] = [];
  try {
    const existing = await fs.readFile(filePath, 'utf-8');
    transcript = JSON.parse(existing);
  } catch {
    // File doesn't exist yet
  }

  transcript.push({
    ...turn,
    timestamp: Date.now(),
    sessionNumber
  });

  await fs.writeFile(filePath, JSON.stringify(transcript, null, 2));
  console.log(`[Sales Transcript] Appended turn to ${prospectId}/session-${sessionNumber}`);
}

/**
 * Get the full transcript for a prospect's session.
 */
export async function getSalesTranscript(
  prospectId: string,
  sessionNumber: SessionNumber
): Promise<SalesTranscriptTurn[]> {
  try {
    const filePath = getTranscriptPath(prospectId, sessionNumber);
    const data = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

/**
 * List all prospects that have transcript data.
 */
export async function listSalesProspects(): Promise<string[]> {
  try {
    const transcriptsDir = getTranscriptsDir();
    const entries = await fs.readdir(transcriptsDir, { withFileTypes: true });
    return entries
      .filter(e => e.isDirectory())
      .map(e => e.name);
  } catch {
    return [];
  }
}

/**
 * List all session numbers with transcripts for a given prospect.
 */
export async function listSalesSessions(prospectId: string): Promise<number[]> {
  try {
    const prospectTranscriptDir = path.join(getTranscriptsDir(), prospectId);
    const files = await fs.readdir(prospectTranscriptDir);

    return files
      .filter(f => f.match(/^session-[123]\.json$/))
      .map(f => {
        const match = f.match(/session-(\d)\.json/);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => n > 0)
      .sort();
  } catch {
    return [];
  }
}

/**
 * List all prospects that have memory stores (not just transcripts).
 * This checks the prospects directory structure.
 */
export async function listAllProspects(): Promise<string[]> {
  try {
    const prospectsDir = getProspectsDir();
    const entries = await fs.readdir(prospectsDir, { withFileTypes: true });
    return entries
      .filter(e => e.isDirectory())
      .map(e => e.name);
  } catch {
    return [];
  }
}

/**
 * Get transcript turn count for display/stats.
 */
export async function getTranscriptTurnCount(
  prospectId: string,
  sessionNumber: SessionNumber
): Promise<number> {
  const transcript = await getSalesTranscript(prospectId, sessionNumber);
  return transcript.length;
}
