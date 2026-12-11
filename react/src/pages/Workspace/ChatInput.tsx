import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@iconify/react/dist/iconify.js';

interface ChatInputProps {
    input: string;
    onInputChange: (v: string) => void;
    sending: boolean;
    onSend: () => void;
}

export default function ChatInput({ input, onInputChange, sending, onSend }: ChatInputProps) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const canSend = input.trim().length > 0 && !sending;

    const autoGrow = () => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (canSend) onSend();
        }
    };

    return (
        <div className="border-t border-secondary/20 px-6 py-4">
            <div className="mx-auto w-full max-w-4xl rounded-2xl border border-secondary/20 bg-white p-3 shadow-sm transition-colors focus-within:border-primary/50 dark:bg-dark">
                <textarea
                    ref={textareaRef}
                    value={input}
                    rows={2}
                    placeholder="Ask about payroll, T4s or remittances"
                    aria-label="Message"
                    onChange={(e) => {
                        onInputChange(e.target.value);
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
                        <span className="text-sm text-muted-foreground">
                            T4 {new Date().getFullYear()}
                        </span>
                        <button
                            type="button"
                            aria-label="Send"
                            disabled={!canSend}
                            onClick={onSend}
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
        </div>
    );
}
