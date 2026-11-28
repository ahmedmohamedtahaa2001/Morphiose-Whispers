import { fetchJson } from '../../infra/http/client';
import { getAiCredential } from './credentials';

export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com/*';
export const GEMINI_MODEL = 'gemini-3.8-flash';

type GeminiResponse = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };

export async function requestGeminiPermission(): Promise<boolean> {
  if (!globalThis.chrome?.permissions?.request) return true;
  if (chrome.permissions.contains && await chrome.permissions.contains({ origins: [GEMINI_ORIGIN] })) return true;
  return chrome.permissions.request({ origins: [GEMINI_ORIGIN] });
}

async function generate(prompt: string, apiKey: string, fetchImpl?: typeof fetch): Promise<string> {
  const result = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt.slice(0, 30_000) }] }] }) }, { fetchImpl });
  if (result.kind === 'error') {
    if (result.status === 401) throw new Error('Gemini rejected this key (HTTP 401). It may be revoked, expired, or copied incorrectly. Create a new restricted Gemini key and replace it in MORPHIOSE.');
    if (result.status === 403) throw new Error('Gemini denied this request (HTTP 403). Check that the key is restricted to the Gemini API and that the project has Gemini API access.');
    if (result.status === 429) throw new Error('Gemini quota or rate limit reached (HTTP 429). Check AI Studio → Rate Limit, wait for the window to reset, or use a project with available quota.');
    if (result.code === 'timeout') throw new Error('Gemini request timed out after 12 seconds. Try again with a shorter article or check the network connection.');
    throw new Error(result.message);
  }
  if (result.kind === 'not_modified') throw new Error('Gemini returned an unexpected not-modified response.');
  const data = result.data as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim();
  if (!text) throw new Error('Gemini returned no text.');
  return text;
}

export async function testGeminiConnection(fetchImpl?: typeof fetch): Promise<void> {
  const config = await getAiCredential();
  if (!config?.apiKey) throw new Error('Save a Gemini API key first.');
  await generate('Reply with exactly: MORPHIOSE connection OK', config.apiKey, fetchImpl);
}

export async function summarizeWithGemini(text: string, fetchImpl?: typeof fetch): Promise<string> {
  const config = await getAiCredential();
  if (!config?.apiKey) throw new Error('Save a Gemini API key first.');
  if (!text.trim()) throw new Error('There is no article text to summarize.');
  return generate(`Summarize this article in three concise bullet points. Label it as an AI-generated summary. Use only the supplied text.\n\n${text}`, config.apiKey, fetchImpl);
}
