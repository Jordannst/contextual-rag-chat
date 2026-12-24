const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000';

export type Session = { id: number; title: string };
export type StoredMessage = { id: number; role: 'user' | 'model'; content: string };
export type ChatRequest = {
  question: string;
  history: { role: 'user' | 'model'; content: string }[];
  selectedFiles?: string[];
  sessionId?: number;
};
export type ChatEvent =
  | { type: 'metadata'; sources?: string[] | null; sessionId?: number; analysis?: boolean }
  | { type: 'chunk'; chunk: string }
  | { type: 'chart'; chartData: string }
  | { type: 'done' }
  | { type: 'error'; error?: string; message?: string };

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

/** The backend sends a summary in `error` and, sometimes, the cause in `message`. */
const describe = (body: { error?: string; message?: string } | null) => [body?.error, body?.message].filter(Boolean).join(': ');

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new Error(`Could not reach the server at ${API_URL}. Check that the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(describe(body) || `The server answered with status ${response.status}.`);
  }
  return response;
}

const getJson = async <T>(path: string, init?: RequestInit): Promise<T> => (await request(path, init)).json();

export const getDocuments = async () => (await getJson<{ documents: string[] | null }>('/api/documents')).documents ?? [];
export const getSuggestions = async () => (await getJson<{ questions: string[] | null }>('/api/chat/suggestions')).questions ?? [];
export const getSessions = async () => (await getJson<{ sessions: Session[] | null }>('/api/sessions')).sessions ?? [];
export const getSessionMessages = async (id: number, signal: AbortSignal) =>
  (await getJson<{ messages: StoredMessage[] | null }>(`/api/sessions/${id}`, { signal })).messages ?? [];

export const deleteSession = (id: number) => request(`/api/sessions/${id}`, { method: 'DELETE' });
export const deleteDocument = (name: string) => request(`/api/documents/${encodeURIComponent(name)}`, { method: 'DELETE' });
export const syncDocuments = () => getJson<{ deleted_count?: number; added_count?: number }>('/api/documents/sync', { method: 'POST' });

export const getFile = async (name: string, signal?: AbortSignal) =>
  (await request(`/api/files/${encodeURIComponent(name)}`, { signal })).blob();

export async function uploadFile(file: File): Promise<string> {
  const body = new FormData();
  body.append('document', file);
  return (await getJson<{ fileName?: string }>('/api/upload', { method: 'POST', body })).fileName || file.name;
}

/** Streams the answer. Throws on an HTTP failure, on an `error` event, and when the stream ends without its `done` event. */
export async function* streamChat(body: ChatRequest, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const response = await request('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('The server sent an answer in an unexpected format.');
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    // The blank line closes a last event that arrived without one.
    buffer += done ? '\n\n' : value;
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';
    for (const raw of events) {
      // An API key failure arrives as bare JSON because the stream has already started.
      const data = raw.split('\n').find((line) => line.startsWith('data:'))?.slice(5) ?? (raw.trimStart().startsWith('{') ? raw : '');
      let event: ChatEvent;
      try {
        event = JSON.parse(data);
      } catch {
        continue;
      }
      if ('error' in event) throw new Error(describe(event) || 'The answer was interrupted.');
      if (event.type === 'done') return;
      yield event;
    }
    if (done) throw new Error('The connection closed before the answer was complete.');
  }
}
