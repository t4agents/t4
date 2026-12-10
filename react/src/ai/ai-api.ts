import { apiFetch } from "src/core/apihttp";

export type AiStreamEvent = (event: string, data: Record<string, unknown>) => void;

export const aiAPI = {
    async postRequest(text: string, onEvent: AiStreamEvent): Promise<void> {
        const res = await apiFetch('/ai/post_request', {
            method: 'POST',
            headers: { Accept: 'text/event-stream' },
            body: JSON.stringify({ text })
        });

        if (!res.ok) {
            const details = await res.text().catch(() => '')

            throw new Error(
                `AI request failed: ${res.status} ${res.statusText}${details ? ` - ${details}` : ''}`,
            );
        }
        if (!res.body) { throw new Error('AI empty response body') }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true){
            const { value, done}=await reader.read();
            if (done) break;

            buffer += decoder.decode(value, {stream:true});
            const frames = buffer.split('\n\n');
            buffer = frames.pop()||'';

            for (const frame of frames){
                let event = 'message';
                let data = '';
                for (const line of frame.split('\n')){
                    if (line.startsWith('event:')) event = line.slice(6).trim();
                    if (line.startsWith('data:')) data += line.slice(5).trim();
                }
                if (!data) continue;

                const payload = JSON.parse(data) as Record<string, unknown>;
                if (event ==='error'){throw new Error(String(payload.message || 'Streaming error'));}
                onEvent(event, payload);
            }
        }
    },
};