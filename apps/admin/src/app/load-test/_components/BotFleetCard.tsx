'use client';

type Job = { id: string; roomName: string; publisherCount: number; elapsedSec: number };
type Bot = {
  id: string; name: string; publicIp: string; capacityMax: number; enabled: boolean;
  online: boolean; remainingCapacity: number; runningJobs: Job[]; offlineReason?: string;
};

export function BotFleetCardSkeleton() {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 animate-pulse">
      <div className="flex justify-between items-start">
        <div className="w-2/3">
          <div className="h-4 bg-zinc-800 rounded w-3/4 mb-2"></div>
          <div className="h-3 bg-zinc-800 rounded w-1/2"></div>
        </div>
        <div className="h-3 w-12 bg-zinc-800 rounded"></div>
      </div>
      <div className="mt-3">
        <div className="flex justify-between mb-1">
          <div className="h-3 w-20 bg-zinc-800 rounded"></div>
          <div className="h-3 w-16 bg-zinc-800 rounded"></div>
        </div>
        <div className="h-1.5 bg-zinc-800 rounded"></div>
      </div>
    </div>
  );
}

export function BotFleetCard({ bot, selected, onSelect }: { bot: Bot; selected: boolean; onSelect: () => void }) {
  const remaining = bot.online ? bot.remainingCapacity : 0;
  const used = bot.capacityMax - remaining;
  const pct = bot.online ? (used / bot.capacityMax) * 100 : 0;
  const statusLabel = !bot.enabled ? 'disabled' : !bot.online ? 'offline' : remaining === bot.capacityMax ? 'idle' : 'running';
  const statusColor = !bot.online ? 'text-red-400' : statusLabel === 'idle' ? 'text-emerald-400' : 'text-orange-400';

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!bot.online || !bot.enabled}
      className={`text-left rounded-xl border p-4 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        selected ? 'border-orange-500 bg-orange-500/10' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
      }`}
    >
      <div className="flex justify-between items-start">
        <div>
          <div className="font-medium text-zinc-100">{bot.name}</div>
          <div className="text-xs text-zinc-500">{bot.publicIp}</div>
        </div>
        <span className={`text-xs uppercase ${statusColor}`}>{statusLabel}</span>
      </div>
      <div className="mt-3">
        <div className="flex justify-between text-xs text-zinc-400 mb-1">
          <span>잔여 capacity</span>
          <span className="font-mono">{remaining} / {bot.capacityMax}</span>
        </div>
        <div className="h-1.5 bg-zinc-800 rounded">
          <div className="h-full bg-orange-500 rounded" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {bot.runningJobs.length > 0 && (
        <div className="mt-2 text-xs text-zinc-500">진행 중 {bot.runningJobs.length}건</div>
      )}
      {!bot.online && bot.offlineReason && (
        <div className="mt-2 text-xs text-red-400">offline: {bot.offlineReason}</div>
      )}
    </button>
  );
}
