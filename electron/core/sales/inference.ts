import { buildSalesContext, estimateTokens } from './context-builder';
import { getSalesSystemPrompt } from './prompts';

// ============================================================
// TYPES
// ============================================================

export interface SalesInferenceMetrics {
  promptTokens: number;       // Input tokens
  completionTokens: number;   // Output tokens
  totalTokens: number;        // Total tokens used
  latencyMs: number;          // LLM call latency
  factsUsed: number;          // Facts retrieved from memory
}

export interface SalesInferenceResult {
  success: boolean;
  response: string;           // Agent's spoken response
  error?: string;
  metrics: SalesInferenceMetrics;
  callEnded?: boolean;        // True if this was the final turn
}

export interface ConversationTurn {
  role: 'agent' | 'prospect';
  content: string;
}

// ============================================================
// HELPER FUNCTIONS
// ============================================================

/**
 * Create empty metrics object for error cases
 */
function emptyMetrics(): SalesInferenceMetrics {
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 0,
    factsUsed: 0
  };
}

/**
 * Build OpenAI messages array from conversation history
 */
function buildMessages(
  systemPrompt: string,
  history: ConversationTurn[],
  currentUtterance: string
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt }
  ];

  // Add conversation history
  for (const turn of history) {
    messages.push({
      role: turn.role === 'agent' ? 'assistant' : 'user',
      content: turn.content
    });
  }

  // Add current prospect utterance
  messages.push({ role: 'user', content: currentUtterance });

  return messages;
}

// ============================================================
// OPENING GREETING FUNCTION
// ============================================================

/**
 * Generate an opening greeting for the agent to start the call.
 * Called when user clicks "New Call" - agent speaks first.
 *
 * @param sessionNumber - Current session (1=Discovery, 2=Pitch, 3=Objection)
 * @returns SalesInferenceResult with greeting and metrics
 */
export async function generateOpeningGreeting(
  sessionNumber: 1 | 2 | 3
): Promise<SalesInferenceResult> {
  const startTime = Date.now();

  console.log(`[SalesInference] Generating opening greeting for session ${sessionNumber}`);

  // 1. Build context (no user input yet)
  const contextResult = await buildSalesContext('', sessionNumber);

  // 2. Get system prompt with opening instruction
  const basePrompt = getSalesSystemPrompt(sessionNumber, contextResult.combined);
  const openingPrompt = `${basePrompt}

IMPORTANT: This is the START of the call. The prospect just picked up the phone. Generate your opening greeting to start the conversation. Keep it warm and brief (1-2 sentences).`;

  // 3. Build messages - just system prompt with placeholder trigger
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: openingPrompt },
    { role: 'user', content: '[Prospect picks up the phone]' }
  ];

  // 4. Check for API key
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('[SalesInference] OPENAI_API_KEY not configured');
    return {
      success: false,
      response: '',
      error: 'OPENAI_API_KEY not configured',
      metrics: emptyMetrics()
    };
  }

  // 5. Call OpenAI API
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages,
        temperature: 0.7,
        max_tokens: 100
      })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData.error?.message || `API error: ${response.status}`;
      console.error('[SalesInference] API error:', errorMessage);
      return {
        success: false,
        response: '',
        error: errorMessage,
        metrics: emptyMetrics()
      };
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content || '';
    const latencyMs = Date.now() - startTime;

    const usage = result.usage || {};
    const promptTokens = usage.prompt_tokens || estimateTokens(JSON.stringify(messages));
    const completionTokens = usage.completion_tokens || estimateTokens(content);
    const totalTokens = usage.total_tokens || (promptTokens + completionTokens);

    console.log(`[SalesInference] Opening greeting generated in ${latencyMs}ms`);

    return {
      success: true,
      response: content.trim(),
      metrics: {
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs,
        factsUsed: contextResult.factsRetrieved
      }
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('[SalesInference] Error:', errorMessage);
    return {
      success: false,
      response: '',
      error: errorMessage,
      metrics: emptyMetrics()
    };
  }
}

// ============================================================
// MAIN INFERENCE FUNCTION
// ============================================================

/**
 * Generate a sales agent response for the given prospect utterance.
 *
 * @param prospectUtterance - What the prospect just said
 * @param sessionNumber - Current session (1=Discovery, 2=Pitch, 3=Objection)
 * @param conversationHistory - Previous turns in this session
 * @returns SalesInferenceResult with response and metrics
 */
