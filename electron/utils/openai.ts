import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export async function transcribeAudio(audioBuffer: Buffer): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey || apiKey === 'your_openai_api_key_here') {
    throw new Error('OPENAI_API_KEY not configured in .env file');
  }

  // Write buffer to temp file (Whisper API requires file upload)
  const tempPath = path.join(os.tmpdir(), `whisper-${Date.now()}.webm`);
  fs.writeFileSync(tempPath, audioBuffer);

  try {
    // Create form data with file
    const formData = new FormData();
    const fileBlob = new Blob([fs.readFileSync(tempPath)], { type: 'audio/webm' });
    formData.append('file', fileBlob, 'audio.webm');
    formData.append('model', 'whisper-1');

    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`
      },
      body: formData
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message || `API request failed with status ${response.status}`);
    }

    const result = await response.json();
    return result.text || '';
  } finally {
    // Clean up temp file
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}
