import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@iconify/react/dist/iconify.js';
import quickStarts from 'src/assets/json/quick_starts.json';

/**
 * Overview (homepage)
 *
 * Chat-style entry point for the Canadian payroll (T4) workspace:
 *  - greeting
 *  - prompt box  ( "+" = future data injection entry, send = disabled until there is input )
 *  - quick-start chips that pre-fill the prompt box
 */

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

const Overview = () => {
    const [value, setValue] = useState('');
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const greeting = useMemo(getGreeting, []);
    const taxYear = new Date().getFullYear();
    const canSend = value.trim().length > 0;

    const autoGrow = () => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    };

    const applyPrompt = (prompt: string) => {
        setValue(prompt);
        // Wait for the value to render, then size and focus the box.
        requestAnimationFrame(() => {
            autoGrow();
            const el = textareaRef.current;
            el?.focus();
            el?.setSelectionRange(prompt.length, prompt.length);
        });
    };

    const handleSubmit = () => {
        if (!canSend) return;
        const message = value.trim();

        // TODO: send `message` to the payroll assistant / route to the matching workflow.
        void message;

        setValue('');
        requestAnimationFrame(autoGrow);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        // Enter sends, Shift+Enter inserts a new line.
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            handleSubmit();
        }
    };

    return (
        <div className="mx-auto flex min-h-[70vh] w-full max-w-3xl flex-col items-center justify-center gap-8 px-4 py-10">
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
                    {/* Future entry point for data injection (CSV, timesheets, ROE, etc.) */}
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
                            onClick={handleSubmit}
                            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                                canSend
                                    ? 'bg-primary text-white hover:bg-primary/90'
                                    : 'cursor-not-allowed bg-muted text-muted-foreground opacity-60'
                            }`}
                        >
                            <Icon icon="mdi:arrow-up" className="h-5 w-5" />
                        </button>
                    </div>
                </div>
            </div>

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
    );
};

export default Overview;
