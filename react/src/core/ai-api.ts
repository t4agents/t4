import { apiFetch, apiFetchT4AI } from "src/core/apihttp";

export type AiStreamEvent = (event: string, data: Record<string, unknown>) => void;

export const aiAPI = {
    async postRequest(text: string, onEvent: AiStreamEvent): Promise<void> {
        // ① 创建 run，拿裸 UUID
        const created = await apiFetchT4AI('/runs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                query: text,
                idempotency_key: crypto.randomUUID(),
                on_disconnect: 'continue',
            }),
        });
        if (!created.ok) {
            const details = await created.text().catch(() => '');
            throw new Error(`Create run failed: ${created.status} ${created.statusText}${details ? ` - ${details}` : ''}`);
        }
        const { run_id } = (await created.json()) as { run_id: string };

        // ② 订阅事件流
        const res = await apiFetchT4AI(`/runs/${run_id}/events`, {
            method: 'GET',
            headers: { Accept: 'text/event-stream' },
        });
        if (!res.ok) {
            const details = await res.text().catch(() => '');
            throw new Error(`Subscribe failed: ${res.status} ${res.statusText}${details ? ` - ${details}` : ''}`);
        }
        if (!res.body) throw new Error('AI empty response body');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
            const frames = buffer.split('\n\n');
            buffer = frames.pop() || '';

            for (const frame of frames) {
                let event = 'message';
                let data = '';
                for (const line of frame.split('\n')) {
                    if (line.startsWith('event:')) event = line.slice(6).trim();
                    else if (line.startsWith('data:')) data += line.slice(5).trimStart();
                }
                if (!data) continue;

                const payload = JSON.parse(data) as Record<string, unknown>;
                // envelope 的 data 字段才是业务数据；type 以 envelope 为准
                const type = typeof payload.type === 'string' ? payload.type : event;
                const inner = (payload.data ?? {}) as Record<string, unknown>;

                if (type === 'run.failed') {
                    throw new Error(String(inner.message || 'Streaming error'));
                }
                onEvent(type, inner);
                if (type === 'run.completed' || type === 'run.cancelled') return;
            }
        }
    },
};