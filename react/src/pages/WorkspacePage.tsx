import { useEffect, useRef, useState } from 'react';
import { Icon } from '@iconify/react/dist/iconify.js';
import { aiAPI } from 'src/core/ai-api';
import WelcomeScreen from './Workspace/WelcomeScreen';
import MessageItem from './Workspace/MessageItem';
import ChatInput from './Workspace/ChatInput';
import LiveEvidencePanel from 'src/components/LiveEvidencePanel';
import LeftNav from './Workspace/LeftNav';

export type RunStatus = 'idle' | 'running' | 'done' | 'error';

export interface ChatMessage {
    id: string;
    runId?: string;
    text: string;
    isUser: boolean;
    isThinking?: boolean;
    status?: string;
    answer?: string;
    route?: string;
    progressNodes?: string[];
    runTimeline?: any[];
    ragTrace?: any | null;
}

const WorkspacePage = () => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [runState, setRunState] = useState<any | null>(null);
    const [eventError, setEventError] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = containerRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [messages]);

    const sendMessage = async () => {
        const text = input.trim();
        if (!text || sending) return;
        setInput('');
        setSending(true);
        setEventError('');

        const userMsg: ChatMessage = { id: `u_${Date.now()}`, text, isUser: true };
        const botId = `a_${Date.now()}`;
        const botMsg: ChatMessage = {
            id: botId,
            text: '',
            isUser: false,
            isThinking: true,
            status: 'running',
            progressNodes: [],
        };
        setMessages((prev) => [...prev, userMsg, botMsg]);

        try {
            await aiAPI.postRequest(text, (event, data) => {
                setMessages((prev) =>
                    prev.map((m) => {
                        if (m.id !== botId) return m;
                        if (event === 'run.created') {
                            return { ...m, runId: String(data.request_id ?? '') };
                        }
                        if (event === 'planner.started') {
                            return {
                                ...m,
                                progressNodes: [...(m.progressNodes ?? []), String(data.node ?? '')],
                            };
                        }
                        if (event === 'message.completed') {
                            return {
                                ...m,
                                answer: String(data.answer ?? ''),
                                route: String(data.route ?? ''),
                                text: String(data.answer ?? ''),
                            };
                        }
                        if (event === 'run.completed') {
                            return { ...m, isThinking: false, status: 'completed' };
                        }
                        if (event === 'run.cancelled') {
                            return { ...m, isThinking: false, status: 'cancelled' };
                        }
                        return m;
                    }),
                );
            });
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            setEventError(msg);
            setMessages((prev) =>
                prev.map((m) =>
                    m.id === botId ? { ...m, isThinking: false, status: 'failed' } : m,
                ),
            );
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="chat-workspace flex min-h-screen w-full">
            {/* 左：固定导航 */}
            <LeftNav />

            {/* 中：对话区 */}
            <section className="chat-area flex min-w-0 flex-1 flex-col">
                <header className="chat-header flex items-center justify-between px-6 py-4 border-b border-secondary/20">
                    <div className="header-info">
                        <h1 className="text-lg font-semibold text-[#172033] dark:text-white">
                            {messages.length ? 'Knowledge Chat' : 'New chat'}
                        </h1>
                        <span className="header-status-line text-sm text-muted-foreground">
                            <span className="status-dot" />
                            <span>{sending ? 'veriRAG is thinking' : 'veriRAG is online'}</span>
                            <span>·</span>
                            <span>Context synced</span>
                        </span>
                    </div>
                </header>

                <div className="chat-container flex-1 overflow-y-auto px-6 py-4" ref={containerRef}>
                    {messages.length === 0 ? (
                        <WelcomeScreen onPick={(prompt) => setInput(prompt)} />
                    ) : (
                        messages.map((m) => <MessageItem key={m.id} message={m} />)
                    )}
                </div>

                <ChatInput
                    input={input}
                    onInputChange={setInput}
                    sending={sending}
                    onSend={() => void sendMessage()}
                />
            </section>

            {/* 右：证据面板 */}
            <LiveEvidencePanel
                threadId=""
                messages={messages as any}
                runState={runState}
                isSending={sending}
                eventError={eventError}
                onSourceClick={() => {}}
            />
        </div>
    );
};

export default WorkspacePage;