import { useEffect, useState, type CSSProperties } from 'react';

// ─── Types (exported so WorkspacePage can reuse them) ──────────────────────
export interface EvidenceSource {
    filename: string;
    page_number?: number;
    rrf_rank?: number;
    rerank_score?: number | null;
    text?: string;
}

export interface EvidenceTrace {
    tool_used?: boolean;
    retrieval_mode?: string;
    retrieval_pipeline?: string;
    complexity?: string;
    sub_agent_count?: number;
    recall_count?: number | null;
    retrieved_chunks?: EvidenceSource[];
    rerank_applied?: boolean | null;
    rerank_enabled?: boolean | null;
    rerank_model?: string;
    evidence_confidence?: number | null;
}

export interface EvidenceMessage {
    id: string;
    runId?: string;
    text: string;
    isUser: boolean;
    isThinking?: boolean;
    isHitlRequest?: boolean;
    status?: string;
    ragTrace?: EvidenceTrace | null;
    runTimeline?: RunTimelineItem[];
    runActiveDurationMs?: number;
    runActiveStartedAt?: string | null;
}

export interface RunTimelineItem {
    id: string;
    sequence: number;
    kind: string;
    eventType: string;
    status: 'pending' | 'running' | 'completed' | 'warning' | 'failed' | 'denied';
    title: string;
    detail?: string | null;
    timestamp: string;
    toolName?: string | null;
    toolCallId?: string | null;
    durationMs?: number | null;
    resultSize?: number | null;
    guardrailDecision?: string | null;
    guardrailReasonCode?: string | null;
    error?: {
        code: string;
        message: string;
        category?: string;
        stage?: string;
        provider?: string;
        retryable?: boolean;
        retryAfterSeconds?: number;
        requestId?: string;
    } | null;
}

export interface RunEventState {
    runId: string;
    status: string;
    ragTrace?: EvidenceTrace | null;
    timeline: RunTimelineItem[];
    activeDurationMs?: number;
    activeStartedAt?: string | null;
}

interface LiveEvidencePanelProps {
    threadId: string;
    messages: EvidenceMessage[];
    runState: RunEventState | null;
    isSending: boolean;
    eventError: string;
    onSourceClick: (messageId: string, chunkIndex: number) => void;
}

// ─── Safe extractors ────────────────────────────────────────────────────────
function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function asSource(value: unknown): EvidenceSource | null {
    const r = asRecord(value);
    if (!r || typeof r.filename !== 'string') return null;
    return {
        filename: r.filename,
        page_number: typeof r.page_number === 'number' ? r.page_number : undefined,
        rrf_rank: typeof r.rrf_rank === 'number' ? r.rrf_rank : undefined,
        rerank_score:
            typeof r.rerank_score === 'number' || r.rerank_score === null
                ? (r.rerank_score as number | null)
                : undefined,
        text: typeof r.text === 'string' ? r.text : undefined,
    };
}

function asTrace(value: unknown): EvidenceTrace | null {
    const r = asRecord(value);
    if (!r) return null;
    return {
        tool_used: typeof r.tool_used === 'boolean' ? r.tool_used : undefined,
        retrieval_mode: typeof r.retrieval_mode === 'string' ? r.retrieval_mode : undefined,
        retrieval_pipeline:
            typeof r.retrieval_pipeline === 'string' ? r.retrieval_pipeline : undefined,
        complexity: typeof r.complexity === 'string' ? r.complexity : undefined,
        sub_agent_count: typeof r.sub_agent_count === 'number' ? r.sub_agent_count : undefined,
        recall_count:
            typeof r.recall_count === 'number' || r.recall_count === null
                ? (r.recall_count as number | null)
                : undefined,
        retrieved_chunks: Array.isArray(r.retrieved_chunks)
            ? (r.retrieved_chunks.map(asSource).filter((s) => s !== null) as EvidenceSource[])
            : undefined,
        rerank_applied:
            typeof r.rerank_applied === 'boolean' || r.rerank_applied === null
                ? (r.rerank_applied as boolean | null)
                : undefined,
        rerank_enabled:
            typeof r.rerank_enabled === 'boolean' || r.rerank_enabled === null
                ? (r.rerank_enabled as boolean | null)
                : undefined,
        rerank_model: typeof r.rerank_model === 'string' ? r.rerank_model : undefined,
        evidence_confidence:
            typeof r.evidence_confidence === 'number' || r.evidence_confidence === null
                ? (r.evidence_confidence as number | null)
                : undefined,
    };
}

// ─── Formatters ─────────────────────────────────────────────────────────────
function fmtMs(ms: number): string {
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
}

