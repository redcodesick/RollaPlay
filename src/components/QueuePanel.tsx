import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  AlertCircle, ArrowDown, ArrowUp, GripVertical,
  ListMusic, ListPlus, LoaderCircle, Pause, Play, Plus, Radio, RefreshCw, Repeat, Repeat1,
  Shuffle, SkipBack, SkipForward, Trash2, X,
} from 'lucide-react'
import {
  formatDuration, hasPlayableQueueEntry, isPlaylistAvailable,
  playNext as commandNext, playNow, playPrevious,
  queueAdd, queueClear, queueRemove, queueReorder, recoverPlayback,
  setPlaybackMode, setRepeat, setShuffle, stateLabel, totalDuration,
  type PlaybackSnapshot, type QueueAddMode,
} from '../playlist'
import PlaylistManager from './PlaylistManager'

type Props = {
  snapshot: PlaybackSnapshot | null
  castConnected: boolean
  castDeviceName?: string | null
  selectedMediaIds: number[]
  onNotice: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void
  onSelectionConsumed?: () => void
  onTogglePlay: () => void
  isPlaying: boolean
  onHistoryCleared?: () => void
}

type QueueDrag = {
  entryId: string
  pointerId: number
  startY: number
  deltaY: number
  targetIndex: number
}

function friendlyError(error: unknown): string {
  return typeof error === 'string' ? error : error instanceof Error ? error.message : String(error)
}

function entryTone(entry: PlaybackSnapshot['queue'][number], snapshot: PlaybackSnapshot) {
  if (entry.availability_state !== 'available' || entry.status === 'unavailable') return 'unavailable'
  if (entry.entry_id === snapshot.current_entry_id) return 'current'
  if (entry.entry_id === snapshot.next_entry_id) return 'next'
  if (entry.status === 'completed') return 'completed'
  return 'pending'
}

function entryLabel(tone: string) {
  switch (tone) {
    case 'current': return 'NOW'
    case 'next': return 'NEXT'
    case 'completed': return 'DONE'
    case 'unavailable': return 'MISSING'
    default: return 'QUEUED'
  }
}

