import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';

const VOICE_ID = 'kvQSb3naDTi3sgHwwBC1';

let client: ElevenLabsClient | null = null;

function getClient(): ElevenLabsClient {
  if (!client) {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      throw new Error('ELEVENLABS_API_KEY not configured');
    }
    client = new ElevenLabsClient({ apiKey });
  }
  return client;
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }

  return Buffer.concat(chunks);
}

export async function textToSpeech(text: string): Promise<Buffer> {
  const elevenlabs = getClient();

  const audio = await elevenlabs.textToSpeech.convert(VOICE_ID, {
    text,
    modelId: 'eleven_flash_v2_5',
  });

  return streamToBuffer(audio as ReadableStream<Uint8Array>);
}
