import type { ChatMessage } from '../WorkspacePage';

export default function MessageItem({ message }: { message: ChatMessage }) {
    if (message.isUser) {
        return (
            <div className="mb-4 flex justify-end">
                <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-2 text-white">
                    {message.text}
                </div>
            </div>
        );
    }
    return (
        <div className="mb-4 flex justify-start">
            <div className="max-w-[80%] rounded-2xl bg-muted/40 px-4 py-3 text-[#172033] dark:text-white">
                {message.isThinking && !message.answer && (
                    <div className="text-sm text-muted-foreground">thinking…</div>
                )}
                {(message.progressNodes ?? []).map((node, i) => (
                    <div key={i} className="text-xs text-muted-foreground">
                        progress: {node}
                    </div>
                ))}
                {message.answer && <div className="mt-1 whitespace-pre-wrap">{message.answer}</div>}
            </div>
        </div>
    );
}