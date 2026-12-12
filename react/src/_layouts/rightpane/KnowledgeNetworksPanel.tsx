import { Icon } from '@iconify/react/dist/iconify.js';

type RunStatus = 'idle' | 'running' | 'done' | 'error';

interface KnowledgeNetworksPanelProps {
    status: RunStatus;
    progress: string[];
    result: { route?: string; answer?: string } | null;
    error: string | null;
}

const statusDetails: Record<RunStatus, { label: string; icon: string; className: string }> = {
    idle: {
        label: 'Stand by.',
        icon: 'mdi:check-circle',
        className: 'bg-success/10 text-success',
    },
    running: {
        label: 'Working',
        icon: 'mdi:loading',
        className: 'bg-primary/10 text-primary',
    },
    done: {
        label: 'Ready',
        icon: 'mdi:check-circle',
        className: 'bg-success/10 text-success',
    },
    error: {
        label: 'Needs attention',
        icon: 'mdi:alert-circle',
        className: 'bg-error/10 text-error',
    },
};

function NetworkIllustration() {
    return (
        <div
            className="relative mb-6 flex h-44 w-44 items-center justify-center"
            aria-hidden="true"
        >
            <div className="absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(93,135,255,0.12),rgba(19,222,185,0.05)_58%,transparent_72%)]" />
            <div className="absolute left-9 top-10 h-px w-20 rotate-[28deg] bg-primary/20" />
            <div className="absolute right-8 top-16 h-px w-16 -rotate-[34deg] bg-success/30" />
            <div className="absolute bottom-10 left-12 h-px w-20 -rotate-[20deg] bg-info/20" />

            <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-primary/10 bg-white text-primary shadow-md dark:bg-dark">
                <Icon icon="mdi:graph-outline" className="h-10 w-10" />
            </div>
            <span className="absolute left-3 top-8 flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-info shadow-sm dark:bg-dark">
                <Icon icon="mdi:file-document-outline" className="h-5 w-5" />
            </span>
            <span className="absolute right-3 top-12 flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-success shadow-sm dark:bg-dark">
                <Icon icon="mdi:database-outline" className="h-5 w-5" />
            </span>
            <span className="absolute bottom-7 left-7 flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-primary shadow-sm dark:bg-dark">
                <Icon icon="mdi:sparkles" className="h-5 w-5" />
            </span>
            <span className="absolute bottom-5 right-7 flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-info shadow-sm dark:bg-dark">
                <Icon icon="mdi:source-branch" className="h-5 w-5" />
            </span>
        </div>
    );
}

export default function KnowledgeNetworksPanel({
    status,
    progress,
    result,
    error,
}: KnowledgeNetworksPanelProps) {
    const statusDetail = statusDetails[status];
    const progressOutput = progress.length > 0 && (
        <div className="mt-5 space-y-3">
            {progress.map((step, index) => (
                <div key={`${step}:${index}`} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Icon icon="mdi:circle-small" className="h-4 w-4" />
                    </span>
                    <span className="text-xs text-[#172033] dark:text-white">{step}</span>
                </div>
            ))}
        </div>
    );

    return (
        <aside className="fixed right-0 top-0 z-50 hidden h-screen w-[300px] shrink-0 flex-col overflow-y-auto border-l border-secondary/20 bg-white dark:bg-dark lg:flex">
            <header className="flex items-start justify-between gap-3 border-b border-secondary/20 px-5 py-4">
                <div>
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-success">
                        Live evidence
                    </span>
                    <h2 className="mt-1 text-base font-semibold text-[#172033] dark:text-white">
                        Knowledge Networks
                    </h2>
                </div>
                <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium ${statusDetail.className}`}
                    role="status"
                >
                    <Icon
                        icon={statusDetail.icon}
                        className={`h-3.5 w-3.5 ${status === 'running' ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                    />
                    {statusDetail.label}
                </span>
            </header>

            <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
                <NetworkIllustration />

                {status === 'idle' && (
                    <>
                        <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                            Wait for a question.
                        </h3>
                        <p className="mt-2 max-w-[230px] text-xs leading-5 text-muted-foreground">
                            Retrieval steps, evidence confidence and references will appear here
                            when available.
                        </p>
                    </>
                )}

                {status === 'running' && (
                    <section className="w-full text-left" aria-live="polite">
                        <h3 className="text-center text-sm font-semibold text-[#172033] dark:text-white">
                            Following your question
                        </h3>
                        <p className="mt-2 text-center text-xs leading-5 text-muted-foreground">
                            Live retrieval activity will appear here as it arrives.
                        </p>
                        {progressOutput || (
                            <div className="mt-5 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                                <Icon icon="mdi:loading" className="h-4 w-4 animate-spin" />
                                Waiting for retrieval steps…
                            </div>
                        )}
                    </section>
                )}

                {status === 'done' && (
                    <section className="w-full text-left" aria-live="polite">
                        <h3 className="text-center text-sm font-semibold text-[#172033] dark:text-white">
                            Answer ready.
                        </h3>
                        <p className="mt-2 text-center text-xs leading-5 text-muted-foreground">
                            {result?.route
                                ? `Completed with ${result.route}.`
                                : 'The response has completed.'}
                        </p>
                        {result?.answer && (
                            <div className="mt-5 rounded-lg bg-muted/40 p-3 text-xs leading-5 text-[#172033] dark:text-white">
                                <div className="whitespace-pre-wrap">{result.answer}</div>
                            </div>
                        )}
                        {progressOutput}
                    </section>
                )}

                {status === 'error' && (
                    <section className="w-full text-left" aria-live="polite">
                        <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                            Request not completed.
                        </h3>
                        <p className="mt-2 max-w-[230px] break-words text-xs leading-5 text-error">
                            {error || 'An unexpected error occurred.'}
                        </p>
                        {progressOutput}
                    </section>
                )}
            </div>
        </aside>
    );
}
