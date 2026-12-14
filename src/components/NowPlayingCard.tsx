import { ListMusic, Pause, Play, Radio, SkipBack, SkipForward } from 'lucide-react'
import { formatDuration, stateLabel, type PlaybackSnapshot } from '../playlist'

type Props = {
  snapshot: PlaybackSnapshot | null
  castConnected: boolean
  castDeviceName?: string | null
  isPlaying: boolean
  canControl: boolean
  canNext: boolean
  onTogglePlay: () => void
  onPrevious: () => void
  onNext: () => void
  compact?: boolean
}

export default function NowPlayingCard({
  snapshot, castConnected, castDeviceName, isPlaying, canControl, canNext, onTogglePlay, onPrevious, onNext, compact = false,
}: Props) {
  const queue = snapshot?.queue ?? []
  const currentEntry = queue.find((entry) => entry.entry_id === snapshot?.current_entry_id) ?? null
  const currentIndex = currentEntry ? queue.findIndex((entry) => entry.entry_id === currentEntry.entry_id) : -1
  const upcomingCount = currentIndex >= 0 ? Math.max(0, queue.length - currentIndex - 1) : queue.length
  const receiverLabel = castConnected
    ? (castDeviceName ? `Connected to ${castDeviceName}` : 'Receiver connected')
    : 'No receiver connected'

  return (
    <div className={`now-playing-card${compact ? ' compact' : ''}`}>
      <div className={`now-playing-art ${currentEntry ? 'active' : ''}`} aria-hidden="true">
        {currentEntry ? <Radio size={compact ? 22 : 28} /> : <ListMusic size={compact ? 22 : 28} />}
      </div>
      <div className="now-playing-copy">
        <div className="now-playing-kicker">
          <span className={`queue-state state-${snapshot?.state ?? 'idle'}`}>{stateLabel(snapshot?.state ?? 'idle')}</span>
          <span className="now-playing-receiver">{receiverLabel}</span>
        </div>
        <strong className="now-playing-title" title={currentEntry?.filename ?? undefined}>
          {currentEntry?.filename ?? 'Nothing is playing'}
        </strong>
        <span className="now-playing-meta">
          {currentEntry
            ? `${formatDuration(currentEntry.duration_seconds)}${upcomingCount > 0 ? ` · ${upcomingCount} up next` : ' · Nothing queued after this'}`
            : 'Pick a video or play a playlist to start.'}
        </span>
        {snapshot?.message && <span className="now-playing-message">{snapshot.message}</span>}
      </div>
      <div className="now-playing-controls" aria-label="Now playing controls">
        <button onClick={onPrevious} disabled={!canControl} aria-label="Previous" title="Previous"><SkipBack size={16} /></button>
        <button className="primary" onClick={onTogglePlay} disabled={!canControl} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'}>
          {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button onClick={onNext} disabled={!canNext} aria-label="Next" title={canNext ? 'Next' : 'End of queue'}><SkipForward size={16} /></button>
      </div>
    </div>
  )
}
