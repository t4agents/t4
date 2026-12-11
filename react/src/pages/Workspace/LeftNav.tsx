import { Icon } from '@iconify/react/dist/iconify.js';

interface LeftNavProps {
    user?: { name: string; email?: string; avatarUrl?: string };
    onToggleTheme?: () => void;
    onOpenHistory?: () => void;
}

export default function LeftNav({ user, onToggleTheme, onOpenHistory }: LeftNavProps) {
    return (
        <aside className="flex w-64 shrink-0 flex-col border-r border-secondary/20 bg-white dark:bg-dark">
            {/* 顶部导航 */}
            <nav className="flex-1 overflow-y-auto p-3">
                <button
                    type="button"
                    onClick={onOpenHistory}
                    className="mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[#172033] transition-colors hover:bg-muted/60 dark:text-white"
                >
                    <Icon icon="mdi:clock-rotate-left" className="h-4 w-4" />
                    History
                </button>
                <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[#172033] transition-colors hover:bg-muted/60 dark:text-white"
                >
                    <Icon icon="mdi:message-plus-outline" className="h-4 w-4" />
                    New chat
                </button>
            </nav>

            {/* 底部：theme + user，固定在底部 */}
            <div className="border-t border-secondary/20 p-3">
                <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label="Toggle theme"
                    className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-[#172033] dark:hover:text-white"
                >
                    <Icon icon="mdi:theme-light-dark" className="h-4 w-4" />
                    Theme
                </button>
                <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[#172033] transition-colors hover:bg-muted/60 dark:text-white"
                >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white">
                        {(user?.name ?? 'U').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">{user?.name ?? 'Guest'}</span>
                </button>
            </div>
        </aside>
    );
}