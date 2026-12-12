import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@iconify/react/dist/iconify.js';
import quickStarts from 'src/assets/json/quick_starts.json';
import { sseAPI, type AiStreamEventMetadata } from 'src/core/api_sse';
import KnowledgeNetworksPanel, { type RunFlowItem } from '../_layouts/rightpane/KnowledgeNetworksPanel';

type QuickStart = {
    label: string;
    icon: string;
    prompt: string;
};

const QUICK_STARTS: QuickStart[] = quickStarts;

const WORKSPACE_TOOLS = [
    { label: 'Smart Chat', icon: 'mdi:message-processing-outline' },
    { label: 'Knowledge Base', icon: 'mdi:book-open-variant' },
    { label: 'Web Research', icon: 'mdi:web' },
    { label: 'SQL Assistant', icon: 'mdi:database' },
    { label: 'Code Sandbox', icon: 'mdi:console-line' },
];

const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Morning';
    if (hour < 18) return 'Afternoon';
    return 'Evening';
};

type RunStatus = 'idle' | 'running' | 'done' | 'error';
type Result = { route?: string; answer?: string; [key: string]: unknown };
type ConversationTurn = {
    id: string;
    question: string;
    answer: string;
    pending: boolean;
    error: string | null;
};

const eventText = (data: Record<string, unknown>, ...keys: string[]) => {
    for (const key of keys) {
        const value = data[key];
        if (typeof value === 'string' && value.trim()) return value;
    }
    return null;
};

function toRunFlowItem(
    event: string,
    data: Record<string, unknown>,
    metadata: AiStreamEventMetadata,
): RunFlowItem | null {
    const id = metadata.eventId ?? `${metadata.sequence ?? Date.now()}-${event}`;
    const toolName = eventText(data, 'tool_name', 'tool', 'name');

    switch (event) {
        case 'run.created':
            return { id, title: 'Run created', status: 'completed' };
        case 'run.started':
            return { id, title: 'Started', status: 'completed' };
        case 'planner.started':
            return {
                id,
                title: eventText(data, 'node') ?? 'Planning step',
                status: 'running',
            };
        case 'planner.completed':
            return {
                id,
                title: 'Planning completed',
                detail: eventText(data, 'node', 'route') ?? undefined,
                status: 'completed',
            };
        case 'tool.started':
            return { id, title: toolName ?? 'Tool started', status: 'running' };
        case 'tool.completed':
            return { id, title: toolName ?? 'Tool completed', status: 'completed' };
        case 'tool.failed':
            return {
                id,
                title: toolName ?? 'Tool failed',
                detail: eventText(data, 'message') ?? undefined,
                status: 'failed',
            };
        case 'message.completed':
            return { id, title: 'Answer generated', status: 'completed' };
        case 'run.completed':
            return { id, title: 'Run completed', status: 'completed' };
        case 'run.failed':
            return {
                id,
                title: 'Run failed',
                detail: eventText(data, 'message') ?? undefined,
                status: 'failed',
            };
        case 'run.cancelled':
            return { id, title: 'Run cancelled', status: 'failed' };
        case 'warning.created':
            return {
                id,
                title: eventText(data, 'message') ?? 'Warning',
                status: 'warning',
            };
        default:
            return null;
    }
}

function closeRunningSteps(
    items: RunFlowItem[],
    status: 'completed' | 'failed',
): RunFlowItem[] {
    return items.map((item): RunFlowItem =>
        item.status === 'running' ? { ...item, status } : item,
    );
}

