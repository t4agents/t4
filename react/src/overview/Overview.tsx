import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@iconify/react/dist/iconify.js';
import quickStarts from 'src/assets/json/quick_starts.json';
import { sseAPI } from 'src/core/api_sse';
import KnowledgeNetworksPanel from '../_layouts/rightpane/KnowledgeNetworksPanel';

type QuickStart = {
    label: string;
    icon: string;
    prompt: string;
};

const QUICK_STARTS: QuickStart[] = quickStarts;

const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Morning';
    if (hour < 18) return 'Afternoon';
    return 'Evening';
};

type RunStatus = 'idle' | 'running' | 'done' | 'error';
type Result = { route?: string; answer?: string };

const Overview = () => {
    const [value, setValue] = useState('');
    const [status, setStatus] = useState<RunStatus>('idle');
    const [progress, setProgress] = useState<string[]>([]);
    const [result, setResult] = useState<Result | null>(null);
    const [error, setError] = useState<string | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const greeting = useMemo(getGreeting, []);
    const taxYear = new Date().getFullYear();
    const canSend = value.trim().length > 0 && status !== 'running';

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

        setValue('');
        requestAnimationFrame(autoGrow);

        setStatus('running');
        setProgress([]);
        setResult(null);
        setError(null);

        try {
            await sseAPI.postRequest(message, (event, data) => {
                switch (event) {
                    case 'run.started':
                        break;
                    case 'planner.started':
                        setProgress((prev) => [...prev, String(data.node ?? '')]);
                        break;
                    case 'message.completed':
                        setResult(data as Result);
                        break;
                    case 'run.completed':
                        setStatus('done');
                        break;
                    case 'run.cancelled':
                        setStatus('error');
                        setError('cancelled');
                        break;
                    default:
                        break;
                }
            });
            setStatus((s) => (s === 'running' ? 'done' : s));
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setStatus('error');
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
            <section className="flex h-full min-w-0 flex-1 flex-col">
                <div className="flex-1 overflow-y-auto px-4 py-10 flex flex-col items-center justify-center">
                    <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8">
                        <h1 className="text-center text-3xl font-semibold tracking-normal text-[#172033] dark:text-white sm:text-4xl">
                            {greeting}, how are things?
                        </h1>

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

                        {(status !== 'idle' || progress.length > 0 || result || error) && (
                            <div className="w-full space-y-2 rounded-2xl border border-secondary/20 bg-white p-4 text-sm dark:bg-dark">
                                {status === 'running' && <div className="text-muted-foreground">running…</div>}
                                {progress.map((node, i) => (
                                    <div key={i} className="text-[#172033] dark:text-white">
                                        progress: {node}
                                    </div>
                                ))}
                                {result && (
                                    <div className="rounded-lg bg-muted/40 p-3">
                                        <div className="text-xs text-muted-foreground">via {result.route ?? 'default'}</div>
                                        <div className="mt-1 whitespace-pre-wrap text-[#172033] dark:text-white">
                                            {result.answer}
                                        </div>
                                    </div>
                                )}
                                {error && <div className="text-red-600">error: {error}</div>}
                            </div>
                        )}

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
                    </div>
                </div>
            </section>

            <div className="hidden lg:block w-[300px] shrink-0 h-full">
                <KnowledgeNetworksPanel
                    status={status}
                    progress={progress}
                    route={result?.route}
                    error={error}
                />
            </div>
        </div>
    );
};

export default Overview;