export default function QueuePanel({
  snapshot, castConnected, castDeviceName, selectedMediaIds, onNotice, onSelectionConsumed, onTogglePlay, isPlaying,
}: Props) {
  const available = isPlaylistAvailable()
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<QueueDrag | null>(null)
  const queueListRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<QueueDrag | null>(null)

  const guard = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      onNotice(friendlyError(error), 'error')
    } finally {
      setBusy(false)
    }
  }, [onNotice])

  async function addToQueue(mode: QueueAddMode, ids = selectedMediaIds) {
    if (!ids.length) { onNotice('Select videos in the Media library or choose a playlist.', 'warning'); return }
    await guard(async () => {
      await queueAdd(ids, mode)
      onNotice(mode === 'play_now' ? 'Playing selected videos.' : `${ids.length} video${ids.length === 1 ? '' : 's'} added to the queue.`, 'success')
    })
  }

  const queueDuration = useMemo(() => totalDuration(snapshot?.queue ?? []), [snapshot?.queue])
  const canControl = available && castConnected && !!snapshot?.current_entry_id
  const canNext = available && castConnected && !!snapshot && hasPlayableQueueEntry(snapshot) && (
    !!snapshot.next_entry_id
    || snapshot.repeat === 'all'
    || !snapshot.current_entry_id
  )

  const queue = snapshot?.queue ?? []
  const queueRef = useRef(queue)
  queueRef.current = queue
  const currentEntry = queue.find((entry) => entry.entry_id === snapshot?.current_entry_id) ?? null
  const currentIndex = currentEntry ? queue.findIndex((entry) => entry.entry_id === currentEntry.entry_id) : -1
  const upcomingCount = currentIndex >= 0 ? Math.max(0, queue.length - currentIndex - 1) : queue.length
  const remainingQueue = drag ? queue.filter((entry) => entry.entry_id !== drag.entryId) : queue
  const dropBeforeId = drag ? (remainingQueue[drag.targetIndex]?.entry_id ?? '') : ''

  function targetIndexFor(clientY: number, entryId: string) {
    const rows = Array.from(queueListRef.current?.querySelectorAll<HTMLDivElement>('[data-queue-entry]') ?? [])
      .filter((row) => row.dataset.queueEntry !== entryId)
    for (let index = 0; index < rows.length; index += 1) {
      const rect = rows[index].getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) return index
    }
    return rows.length
  }

  function beginDrag(event: ReactPointerEvent<HTMLButtonElement>, entryId: string, index: number) {
    if (!available || busy) return
    event.preventDefault()
    event.stopPropagation()
    const next = { entryId, pointerId: event.pointerId, startY: event.clientY, deltaY: 0, targetIndex: index }
    dragRef.current = next
    setDrag(next)
  }

  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const onMove = (event: PointerEvent) => {
      const current = dragRef.current
      if (!current || (event.pointerType === 'mouse' && event.buttons === 0)) return
      const targetIndex = targetIndexFor(event.clientY, current.entryId)
      const deltaY = event.clientY - current.startY
      if (targetIndex === current.targetIndex && deltaY === current.deltaY) return
      const next = { ...current, targetIndex, deltaY }
      dragRef.current = next
      setDrag(next)
    }
    const finish = (commit: boolean) => {
      const current = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!commit || !current) return
      const from = queueRef.current.findIndex((entry) => entry.entry_id === current.entryId)
      if (from >= 0 && from !== current.targetIndex) {
        void guard(() => queueReorder(current.entryId, current.targetIndex))
      }
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [dragging, guard])

  function playNextInQueue(entryId: string) {
    const from = queue.findIndex((entry) => entry.entry_id === entryId)
    if (from < 0) return
    if (entryId === snapshot?.current_entry_id) {
      onNotice('This video is already playing.', 'info')
      return
    }
    const currentQueueIndex = queue.findIndex((entry) => entry.entry_id === snapshot?.current_entry_id)
    const target = currentQueueIndex < 0
      ? 0
      : Math.max(0, Math.min(queue.length - 1, (currentQueueIndex > from ? currentQueueIndex - 1 : currentQueueIndex) + 1))
    if (from === target) {
      onNotice('This video is already next.', 'info')
      return
    }
    void guard(() => queueReorder(entryId, target))
  }

  const receiverLabel = castConnected
    ? (castDeviceName ? `Connected to ${castDeviceName}` : 'Receiver connected')
    : 'No receiver connected'

  return (
    <div className="queue-panel">
      <section className="queue-section now-playing-section" aria-labelledby="now-playing-title">
        <div className="queue-section-head">
          <div>
            <div className="section-eyebrow">NOW PLAYING</div>
            <h2 id="now-playing-title">Now playing</h2>
            <p>The active video comes from the playback queue. Use Up next to control what follows.</p>
          </div>
        </div>

        <div className="now-playing-card">
          <div className={`now-playing-art ${currentEntry ? 'active' : ''}`} aria-hidden="true">
            {currentEntry ? <Radio size={28} /> : <ListMusic size={28} />}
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
                ? `${formatDuration(currentEntry.duration_seconds)}${upcomingCount > 0 ? ` • ${upcomingCount} up next` : ' • Nothing queued after this'}`
                : 'Pick a video or play a playlist to start.'}
            </span>
            {snapshot?.message && <span className="now-playing-message">{snapshot.message}</span>}
          </div>
          <div className="now-playing-controls" aria-label="Now playing controls">
            <button onClick={() => void guard(async () => playPrevious())} disabled={!canControl} aria-label="Previous" title="Previous"><SkipBack size={16} /></button>
            <button className="primary" onClick={onTogglePlay} disabled={!canControl} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            </button>
            <button onClick={() => void guard(async () => commandNext())} disabled={!canNext} aria-label="Next" title={canNext ? 'Next' : 'End of queue'}><SkipForward size={16} /></button>
          </div>
        </div>
        {!castConnected && currentEntry && (
          <div className="queue-error" role="status"><AlertCircle size={15} />Connect a receiver to control playback on your TV.</div>
        )}
      </section>

      <section className="queue-section" aria-labelledby="queue-title">
        <div className="queue-section-head">
          <div><div className="section-eyebrow">UP NEXT</div><h2 id="queue-title">Playback queue</h2><p>This is the real playback order. Reorder items here to change what plays next.</p></div>
          <button className="queue-ghost-button" onClick={() => void guard(async () => { await queueClear(); onNotice('Queue cleared.', 'info') })} disabled={busy || !snapshot?.queue.length}><Trash2 size={15} /> Clear queue</button>
        </div>

        <div className="queue-modes" role="group" aria-label="Playback options">
          <div className="queue-mode-switch">
            <button className={snapshot?.mode === 'manual' ? 'active' : ''} onClick={() => void guard(async () => setPlaybackMode('manual'))} disabled={busy}>Manual</button>
            <button className={snapshot?.mode === 'auto' ? 'active' : ''} onClick={() => void guard(async () => setPlaybackMode('auto'))} disabled={busy}>Automatic</button>
          </div>
          <button className={`queue-toggle ${snapshot?.shuffle ? 'active' : ''}`} onClick={() => void guard(async () => setShuffle(!snapshot?.shuffle))} disabled={busy} aria-pressed={!!snapshot?.shuffle} title="Shuffle keeps the current video in place"><Shuffle size={16} /> Shuffle</button>
          <div className="queue-repeat" role="group" aria-label="Repeat mode">
            {(['off', 'one', 'all'] as const).map((mode) => (
              <button key={mode} className={snapshot?.repeat === mode ? 'active' : ''} onClick={() => void guard(async () => setRepeat(mode))} disabled={busy} title={`Repeat ${mode}`} aria-label={`Repeat ${mode}`}>
                {mode === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}<span>{mode.toUpperCase()}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="queue-status-row">
          <span className={`queue-state state-${snapshot?.state ?? 'idle'}`} />
          <strong>{stateLabel(snapshot?.state ?? 'idle')}</strong>
          <span>{snapshot?.queue.length ? `${snapshot.queue.length} items • ${formatDuration(queueDuration)}` : 'Queue is empty'}</span>
          {(snapshot?.state === 'recovering' || snapshot?.state === 'disconnected') && <button className="queue-recover" onClick={() => void guard(async () => { await recoverPlayback(); onNotice('Reconnecting and resuming.', 'info') })} disabled={busy}><RefreshCw size={15} /> Reconnect &amp; resume</button>}
        </div>
        {snapshot?.last_error && <div className="queue-error" role="alert"><AlertCircle size={15} />{snapshot.last_error}</div>}

        <div className="queue-actions">
          <button className="queue-primary" onClick={() => void addToQueue('play_now')} disabled={busy || !selectedMediaIds.length || !available}>Play selected now</button>
          <button className="queue-ghost-button" onClick={() => void addToQueue('play_next')} disabled={busy || !selectedMediaIds.length || !available}><SkipForward size={15} /> Play next</button>
          <button className="queue-ghost-button" onClick={() => void addToQueue('append')} disabled={busy || !selectedMediaIds.length || !available}><Plus size={15} /> Add to queue</button>
        </div>

        <div className="queue-list" role="list" ref={queueListRef}>
          {!snapshot?.queue.length ? <div className="queue-empty"><ListMusic size={22} /><span>No videos in the queue. Select videos in the Media library or add a playlist.</span></div> : snapshot.queue.map((entry, index) => {
            const tone = entryTone(entry, snapshot)
            const isDragging = drag?.entryId === entry.entry_id
            const isDropTarget = !!drag && !isDragging && dropBeforeId === entry.entry_id
            const isCurrent = entry.entry_id === snapshot.current_entry_id
            return (
              <div
                key={entry.entry_id}
                data-queue-entry={entry.entry_id}
                className={`queue-item tone-${tone}${isDragging ? ' dragging' : ''}${isDropTarget ? ' drop-before' : ''}`}
                role="listitem"
                style={isDragging && drag ? { transform: `translateY(${drag.deltaY}px)` } : undefined}
              >
                <button
                  type="button"
                  className="queue-grip-button"
                  onPointerDown={(event) => beginDrag(event, entry.entry_id, index)}
                  disabled={busy || !available}
                  title="Drag to reorder"
                  aria-label={`Drag ${entry.filename} to reorder`}
                ><GripVertical size={16} className="queue-grip" aria-hidden="true" /></button>
                <span className="queue-index">{index + 1}</span>
                <div className="queue-item-copy">
                  <strong title={entry.filename}>{entry.filename}</strong>
                  <span>{isCurrent ? `Now playing${entry.duration_seconds ? ` • ${formatDuration(entry.duration_seconds)}` : ''}` : formatDuration(entry.duration_seconds)}</span>
                </div>
                <span className={`queue-badge badge-${tone}`}>{entryLabel(tone)}</span>
                <div className="queue-item-actions">
                  <button onClick={() => void guard(async () => playNow(entry.entry_id))} disabled={busy || !available} title="Play now" aria-label={`Play ${entry.filename} now`}><Play size={14} /></button>
                  <button onClick={() => playNextInQueue(entry.entry_id)} disabled={busy || !available || isCurrent} title="Play next in queue" aria-label={`Play ${entry.filename} next in queue`}><ListPlus size={14} /></button>
                  <button onClick={() => void guard(async () => queueReorder(entry.entry_id, Math.max(0, index - 1)))} disabled={busy || index === 0} title="Move up" aria-label="Move up"><ArrowUp size={14} /></button>
                  <button onClick={() => void guard(async () => queueReorder(entry.entry_id, index + 1))} disabled={busy || index === snapshot.queue.length - 1} title="Move down" aria-label="Move down"><ArrowDown size={14} /></button>
                  <button onClick={() => void guard(async () => queueRemove(entry.entry_id))} disabled={busy} title="Remove from queue" aria-label={`Remove ${entry.filename} from queue`}><X size={14} /></button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <PlaylistManager
        snapshot={snapshot}
        selectedMediaIds={selectedMediaIds}
        onNotice={onNotice}
        onSelectionConsumed={onSelectionConsumed}
      />

      <div className="queue-player-hints">
        <button onClick={onTogglePlay} disabled={!canControl}><span>{isPlaying ? <Pause size={15} /> : <Play size={15} />}</span> {isPlaying ? 'Pause' : 'Play'}</button>
        <button onClick={() => void guard(async () => playPrevious())} disabled={!canControl}><SkipBack size={15} /> Previous</button>
        <button onClick={() => void guard(async () => commandNext())} disabled={!canNext} title={canNext ? 'Next video' : 'End of queue'}><SkipForward size={15} /> Next</button>
        <small>Previous restarts the current video after {snapshot?.previous_restart_threshold_seconds ?? 30}s. With Shuffle on, it follows actual play history.</small>
      </div>
      {!available && <div className="queue-error"><AlertCircle size={15} />Queue controls require the installed Windows desktop app.</div>}
      {busy && <div className="queue-busy"><LoaderCircle size={15} className="spin-icon" /> Updating...</div>}
    </div>
  )
}