const Overview = () => {
    const [value, setValue] = useState('');
    const [status, setStatus] = useState<RunStatus>('idle');
    const [turns, setTurns] = useState<ConversationTurn[]>([]);
    const [timeline, setTimeline] = useState<RunFlowItem[]>([]);
    const [runId, setRunId] = useState<string | null>(null);
    const [durationMs, setDurationMs] = useState<number | null>(null);
    const [result, setResult] = useState<Result | null>(null);
    const [error, setError] = useState<string | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const conversationEndRef = useRef<HTMLDivElement>(null);

    const greeting = useMemo(getGreeting, []);
    const taxYear = new Date().getFullYear();
    const canSend = value.trim().length > 0 && status !== 'running';

    useEffect(() => {
        conversationEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [turns]);

    const autoGrow = () => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    };

    const applyPrompt = (prompt: string) => {
        setValue(prompt);
        requestAnimationFrame(() => {
            autoGrow();
            const el = textareaRef.current;
            el?.focus();
            el?.setSelectionRange(prompt.length, prompt.length);
        });
    };

    const handleSubmit = async () => {
        if (!canSend) return;
        const message = value.trim();
        const turnId = crypto.randomUUID();
        const startedAt = Date.now();
        let terminalEventReceived = false;
        const updateTurn = (changes: Partial<ConversationTurn>) => {
            setTurns((previous) =>
                previous.map((turn) => (turn.id === turnId ? { ...turn, ...changes } : turn)),
            );
        };

        setValue('');
        requestAnimationFrame(autoGrow);

        setTurns((previous) => [
            ...previous,
            { id: turnId, question: message, answer: '', pending: true, error: null },
        ]);
        setStatus('running');
        setTimeline([]);
        setRunId(null);
        setDurationMs(null);
        setResult(null);
        setError(null);

        try {
            await sseAPI.postRequest(message, (event, data, metadata) => {
                if (metadata.runId) setRunId(metadata.runId);
                const flowItem = toRunFlowItem(event, data, metadata);
                if (flowItem) {
                    setTimeline((previous) => {
                        const completed = event === 'run.completed';
                        const failed = event === 'run.failed' || event === 'run.cancelled';
                        const updated =
                            completed
                                ? closeRunningSteps(previous, 'completed')
                                : failed
                                  ? closeRunningSteps(previous, 'failed')
                                  : previous;
                        return [...updated, flowItem];
                    });
                }

                switch (event) {
                    case 'run.started':
                        break;
                    case 'planner.started':
                        break;
                    case 'message.delta': {
                        const delta = eventText(data, 'delta', 'text', 'content');
                        if (delta) {
                            setTurns((previous) =>
                                previous.map((turn) =>
                                    turn.id === turnId ? { ...turn, answer: turn.answer + delta } : turn,
                                ),
                            );
                        }
                        break;
                    }
                    case 'message.completed': {
                        setResult(data as Result);
                        const answer = eventText(data, 'answer', 'text', 'content');
                        if (answer !== null) updateTurn({ answer });
                        break;
                    }
                    case 'run.completed':
                        terminalEventReceived = true;
                        setStatus('done');
                        setDurationMs(Date.now() - startedAt);
                        updateTurn({ pending: false });
                        break;
                    case 'run.cancelled':
                        terminalEventReceived = true;
                        setStatus('error');
                        setError('cancelled');
                        setDurationMs(Date.now() - startedAt);
                        updateTurn({ pending: false, error: 'Request cancelled.' });
                        break;
                    case 'run.failed': {
                        terminalEventReceived = true;
                        const message = eventText(data, 'message') ?? 'Run failed.';
                        setStatus('error');
                        setError(message);
                        setDurationMs(Date.now() - startedAt);
                        updateTurn({ pending: false, error: message });
                        break;
                    }
                    default:
                        break;
                }
            });
            if (!terminalEventReceived) {
                setStatus('done');
                setDurationMs(Date.now() - startedAt);
                updateTurn({ pending: false });
                setTimeline((previous) => [
                    ...closeRunningSteps(previous, 'completed'),
                    { id: `run-completed-${turnId}`, title: 'Run completed', status: 'completed' },
                ]);
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            setError(message);
            setStatus('error');
            setDurationMs(Date.now() - startedAt);
            updateTurn({ pending: false, error: message });
            if (!terminalEventReceived) {
                setTimeline((previous) => [
                    ...closeRunningSteps(previous, 'failed'),
                    {
                        id: `run-failed-${turnId}`,
                        title: 'Run failed',
                        detail: message,
                        status: 'failed',
                    },
                ]);
            }
        }
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void handleSubmit();
        }
    };

    return (
        <div className="flex h-full w-full overflow-hidden">
            <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
                <header className="sticky top-0 z-10 flex h-20 shrink-0 items-center justify-between gap-3 border-b border-secondary/20 bg-white px-6 py-4 dark:bg-dark">
                    <div>
                        <h2 className="text-base font-semibold text-[#172033] dark:text-white">
                            {turns.length > 0 ? 'Knowledge Chat' : 'New chat'}
                        </h2>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                            veriRAG is online · Context synced
                        </p>
                    </div>
                    <span
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-secondary/20 text-muted-foreground"
                        aria-hidden="true"
                    >
                        <Icon icon="mdi:history" className="h-5 w-5" />
                    </span>
                </header>

                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
                    {turns.length === 0 ? (
                        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-8 py-10">
                            <h1 className="text-center text-3xl font-semibold tracking-normal text-[#172033] dark:text-white sm:text-4xl">
                                {greeting}, how are things?
                            </h1>

                            <div className="flex flex-wrap items-center justify-center gap-2">
                                {QUICK_STARTS.map((item) => (
                                    <button
                                        key={item.label}
                                        type="button"
                                        onClick={() => applyPrompt(item.prompt)}
                                        className="flex items-center gap-1.5 rounded-lg bg-muted/60 px-3 py-1.5 text-sm text-[#172033] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 dark:text-white"
                                    >
                                        <Icon icon={item.icon} className="h-4 w-4" />
                                        {item.label}
                                    </button>
                                ))}
                            </div>

                            <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                                {WORKSPACE_TOOLS.map((tool) => (
                                    <div
                                        key={tool.label}
                                        className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-xl border border-secondary/20 bg-white px-3 py-3 text-center dark:bg-dark"
                                    >
                                        <Icon icon={tool.icon} className="h-5 w-5 text-primary" />
                                        <span className="text-sm font-medium text-[#172033] dark:text-white">
                                            {tool.label}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div
                            className="mx-auto w-full max-w-3xl space-y-6 py-6"
                            role="log"
                            aria-live="polite"
                            aria-label="Conversation"
                        >
                            {turns.map((turn) => (
                                <article key={turn.id} className="space-y-4">
                                    <div className="flex justify-end">
                                        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl border border-primary/10 bg-primary/10 px-4 py-3 text-sm text-[#172033] dark:text-white">
                                            {turn.question}
                                        </p>
                                    </div>
                                    <div className="flex justify-start">
                                        <div className="max-w-[85%] rounded-2xl border border-secondary/20 bg-white p-4 text-sm text-[#172033] shadow-sm dark:bg-dark dark:text-white">
                                            {turn.answer && (
                                                <p className="whitespace-pre-wrap">{turn.answer}</p>
                                            )}
                                            {turn.pending && !turn.answer && (
                                                <div className="flex items-center gap-2 text-muted-foreground">
                                                    <Icon icon="mdi:loading" className="h-4 w-4 animate-spin" />
                                                    Thinking…
                                                </div>
                                            )}
                                            {turn.error && (
                                                <p className="whitespace-pre-wrap text-error" role="alert">
                                                    {turn.error}
                                                </p>
                                            )}
                                            {!turn.pending && !turn.answer && !turn.error && (
                                                <p className="text-muted-foreground">
                                                    The agent completed without a response.
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </article>
                            ))}
                            <div ref={conversationEndRef} />
                        </div>
                    )}
                </div>

                <div className="w-full shrink-0 px-4 pb-6">
                    <div className="mx-auto w-full max-w-3xl">
                        <div className="w-full rounded-2xl border border-secondary/20 bg-white p-3 shadow-sm transition-colors focus-within:border-primary/50 dark:bg-dark">
                            <textarea
                                ref={textareaRef}
                                value={value}
                                rows={2}
                                placeholder="Ask about payroll, T4s or remittances"
                                aria-label="Message"
                                onChange={(event) => {
                                    setValue(event.target.value);
                                    autoGrow();
                                }}
                                onKeyDown={handleKeyDown}
                                className="block max-h-60 w-full resize-none bg-transparent px-2 py-1.5 text-base text-[#172033] outline-none placeholder:text-muted-foreground dark:text-white"
                            />

                            <div className="mt-2 flex items-center justify-between gap-3">
                                <button
                                    type="button"
                                    aria-label="Add data"
                                    title="Add data (coming soon)"
                                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-[#172033] dark:hover:text-white"
                                >
                                    <Icon icon="mdi:plus" className="h-5 w-5" />
                                </button>

                                <div className="flex items-center gap-3">
                                    <span className="text-sm text-muted-foreground">T4 {taxYear}</span>
                                    <button
                                        type="button"
                                        aria-label="Send"
                                        disabled={!canSend}
                                        onClick={() => void handleSubmit()}
                                        className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${canSend
                                            ? 'bg-primary text-white hover:bg-primary/90'
                                            : 'cursor-not-allowed bg-muted text-muted-foreground opacity-60'
                                            }`}
                                    >
                                        <Icon icon="mdi:arrow-up" className="h-5 w-5" />
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span>veriRAG · Credible knowledge desk</span>
                            <span>Enter Send · Shift + Enter New line</span>
                        </div>
                    </div>
                </div>
            </section>

            <div className="hidden lg:block w-[300px] shrink-0 h-full">
                <KnowledgeNetworksPanel
                    status={status}
                    timeline={timeline}
                    runId={runId}
                    durationMs={durationMs}
                    result={result}
                    error={error}
                />
            </div>
        </div>
    );
};

export default Overview;