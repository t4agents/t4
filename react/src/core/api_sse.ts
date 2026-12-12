import { config } from 'src/config';
import { getAccessToken } from 'src/core/supabase';
import { waitForAuthReady } from 'src/store/auth-store';

const API_T4AI_URL = config.api.t4aiUrl;

type SseFetchOptions = {
    method?: 'GET' | 'POST';
    body?: unknown;
    headers?: Record<string, string>;
};

/**
 * SSE 专用的 fetch：不依赖 apiFetch，不注入 Content-Type: application/json，
 * 不读取 body，原样返回 Response（调用方自行 getReader 读流）。
 */
async function sseFetch(path: string, options: SseFetchOptions = {}): Promise<Response> {
    const { method = 'GET', body, headers: extraHeaders = {} } = options;

    await waitForAuthReady();

    let token: string | undefined;
    try {
        token = (await getAccessToken()) ?? undefined;
    } catch (err) {
        console.error('Failed to refresh access token for SSE:', err);
    }

    const headers = new Headers(extraHeaders);

    // POST 才设 JSON，GET（SSE 订阅）不设
    if (method === 'POST' && body !== undefined) {
        headers.set('Content-Type', 'application/json');
    }

    // SSE 必须显式 Accept
    if (!headers.has('Accept')) {
        headers.set('Accept', 'text/event-stream');
    }

    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const prefix = path.startsWith('/') ? '' : '/';
    const url = `${API_T4AI_URL}${prefix}${path}`;

    return fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // SSE 必须关闭浏览器/代理缓冲；fetch 层无法控制，靠后端 header
        cache: 'no-store',
    });
}

export interface AiStreamEventMetadata {
    eventId?: string;
    sequence?: number;
    runId?: string;
    threadId?: string;
    timestamp?: string;
}

export type AiStreamEvent = (
    event: string,
    data: Record<string, unknown>,
    metadata: AiStreamEventMetadata,
) => void;

export const sseAPI = {
    async postRequest(text: string, onEvent: AiStreamEvent): Promise<void> {
        // ① 创建 run
        const created = await sseFetch('/runs', {
            method: 'POST',
            body: {
                query: text,
                idempotency_key: crypto.randomUUID(),
                on_disconnect: 'continue',
            },
            headers: { Accept: 'application/json' },
        });

        if (!created.ok) {
            const details = await created.text().catch(() => '');
            throw new Error(
                `Create run failed: ${created.status} ${created.statusText}${details ? ` - ${details}` : ''}`,
            );
        }

        const { run_id } = (await created.json()) as { run_id: string };

        // ② 订阅事件流
        const res = await sseFetch(`/runs/${run_id}/events`, {
            method: 'GET',
            headers: { Accept: 'text/event-stream' },
        });

        if (!res.ok) {
            const details = await res.text().catch(() => '');
            throw new Error(
                `Subscribe failed: ${res.status} ${res.statusText}${details ? ` - ${details}` : ''}`,
            );
        }
        if (!res.body) throw new Error('AI empty response body');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
                const frames = buffer.split('\n\n');
                buffer = frames.pop() ?? '';

                for (const frame of frames) {
                    let event = 'message';
                    let data = '';
                    for (const line of frame.split('\n')) {
                        if (line.startsWith('event:')) event = line.slice(6).trim();
                        else if (line.startsWith('data:')) data += line.slice(5).trimStart();
                    }
                    if (!data) continue;

                    const payload = JSON.parse(data) as Record<string, unknown>;
                    const type = typeof payload.type === 'string' ? payload.type : event;
                    const inner = (payload.data ?? {}) as Record<string, unknown>;
                    const metadata: AiStreamEventMetadata = {
                        eventId: typeof payload.event_id === 'string' ? payload.event_id : undefined,
                        sequence: typeof payload.sequence === 'number' ? payload.sequence : undefined,
                        runId: typeof payload.run_id === 'string' ? payload.run_id : undefined,
                        threadId: typeof payload.thread_id === 'string' ? payload.thread_id : undefined,
                        timestamp: typeof payload.timestamp === 'string' ? payload.timestamp : undefined,
                    };

                    if (type === 'run.failed') {
                        onEvent(type, inner, metadata);
                        throw new Error(String(inner.message || 'Streaming error'));
                    }
                    onEvent(type, inner, metadata);
                    if (type === 'run.completed' || type === 'run.cancelled') return;
                }
            }
        } finally {
            reader.releaseLock();
        }
    },
};