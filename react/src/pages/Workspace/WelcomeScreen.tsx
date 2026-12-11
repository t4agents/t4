import quickStarts from 'src/assets/json/quick_starts.json';

export default function WelcomeScreen({ onPick }: { onPick: (prompt: string) => void }) {
    return (
        <div className="flex flex-col items-center justify-center gap-6 py-10">
            <h1 className="text-3xl font-semibold text-[#172033] dark:text-white sm:text-4xl">
                How can I help with your T4s?
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-2">
                {quickStarts.map((item: any) => (
                    <button
                        key={item.label}
                        type="button"
                        onClick={() => onPick(item.prompt)}
                        className="rounded-lg bg-muted/60 px-3 py-1.5 text-sm text-[#172033] transition-colors hover:bg-muted dark:text-white"
                    >
                        {item.label}
                    </button>
                ))}
            </div>
        </div>
    );
}