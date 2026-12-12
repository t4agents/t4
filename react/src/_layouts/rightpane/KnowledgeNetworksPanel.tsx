import { Icon } from '@iconify/react/dist/iconify.js';

type RunStatus = 'idle' | 'running' | 'done' | 'error';
export type RunFlowStatus = 'running' | 'completed' | 'failed' | 'warning';

export interface RunFlowItem {
    id: string;
    title: string;
    detail?: string;
    status: RunFlowStatus;
}

interface KnowledgeNetworksPanelProps {
    status: RunStatus;
    timeline: RunFlowItem[];
    runId: string | null;
    durationMs: number | null;
    result: { route?: string; answer?: string; [key: string]: unknown } | null;
    error: string | null;
}

interface EvidenceSource {
    title: string;
    detail?: string;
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
        label: 'Completed',
        icon: 'mdi:check-circle',
        className: 'bg-success/10 text-success',
    },
    error: {
        label: 'Needs attention',
        icon: 'mdi:alert-circle',
        className: 'bg-error/10 text-error',
    },
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;

const stringValue = (value: unknown): string | null => {
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
    return null;
};

function getEvidenceSources(result: KnowledgeNetworksPanelProps['result']): EvidenceSource[] {
    if (!result) return [];
    const trace = asRecord(result.rag_trace) ?? asRecord(result.ragTrace);
    const rawSources = [
        result.citations,
        result.references,
        result.evidence,
        result.retrieved_chunks,
        trace?.retrieved_chunks,
    ].find(Array.isArray);
    if (!Array.isArray(rawSources)) return [];

    return rawSources.flatMap((source): EvidenceSource[] => {
        const record = asRecord(source);
        if (!record) {
            const title = stringValue(source);
            return title ? [{ title }] : [];
        }

        const title =
            stringValue(record.filename) ??
            stringValue(record.title) ??
            stringValue(record.source) ??
            stringValue(record.url) ??
            stringValue(record.name) ??
            stringValue(record.label);
        if (!title) return [];
        const page = typeof record.page_number === 'number' ? `Page ${record.page_number}` : null;
        const detail = page ?? stringValue(record.url) ?? undefined;
        return [{ title, detail }];
    });
}

function getConfidence(result: KnowledgeNetworksPanelProps['result']): number | null {
    if (!result) return null;
    const trace = asRecord(result.rag_trace) ?? asRecord(result.ragTrace);
    const raw = result.evidence_confidence ?? trace?.evidence_confidence;
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
    if (!Number.isFinite(value)) return null;
    return Math.max(0, Math.min(100, Math.round(value <= 1 ? value * 100 : value)));
}

function formatDuration(durationMs: number | null): string | null {
    if (durationMs === null) return null;
    return durationMs < 1000
        ? `${Math.round(durationMs)}ms`
        : `${(durationMs / 1000).toFixed(1)}s`;
}

function flowIcon(status: RunFlowStatus): string {
    if (status === 'running') return 'mdi:loading';
    if (status === 'completed') return 'mdi:check';
    if (status === 'failed') return 'mdi:close';
    return 'mdi:alert';
}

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
    timeline,
    runId,
    durationMs,
    result,
    error,
}: KnowledgeNetworksPanelProps) {
    const statusDetail = statusDetails[status];
    const sources = getEvidenceSources(result);
    const confidence = getConfidence(result);
    const duration = formatDuration(durationMs);

    return (
        <aside className="fixed right-0 top-0 z-50 hidden h-screen w-[300px] shrink-0 flex-col overflow-y-auto border-l border-secondary/20 bg-white dark:bg-dark lg:flex">
            <header className="flex h-20 shrink-0 items-center justify-between border-b border-secondary/20 px-5">
                <span className="whitespace-nowrap text-xs font-semibold uppercase tracking-[0.12em] text-success">
                    Live evidence
                </span>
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

            {status === 'idle' ? (
                <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
                    <NetworkIllustration />
                    <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                        Wait for a question.
                    </h3>
                    <p className="mt-2 max-w-[230px] text-xs leading-5 text-muted-foreground">
                        Retrieval steps, evidence confidence and references will appear here
                        when available.
                    </p>
                </div>
            ) : (
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
                    <section className="rounded-xl border border-secondary/20 p-3">
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-semibold text-[#172033] dark:text-white">
                                    This time, Agent Run
                                </h3>
                                {runId && (
                                    <span className="text-xs text-muted-foreground">
                                        {runId.replace(/^run_/, '').slice(-8)}
                                    </span>
                                )}
                            </div>
                            {duration && (
                                <span className="shrink-0 text-xs text-muted-foreground">{duration}</span>
                            )}
                        </div>

                        <div className="space-y-3">
                            {timeline.length > 0 ? (
                                timeline.map((item) => (
                                    <div key={item.id} className="flex items-start gap-2">
                                        <span
                                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                                                item.status === 'running'
                                                    ? 'bg-primary/10 text-primary'
                                                    : item.status === 'failed'
                                                      ? 'bg-error/10 text-error'
                                                      : item.status === 'warning'
                                                        ? 'bg-warning/10 text-warning'
                                                        : 'bg-success/10 text-success'
                                            }`}
                                        >
                                            <Icon
                                                icon={flowIcon(item.status)}
                                                className={`h-3.5 w-3.5 ${item.status === 'running' ? 'animate-spin' : ''}`}
                                                aria-hidden="true"
                                            />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-medium text-[#172033] dark:text-white">
                                                {item.title}
                                            </p>
                                            {item.detail && (
                                                <p className="break-words text-xs text-muted-foreground">
                                                    {item.detail}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Icon icon="mdi:loading" className="h-4 w-4 animate-spin" />
                                    Waiting for run events…
                                </div>
                            )}
                        </div>
                        {error && <p className="mt-3 break-words text-xs text-error">{error}</p>}
                    </section>

                    <section className="flex items-center gap-3 rounded-xl border border-secondary/20 p-3">
                        <div
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
                            style={{
                                background: `conic-gradient(var(--primary, #5d87ff) ${confidence ?? 0}%, #e5e7eb ${confidence ?? 0}% 100%)`,
                            }}
                        >
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-xs font-semibold text-[#172033] dark:bg-dark dark:text-white">
                                {confidence === null ? '—' : `${confidence}%`}
                            </div>
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-xs font-semibold text-[#172033] dark:text-white">
                                Evidence Confidence
                            </h3>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {confidence === null
                                    ? 'This answer is not available.'
                                    : `${sources.length} evidence source${sources.length === 1 ? '' : 's'} found.`}
                            </p>
                        </div>
                    </section>

                    <section>
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold text-[#172033] dark:text-white">
                                References
                            </h3>
                            <span className="text-[11px] text-muted-foreground">
                                {sources.length ? `${sources.length} available` : 'Not quoted'}
                            </span>
                        </div>
                        {sources.length > 0 ? (
                            <div className="space-y-2">
                                {sources.map((source, index) => (
                                    <div
                                        key={`${source.title}:${index}`}
                                        className="rounded-lg border border-secondary/20 p-3"
                                    >
                                        <p className="break-words text-xs font-medium text-[#172033] dark:text-white">
                                            {source.title}
                                        </p>
                                        {source.detail && (
                                            <p className="mt-1 break-words text-xs text-muted-foreground">
                                                {source.detail}
                                            </p>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="rounded-lg border border-dashed border-secondary/30 p-3 text-xs text-muted-foreground">
                                No references available for this answer.
                            </div>
                        )}
                    </section>
                </div>
            )}
        </aside>
    );
}