export async function generateSalesResponse(
  prospectUtterance: string,
  sessionNumber: 1 | 2 | 3,
  conversationHistory: ConversationTurn[]
): Promise<SalesInferenceResult> {
  const startTime = Date.now();

  // Count turns: each turn = 1 prospect + 1 agent message
  // History includes [Call started] + opening, so subtract 1 for accurate count
  const turnCount = Math.floor(conversationHistory.length / 2);
  const currentTurn = turnCount + 1;
  const shouldWrapUp = currentTurn >= 6;
  const isFinalTurn = currentTurn >= 7;

  console.log(`[SalesInference] Generating response for session ${sessionNumber}`);
  console.log(`[SalesInference] Prospect: "${prospectUtterance.substring(0, 50)}..."`);
  console.log(`[SalesInference] Turn ${currentTurn}${shouldWrapUp ? ' (wrapping up)' : ''}${isFinalTurn ? ' [FINAL]' : ''}`);

  // 1. Build context from memory layers
  const contextResult = await buildSalesContext(prospectUtterance, sessionNumber);

  // 2. Get session-specific system prompt with context
  let systemPrompt = getSalesSystemPrompt(sessionNumber, contextResult.combined);

  // 3. Add wrap-up or final goodbye instruction
  if (isFinalTurn) {
    systemPrompt += `

FINAL TURN: This is the LAST exchange of the call. You MUST end the call now with a brief, warm goodbye:
- Thank them for their time
- Give a clear next step (e.g., "I'll send you the details" or "I'll call back tomorrow")
- Say goodbye warmly (e.g., "Take care!" or "Have a great day!")
Keep it to 1-2 sentences. This is the end of the conversation.`;
  } else if (shouldWrapUp) {
    systemPrompt += `

WRAP-UP: This call is nearing its end (turn ${currentTurn} of 7). Start wrapping up naturally:
- If in Discovery (Session 1): Thank them for their time, mention you'll call back with a personalized offer
- If in Pitch (Session 2): Push for a decision - "So, shall I help you apply today?" or schedule a follow-up
- If in Objection Handling (Session 3): Address their final concern and close with a clear next step
Keep it natural - don't abruptly end, but guide toward conclusion.`;
  }

  // 4. Build messages array with conversation history
  const messages = buildMessages(systemPrompt, conversationHistory, prospectUtterance);

  // 5. Check for API key
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('[SalesInference] OPENAI_API_KEY not configured');
    return {
      success: false,
      response: '',
      error: 'OPENAI_API_KEY not configured',
      metrics: emptyMetrics()
    };
  }

  // 6. Call OpenAI API
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages,
        temperature: 0.7,   // Natural conversation
        max_tokens: 150     // Keep responses brief
      })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const errorMessage = errorData.error?.message || `API error: ${response.status}`;
      console.error('[SalesInference] API error:', errorMessage);
      return {
        success: false,
        response: '',
        error: errorMessage,
        metrics: emptyMetrics()
      };
    }

    const result = await response.json();
    const content = result.choices?.[0]?.message?.content || '';
    const latencyMs = Date.now() - startTime;

    // 7. Extract token usage from response
    const usage = result.usage || {};
    const promptTokens = usage.prompt_tokens || estimateTokens(JSON.stringify(messages));
    const completionTokens = usage.completion_tokens || estimateTokens(content);
    const totalTokens = usage.total_tokens || (promptTokens + completionTokens);

    console.log(`[SalesInference] Response generated in ${latencyMs}ms`);
    console.log(`[SalesInference] Tokens: ${totalTokens} (prompt: ${promptTokens}, completion: ${completionTokens})`);
    console.log(`[SalesInference] Facts used: ${contextResult.factsRetrieved}`);
    if (isFinalTurn) {
      console.log('[SalesInference] Call ended - this was the final turn');
    }

    return {
      success: true,
      response: content.trim(),
      callEnded: isFinalTurn,
      metrics: {
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs,
        factsUsed: contextResult.factsRetrieved
      }
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('[SalesInference] Error:', errorMessage);
    return {
      success: false,
      response: '',
      error: errorMessage,
      metrics: emptyMetrics()
    };
  }
}

// ============================================================
// RE-EXPORT PROMPT FUNCTION FOR CONVENIENCE
// ============================================================

export { getSalesSystemPrompt } from './prompts';
