import { ipcMain } from 'electron';
import {
  initializeSalesMemory,
  endSalesSession,
  switchSalesSession,
  switchProspect,
  getSessionInfo,
  generateProspectId,
  SessionNumber
} from '../core/memory/sales-session-manager';
import {
  getSalesProspectFacts,
  getSalesSessionProspect,
  getSalesSessionHistory
} from '../core/memory/sales-layers';
import {
  appendToSalesTranscript,
  getSalesTranscript,
  listSalesProspects,
  listSalesSessions,
  SalesTranscriptTurn
} from '../core/memory/sales-transcript';
import { transcribeAudio } from '../utils/openai';
import { textToSpeech } from '../utils/elevenlabs';
import { generateSalesResponse, generateOpeningGreeting, ConversationTurn } from '../core/sales';
import { triggerAsyncSalesFactUpdate } from '../core/sales/fact-extractor';

/**
 * Register IPC handlers for the Sales Agent app.
 * Phase 1: Basic IPC communication.
 * Phase 2: Memory and session management.
 * Phase 6: Voice processing pipeline.
 */
export function registerSalesHandlers(): void {
  // Basic ping for testing IPC connectivity
  ipcMain.handle('sales:ping', () => {
    return 'pong - Sales Agent IPC working!';
  });

  // App info
  ipcMain.handle('sales:appInfo', () => ({
    name: 'HDFC Swiggy Card Sales Agent',
    version: '0.6.0',
    phase: 6
  }));

  // ============================================================
  // SESSION MANAGEMENT
  // ============================================================

  // Initialize a session for a prospect
  ipcMain.handle('sales:initSession', async (_e, prospectId: string, sessionNumber: SessionNumber) => {
    try {
      await initializeSalesMemory(prospectId, sessionNumber);
      return { success: true, ...getSessionInfo() };
    } catch (error) {
      console.error('[Sales Handler] initSession error:', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // End the current session
  ipcMain.handle('sales:endSession', async () => {
    try {
      await endSalesSession();
      return { success: true };
    } catch (error) {
      console.error('[Sales Handler] endSession error:', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // Switch to a different session number (same prospect)
  ipcMain.handle('sales:switchSession', async (_e, sessionNumber: SessionNumber) => {
    try {
      await switchSalesSession(sessionNumber);
      return { success: true, ...getSessionInfo() };
    } catch (error) {
      console.error('[Sales Handler] switchSession error:', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // Switch to a different prospect
  ipcMain.handle('sales:switchProspect', async (_e, prospectId: string, sessionNumber: SessionNumber = 1) => {
    try {
      await switchProspect(prospectId, sessionNumber);
      return { success: true, ...getSessionInfo() };
    } catch (error) {
      console.error('[Sales Handler] switchProspect error:', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // Get current session info
  ipcMain.handle('sales:getSessionInfo', () => {
    return getSessionInfo();
  });

  // Generate a new prospect ID
  ipcMain.handle('sales:generateProspectId', () => {
    return generateProspectId();
  });

  // ============================================================
  // START CALL (Agent-initiated greeting)
  // ============================================================

  // Start a new call - generates agent's opening greeting
  ipcMain.handle('sales:startCall', async () => {
    const startTime = Date.now();

    try {
      // 1. Generate new prospect ID
      const prospectId = generateProspectId();

      // 2. Initialize session 1
      await initializeSalesMemory(prospectId, 1);

      console.log(`[Sales Handler] Starting new call for prospect ${prospectId}`);

      // 3. Generate opening greeting
      const result = await generateOpeningGreeting(1);

      if (!result.success) {
        return {
          success: false,
          error: result.error,
          prospectId
        };
      }

      console.log(`[Sales Handler] Opening: "${result.response.substring(0, 50)}..."`);

      // 4. Generate TTS audio
      let audioResponse: ArrayBuffer | undefined;
      try {
        const audioBuffer = await textToSpeech(result.response);
        audioResponse = new Uint8Array(audioBuffer).buffer;
        console.log('[Sales Handler] TTS audio generated for opening');
      } catch (ttsError) {
        console.error('[Sales Handler] TTS error:', ttsError);
      }

      // 5. Store opening in L0 session history
      const sessionHistory = getSalesSessionHistory();
      if (sessionHistory) {
        await sessionHistory.addFact(`Agent opening: "${result.response}"`);
      }

      // 6. Append opening to transcript (with marker for call start)
      await appendToSalesTranscript(prospectId, 1, {
        prospect: { utterance: '[Call started]' },
        agent: {
          response: result.response,
          tokensUsed: result.metrics.totalTokens,
          latencyMs: result.metrics.latencyMs
        }
      });

      const totalPipelineMs = Date.now() - startTime;
      console.log(`[Sales Handler] Start call complete in ${totalPipelineMs}ms`);

      return {
        success: true,
        prospectId,
        sessionNumber: 1,
        greeting: result.response,
        audio: audioResponse,
        metrics: {
          ...result.metrics,
          totalPipelineMs
        }
      };
    } catch (error) {
      console.error('[Sales Handler] Start call error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  });

  // Continue with same prospect in a new session (Session 2 or 3)
  ipcMain.handle('sales:continueSession', async (_e, prospectId: string, sessionNumber: SessionNumber) => {
    const startTime = Date.now();

    try {
      // 1. Initialize the new session with existing prospect
      await initializeSalesMemory(prospectId, sessionNumber);

      console.log(`[Sales Handler] Continuing session ${sessionNumber} for prospect ${prospectId}`);

      // 2. Generate opening greeting for this session
      const result = await generateOpeningGreeting(sessionNumber);

      if (!result.success) {
        return {
          success: false,
          error: result.error,
          prospectId,
          sessionNumber
        };
      }

      console.log(`[Sales Handler] Session ${sessionNumber} opening: "${result.response.substring(0, 50)}..."`);

      // 3. Generate TTS audio
      let audioResponse: ArrayBuffer | undefined;
      try {
        const audioBuffer = await textToSpeech(result.response);
        audioResponse = new Uint8Array(audioBuffer).buffer;
        console.log('[Sales Handler] TTS audio generated for session opening');
      } catch (ttsError) {
        console.error('[Sales Handler] TTS error:', ttsError);
      }

      // 4. Store opening in L0 session history
      const sessionHistory = getSalesSessionHistory();
      if (sessionHistory) {
        await sessionHistory.addFact(`Agent opening (Session ${sessionNumber}): "${result.response}"`);
      }

      // 5. Append opening to transcript
      await appendToSalesTranscript(prospectId, sessionNumber, {
        prospect: { utterance: '[Call started]' },
        agent: {
          response: result.response,
          tokensUsed: result.metrics.totalTokens,
          latencyMs: result.metrics.latencyMs
        }
      });

      const totalPipelineMs = Date.now() - startTime;
      console.log(`[Sales Handler] Continue session complete in ${totalPipelineMs}ms`);

      return {
        success: true,
        prospectId,
        sessionNumber,
        greeting: result.response,
        audio: audioResponse,
        metrics: {
          ...result.metrics,
          totalPipelineMs
        }
      };
    } catch (error) {
      console.error('[Sales Handler] Continue session error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  });

  // ============================================================
  // MEMORY QUERIES (for debugging/display)
  // ============================================================

  // Get all facts from L3 prospect store
  ipcMain.handle('sales:getProspectFacts', async () => {
    const store = getSalesProspectFacts();
    if (!store) return [];
    return store.getAllFacts();
  });

  // Get all facts from L2 session prospect store
  ipcMain.handle('sales:getSessionProspectFacts', async () => {
    const store = getSalesSessionProspect();
    if (!store) return [];
    return store.getAllFacts();
  });

  // Get all facts from L0 session history store
  ipcMain.handle('sales:getSessionHistoryFacts', async () => {
    const store = getSalesSessionHistory();
    if (!store) return [];
    return store.getAllFacts();
  });

  // ============================================================
  // TRANSCRIPT
  // ============================================================

  // Append a turn to the transcript
  ipcMain.handle('sales:appendTranscript', async (
    _e,
    prospectId: string,
    sessionNumber: SessionNumber,
    turn: Omit<SalesTranscriptTurn, 'timestamp' | 'sessionNumber'>
  ) => {
    try {
      await appendToSalesTranscript(prospectId, sessionNumber, turn);
      return { success: true };
    } catch (error) {
      console.error('[Sales Handler] appendTranscript error:', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // Get transcript for a session
  ipcMain.handle('sales:getTranscript', async (_e, prospectId: string, sessionNumber: SessionNumber) => {
    return getSalesTranscript(prospectId, sessionNumber);
  });

  // List all prospects with transcripts
  ipcMain.handle('sales:listProspects', async () => {
    return listSalesProspects();
  });

  // List all sessions for a prospect
  ipcMain.handle('sales:listSessions', async (_e, prospectId: string) => {
    return listSalesSessions(prospectId);
  });

  // ============================================================
  // VOICE PROCESSING PIPELINE (Phase 6)
  // ============================================================

  // Process voice input: STT → Context → LLM → TTS → Memory
  ipcMain.handle('sales:process', async (_e, audioData: ArrayBuffer) => {
    const startTime = Date.now();

    try {
      // 1. Get current session info
      const sessionInfo = getSessionInfo();
      if (!sessionInfo.prospectId || !sessionInfo.sessionNumber) {
        return { success: false, error: 'No active session' };
      }

      console.log(`[Sales Handler] Processing voice for session ${sessionInfo.sessionNumber}`);

      // 2. Transcribe audio (STT)
      const buffer = Buffer.from(audioData);
      const transcript = await transcribeAudio(buffer);
      if (!transcript.trim()) {
        return { success: false, error: 'No speech detected', transcript: '' };
      }

      console.log(`[Sales Handler] Transcript: "${transcript.substring(0, 50)}..."`);

      // 3. Load conversation history from transcript
      const existingTranscript = await getSalesTranscript(
        sessionInfo.prospectId,
        sessionInfo.sessionNumber
      );
      const conversationHistory: ConversationTurn[] = existingTranscript.flatMap(t => [
        { role: 'prospect' as const, content: t.prospect.utterance },
        { role: 'agent' as const, content: t.agent.response }
      ]);

      console.log(`[Sales Handler] History: ${conversationHistory.length} turns`);

      // 4. Generate agent response
      const result = await generateSalesResponse(
        transcript,
        sessionInfo.sessionNumber,
        conversationHistory
      );

      if (!result.success) {
        return { success: false, error: result.error, transcript };
      }

      console.log(`[Sales Handler] Agent response: "${result.response.substring(0, 50)}..."`);

      // 5. Generate TTS audio
      let audioResponse: ArrayBuffer | undefined;
      try {
        const audioBuffer = await textToSpeech(result.response);
        audioResponse = new Uint8Array(audioBuffer).buffer;
        console.log('[Sales Handler] TTS audio generated');
      } catch (ttsError) {
        console.error('[Sales Handler] TTS error:', ttsError);
      }

      // 6. Update L0 session history
      const sessionHistory = getSalesSessionHistory();
      if (sessionHistory) {
        await sessionHistory.addFact(
          `Prospect: "${transcript}" → Agent: "${result.response}"`
        );
      }

      // 7. Append to L4 transcript
      await appendToSalesTranscript(sessionInfo.prospectId, sessionInfo.sessionNumber, {
        prospect: { utterance: transcript },
        agent: {
          response: result.response,
          tokensUsed: result.metrics.totalTokens,
          latencyMs: result.metrics.latencyMs
          // factsUsed is string[] in transcript, but we only have count - omit for now
        }
      });

      // 8. Trigger async fact extraction (non-blocking)
      const { prospectId, sessionNumber } = sessionInfo;
      setImmediate(() => {
        triggerAsyncSalesFactUpdate(transcript, result.response, prospectId, sessionNumber);
      });

      const totalPipelineMs = Date.now() - startTime;
      console.log(`[Sales Handler] Pipeline complete in ${totalPipelineMs}ms`);

      // 9. Return result with total pipeline latency
      return {
        success: true,
        transcript,
        response: result.response,
        audio: audioResponse,
        callEnded: result.callEnded || false,
        metrics: {
          ...result.metrics,
          totalPipelineMs
        }
      };
    } catch (error) {
      console.error('[Sales Handler] Process error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  });

  console.log('[Sales Agent] IPC handlers registered (Phase 6)');
}