function fmtDuration(ms: number | null | undefined): string {
    if (ms === null || ms === undefined) return '';
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function fmtBytes(b: number): string {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function confidenceText(conf: number | null, sourceCount: number): string {
    if (conf === null) {
        return sourceCount
            ? 'Sources cited; evidence score pending.'
            : 'No evidence score available.';
    }
    if (conf >= 85) return 'Sources highly relevant, no apparent conflicts.';
    if (conf >= 60) return 'Evidence is adequate — check original references alongside.';
    return 'Weak evidence support. Verify carefully.';
}

// ─── Fallback timeline when no live run-state ───────────────────────────────
function fallbackTimeline(
    trace: EvidenceTrace | null,
    sourceCount: number,
    isRunning: boolean,
): RunTimelineItem[] {
    const base = {
        sequence: 1,
        kind: 'retrieval',
        eventType: 'retrieval.progress',
        timestamp: '',
        toolName: null,
        toolCallId: null,
        durationMs: null,
        resultSize: null,
        guardrailDecision: null,
        guardrailReasonCode: null,
        error: null,
    } as const;

    if (!trace) {
        return [
            {
                ...base,
                id: 'answer',
                status: isRunning ? 'running' : 'completed',
                title: isRunning ? 'Connecting to veriRAG Agent' : 'Answer completed',
                detail: isRunning ? 'Preparing to understand the question and choose tools' : 'No retrieval track produced this time',
            },
        ];
    }

    const steps: Array<{ key: string; title: string; detail: string }> = [];
    if (trace.complexity) {
        steps.push({
            key: 'complexity',
            title: 'Intent & complexity',
            detail: trace.complexity === 'complex' ? 'Complex · multi-step' : 'Simple · fast path',
        });
    }
    if (trace.sub_agent_count) {
        steps.push({
            key: 'sub-agents',
            title: 'Parallel sub-questions',
            detail: `${trace.sub_agent_count} sub-agent(s)`,
        });
    }
    if (trace.tool_used || trace.retrieval_mode) {
        const out = trace.retrieved_chunks?.length;
        steps.push({
            key: 'retrieve',
            title: trace.retrieval_mode || 'Knowledge retrieval',
            detail:
                trace.recall_count != null && out !== undefined
                    ? `${trace.recall_count} → ${out} chunks`
                    : trace.retrieval_pipeline || 'Hybrid recall',
        });
    }
    if (trace.rerank_applied || trace.rerank_enabled) {
        steps.push({ key: 'rerank', title: 'Evidence rerank', detail: trace.rerank_model || 'Rerank' });
    }
    steps.push({
        key: 'synthesis',
        title: 'Evidence synthesis',
        detail: sourceCount ? `${sourceCount} source(s) aligned` : 'Answer generated',
    });

    return steps.map((s, i) => ({
        ...base,
        id: `trace:${s.key}`,
        sequence: i + 1,
        status: 'completed' as const,
        title: s.title,
        detail: s.detail,
    }));
}

function iconFor(status: RunTimelineItem['status']): string {
    if (status === 'running') return 'fa-solid fa-spinner fa-spin';
    if (status === 'completed') return 'fa-solid fa-check';
    if (status === 'warning') return 'fa-solid fa-triangle-exclamation';
    if (status === 'denied') return 'fa-solid fa-shield-halved';
    if (status === 'failed') return 'fa-solid fa-xmark';
    return 'fa-regular fa-clock';
}

// ─── Component ──────────────────────────────────────────────────────────────
export default function LiveEvidencePanel({
    threadId,
    messages,
    runState,
    isSending,
    eventError,
    onSourceClick,
}: LiveEvidencePanelProps) {
    const [now, setNow] = useState(() => Date.now());

    const latest = [...messages].reverse().find((m) => !m.isUser && !m.isHitlRequest) || null;
    const runMatches = Boolean(runState && latest?.runId && latest.runId === runState.runId);
    const currentRun = runMatches ? runState : null;
    const trace = asTrace(latest?.ragTrace) || asTrace(currentRun?.ragTrace);
    const sources = trace?.retrieved_chunks ?? [];

    const runBusy =
        currentRun !== null &&
        ['creating', 'queued', 'pending', 'running', 'cancelling'].includes(currentRun.status);

    const isRunning = isSending || Boolean(latest?.isThinking) || runBusy;
    const isWaitingInput =
        latest?.isHitlRequest ||
        latest?.status === 'waiting_input' ||
        currentRun?.status === 'waiting_input';
    const isFailed =
        latest?.status === 'failed' ||
        latest?.status === 'cancelled' ||
        latest?.status === 'incomplete';

    const timeline = currentRun?.timeline.length
        ? currentRun.timeline
        : latest?.runTimeline?.length
          ? latest.runTimeline
          : fallbackTimeline(trace, sources.length, isRunning);

    useEffect(() => {
        if (!isRunning) return;
        const t = window.setInterval(() => setNow(Date.now()), 250);
        return () => window.clearInterval(t);
    }, [isRunning]);

    let totalDuration = 0;
    let recorded = false;
    const recordedMs = currentRun?.activeDurationMs ?? latest?.runActiveDurationMs;
    if (recordedMs !== undefined) {
        totalDuration = Math.max(recordedMs, 0);
        recorded = true;
        const startedAt = currentRun?.activeStartedAt ?? latest?.runActiveStartedAt;
        const ts = startedAt ? Date.parse(startedAt) : Number.NaN;
        if (isRunning && Number.isFinite(ts)) totalDuration += Math.max(now - ts, 0);
    } else {
        totalDuration =
            latest?.runTimeline?.reduce((m, it) => Math.max(m, it.durationMs || 0), 0) ?? 0;
    }

    const raw = trace?.evidence_confidence;
    const confidence =
        raw === null || raw === undefined || !Number.isFinite(Number(raw))
            ? null
            : Math.max(0, Math.min(100, Math.round(Number(raw) <= 1 ? Number(raw) * 100 : Number(raw))));

    const statusLabel = isRunning
        ? 'Running'
        : isWaitingInput
          ? 'Awaiting input'
          : isFailed
            ? 'Not completed'
            : latest
              ? 'Completed'
              : 'Standing by';

    // ── Empty state ────────────────────────────────────────────────────────
    if (!latest && !isRunning) {
        return (
            <aside className="flex w-[360px] shrink-0 flex-col overflow-y-auto border-l border-secondary/20 bg-white p-5 dark:bg-dark">
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                    <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-muted/40">
                        <i className="fa-solid fa-magnifying-glass text-muted-foreground" />
                    </div>
                    <h3 className="text-base font-semibold text-[#172033] dark:text-white">
                        Waiting for a question
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Retrieval steps, evidence confidence and citations appear here in real time.
                    </p>
                </div>
                {eventError && (
                    <p className="mt-4 text-sm text-red-600" role="alert">
                        {eventError}
                    </p>
                )}
            </aside>
        );
    }

    return (
        <aside className="flex w-[360px] shrink-0 flex-col overflow-y-auto border-l border-secondary/20 bg-white dark:bg-dark">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-secondary/20 px-5 py-4">
                <div>
                    <span className="text-xs uppercase tracking-wide text-muted-foreground">
                        Live evidence
                    </span>
                    <h2 className="text-base font-semibold text-[#172033] dark:text-white">
                        Knowledge panel
                    </h2>
                </div>
                <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${
                        isRunning
                            ? 'bg-primary/10 text-primary'
                            : 'bg-muted/60 text-muted-foreground'
                    }`}
                >
                    <i
                        className={isRunning ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-circle-check'}
                        aria-hidden="true"
                    />
                    {statusLabel}
                </span>
            </div>

            <div className="flex-1 space-y-4 p-5">
                {/* Run timeline */}
                <section className="rounded-xl border border-secondary/20 p-4">
                    <div className="mb-3 flex items-center justify-between">
                        <div>
                            <strong className="text-sm text-[#172033] dark:text-white">
                                Agent run
                            </strong>
                            {threadId && (
                                <small className="block text-xs text-muted-foreground">
                                    {threadId.replace('thread_', '').slice(-8)}
                                </small>
                            )}
                        </div>
                        {(recorded || totalDuration > 0) && (
                            <span className="text-xs text-muted-foreground">
                                {fmtMs(totalDuration)}
                            </span>
                        )}
                    </div>

                    <div className="space-y-3">
                        {timeline.map((item) => {
                            const showGuard =
                                item.guardrailDecision === 'DENY' ||
                                item.guardrailDecision === 'REQUIRE_APPROVAL';
                            return (
                                <article key={item.id} className="flex gap-3">
                                    <span
                                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] ${
                                            item.status === 'running'
                                                ? 'bg-primary/15 text-primary'
                                                : 'bg-muted/60 text-muted-foreground'
                                        }`}
                                        aria-hidden="true"
                                    >
                                        <i className={iconFor(item.status)} />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <strong className="block text-sm text-[#172033] dark:text-white">
                                            {item.title}
                                        </strong>
                                        {item.detail && (
                                            <small className="block text-xs text-muted-foreground">
                                                {item.detail}
                                            </small>
                                        )}
                                        {(item.toolName || showGuard) && (
                                            <small className="block text-xs text-muted-foreground">
                                                {item.toolName}
                                                {showGuard &&
                                                    ` · ${
                                                        item.guardrailDecision === 'REQUIRE_APPROVAL'
                                                            ? 'Approval required'
                                                            : 'Policy denied'
                                                    }`}
                                            </small>
                                        )}
                                        {item.error && (
                                            <div className="mt-1 rounded-md bg-red-50 p-2 text-xs text-red-700">
                                                <div>
                                                    {item.error.code}: {item.error.message}
                                                </div>
                                                <details className="mt-1">
                                                    <summary className="cursor-pointer">
                                                        Error details
                                                    </summary>
                                                    <dl className="mt-1 space-y-0.5">
                                                        <div>
                                                            <dt className="inline text-muted-foreground">
                                                                Retryable:{' '}
                                                            </dt>
                                                            <dd className="inline">
                                                                {item.error.retryable ? 'yes' : 'no'}
                                                            </dd>
                                                        </div>
                                                        {item.error.retryAfterSeconds !== undefined && (
                                                            <div>
                                                                <dt className="inline text-muted-foreground">
                                                                    Retry after:{' '}
                                                                </dt>
                                                                <dd className="inline">
                                                                    {item.error.retryAfterSeconds}s
                                                                </dd>
                                                            </div>
                                                        )}
                                                    </dl>
                                                </details>
                                            </div>
                                        )}
                                    </div>
                                    {(item.durationMs !== null || item.resultSize !== null) && (
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {fmtDuration(item.durationMs)}
                                            {item.resultSize !== null &&
                                                `${item.durationMs !== null ? ' · ' : ''}${fmtBytes(item.resultSize ?? 0)}`}
                                        </span>
                                    )}
                                </article>
                            );
                        })}
                    </div>

                    {eventError && (
                        <p className="mt-3 text-xs text-red-600" role="status">
                            Run track unavailable: {eventError}
                        </p>
                    )}
                </section>

                {/* Confidence */}
                <section className="flex items-center gap-4 rounded-xl border border-secondary/20 p-4">
                    <div
                        className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full"
                        style={
                            {
                                background: `conic-gradient(var(--primary, #2563eb) ${
                                    confidence ?? 0
                                }%, #e5e7eb ${confidence ?? 0}% 100%)`,
                            } as CSSProperties
                        }
                    >
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-sm font-semibold text-[#172033] dark:bg-dark dark:text-white">
                            {confidence === null ? '—' : `${confidence}%`}
                        </div>
                    </div>
                    <div className="min-w-0">
                        <strong className="block text-sm text-[#172033] dark:text-white">
                            Evidence confidence
                        </strong>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            {confidenceText(confidence, sources.length)}
                        </p>
                    </div>
                </section>

                {/* Sources */}
                <div className="flex items-center justify-between px-1">
                    <strong className="text-sm text-[#172033] dark:text-white">Citations</strong>
                    <span className="text-xs text-muted-foreground">
                        {sources.length ? `${sources.length} chunk(s)` : 'None yet'}
                    </span>
                </div>

                {sources.length ? (
                    <div className="space-y-2">
                        {sources.slice(0, 5).map((s, i) => (
                            <button
                                key={`${s.filename}:${i}`}
                                type="button"
                                className="flex w-full items-center gap-3 rounded-xl border border-secondary/20 p-3 text-left transition-colors hover:bg-muted/40 disabled:opacity-60"
                                onClick={() => latest && onSourceClick(latest.id, i + 1)}
                                disabled={!latest}
                            >
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
                                    <i className="fa-regular fa-file-lines" aria-hidden="true" />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <strong className="block truncate text-sm text-[#172033] dark:text-white">
                                        {s.filename}
                                    </strong>
                                    <small className="block text-xs text-muted-foreground">
                                        {s.page_number ? `Page ${s.page_number} · ` : ''}
                                        RRF #{s.rrf_rank || i + 1}
                                    </small>
                                </span>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                    {s.rerank_score === null || s.rerank_score === undefined
                                        ? '—'
                                        : Number(s.rerank_score).toFixed(2)}
                                </span>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className="flex items-center gap-2 rounded-xl border border-dashed border-secondary/30 p-4 text-xs text-muted-foreground">
                        <i className="fa-solid fa-route" aria-hidden="true" />
                        <span>
                            {trace?.tool_used === false
                                ? 'Direct answer — no knowledge base used.'
                                : isRunning
                                  ? 'Waiting for citation evidence…'
                                  : 'No sources for this answer.'}
                        </span>
                    </div>
                )}
            </div>
        </aside>
    );
}