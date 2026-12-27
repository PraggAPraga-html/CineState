import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type CSSProperties,
} from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { ArrowLeft, Check, CheckCheck, CornerUpLeft, Film, MessageCircle, Pencil, Search, Send, SmilePlus, Trash2, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import { getMovie, getMovies, getTrending, isTmdbConfigured, poster, searchMovies } from './lib/tmdb'
import type { Movie, Profile, PersonalMovie, WatchlistMovie } from './types'

const db = supabase!
const QUICK_EMOJIS = ['❤️', '🎬', '🔥', '😂'] as const

export type Friendship = {
  requester: string
  addressee: string
  status: 'pending' | 'accepted'
}

export type DirectMessage = {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  movie_id?: number | null
  movie_title?: string | null
  movie_poster_path?: string | null
  movie_release_year?: string | null
  reply_to_id?: string | null
  reply_to_body?: string | null
  reply_to_sender?: string | null
  read_at?: string | null
  edited_at?: string | null
  created_at: string
}

export type MessageReaction = {
  id: string
  message_id: string
  user_id: string
  emoji: string
  created_at: string
}

export type ProfileWithPresence = Profile & {
  last_seen_at?: string | null
}

const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  alignItems: 'center',
}

type ProfileTab = 'watched' | 'watchlist' | 'reviews'

export function formatLastSeen(iso?: string | null, isOnline?: boolean): string {
  if (isOnline) return 'Online agora'
  if (!iso) return 'Visto por último indisponível'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Visto por último indisponível'
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (diffSec < 60) return 'Visto há menos de 1 min'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `Visto há ${diffMin} min`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `Visto há ${diffHours}h`
  return `Visto em ${date.toLocaleDateString('pt-BR')} às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}

function formatMessageTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function AvatarWithPresence({
  profile,
  size = 'sm',
  online = false,
}: {
  profile: Partial<ProfileWithPresence> | null | undefined
  size?: 'sm' | 'md' | 'lg'
  online?: boolean
}) {
  const initials = (profile?.display_name || profile?.username || 'C').slice(0, 1).toUpperCase()
  const dotSize = size === 'lg' ? 16 : size === 'md' ? 13 : 11
  return (
    <div style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
      <div className={`avatar avatar-${size}`}>
        {profile?.avatar_url
          ? <img src={profile.avatar_url} alt={profile.display_name || 'Avatar'} />
          : <span>{initials}</span>}
      </div>
      {online && (
        <span
          title="Online agora"
          aria-label="Online agora"
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: dotSize,
            height: dotSize,
            borderRadius: '50%',
            background: '#22c55e',
            border: '2px solid #09142a',
            boxShadow: '0 0 0 1px rgba(34,197,94,.35)',
          }}
        />
      )}
    </div>
  )
}

function formatDate(value: string) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR')
}

export function AvatarCropper({
  file,
  onDone,
  onCancel,
}: {
  file: File
  onDone: (blob: Blob) => void
  onCancel: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [url, setUrl] = useState('')
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { x: e.clientX - offset.x, y: e.clientY - offset.y }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    setOffset({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y })
  }

  function onPointerUp() {
    dragRef.current = null
  }

  function confirmCrop() {
    const img = imgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas) return
    const size = 512
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, size, size)
    const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight) * zoom
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    const dx = (size - w) / 2 + offset.x * (size / 260)
    const dy = (size - h) / 2 + offset.y * (size / 260)
    ctx.drawImage(img, dx, dy, w, h)
    canvas.toBlob(blob => {
      if (blob) onDone(blob)
    }, 'image/jpeg', 0.9)
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="movie-modal" style={{ maxWidth: 420 }}>
        <button className="modal-close" onClick={onCancel}><X size={20} /></button>
        <div className="movie-modal-body" style={{ paddingTop: 28, display: 'grid', gap: 16 }}>
          <div>
            <span className="eyebrow">AVATAR</span>
            <h3 style={{ margin: '4px 0 0' }}>Ajustar foto de perfil</h3>
          </div>
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            style={{
              width: 260,
              height: 260,
              margin: '0 auto',
              borderRadius: '50%',
              overflow: 'hidden',
              border: '2px solid rgba(244,200,75,.5)',
              position: 'relative',
              touchAction: 'none',
              cursor: 'grab',
              background: '#050d1d',
            }}
          >
            {url && (
              <img
                ref={imgRef}
                src={url}
                alt="Prévia"
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                  userSelect: 'none',
                }}
              />
            )}
          </div>
          <label style={{ display: 'grid', gap: 6 }}>
            <span className="muted">Zoom</span>
            <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={e => setZoom(Number(e.target.value))} />
          </label>
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="outline-button" onClick={onCancel}>Cancelar</button>
            <button type="button" className="primary-button" onClick={confirmCrop}>Usar foto</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function MessageBubble({
  message,
  mine,
  me,
  reactions,
  isEditing,
  editDraft,
  busyAction,
  onReply,
  onToggleReaction,
  onStartEdit,
  onChangeEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onOpenMovie,
}: {
  message: DirectMessage
  mine: boolean
  me: string
  reactions: MessageReaction[]
  isEditing: boolean
  editDraft: string
  busyAction: boolean
  onReply: () => void
  onToggleReaction: (emoji: string) => void
  onStartEdit: () => void
  onChangeEdit: (value: string) => void
  onCancelEdit: () => void
  onSaveEdit: () => void
  onDelete: () => void
  onOpenMovie: (msg: DirectMessage) => void
}) {
  const [hovered, setHovered] = useState(false)
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false)
  const posterUrl = message.movie_poster_path ? poster(message.movie_poster_path, 'w185') : null
  const showActions = !isEditing && (hovered || emojiMenuOpen)

  const groupedReactions = useMemo(() => {
    const map = new Map<string, { count: number; mine: boolean }>()
    for (const r of reactions) {
      const prev = map.get(r.emoji) ?? { count: 0, mine: false }
      map.set(r.emoji, { count: prev.count + 1, mine: prev.mine || r.user_id === me })
    }
    return [...map.entries()]
  }, [reactions, me])

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setEmojiMenuOpen(false) }}
      style={{
        position: 'relative',
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '78%',
        padding: '10px 14px',
        borderRadius: 14,
        background: mine ? 'rgba(244,200,75,.2)' : 'rgba(255,255,255,.08)',
        display: 'grid',
        gap: 6,
      }}
    >
      {showActions && (
        <div
          style={{
            position: 'absolute',
            top: -14,
            right: 8,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            padding: '2px 6px',
            borderRadius: 999,
            background: '#09142a',
            border: '1px solid rgba(244,200,75,.38)',
            boxShadow: '0 6px 18px rgba(0,0,0,.35)',
            zIndex: 3,
          }}
        >
          <button
            type="button"
            onClick={onReply}
            title="Responder"
            aria-label="Responder"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent', color: '#eef2fa', cursor: 'pointer' }}
          >
            <CornerUpLeft size={13} />
          </button>
          <button
            type="button"
            onClick={() => setEmojiMenuOpen(v => !v)}
            title="Reagir"
            aria-label="Reagir"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent', color: '#f4c84b', cursor: 'pointer' }}
          >
            <SmilePlus size={13} />
          </button>
          {mine && (
            <>
              <button
                type="button"
                onClick={onStartEdit}
                disabled={busyAction}
                title="Editar mensagem"
                aria-label="Editar mensagem"
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent', color: '#eef2fa', cursor: 'pointer' }}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                onClick={onDelete}
                disabled={busyAction}
                title="Apagar mensagem"
                aria-label="Apagar mensagem"
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent', color: '#fda4af', cursor: 'pointer' }}
              >
                <Trash2 size={13} />
              </button>
            </>
          )}
        </div>
      )}

      {emojiMenuOpen && (
        <div
          style={{
            position: 'absolute',
            top: -48,
            right: 12,
            display: 'inline-flex',
            gap: 4,
            padding: '4px 8px',
            borderRadius: 999,
            background: '#09142a',
            border: '1px solid rgba(244,200,75,.45)',
            boxShadow: '0 8px 20px rgba(0,0,0,.4)',
            zIndex: 4,
          }}
        >
          {QUICK_EMOJIS.map(emoji => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onToggleReaction(emoji)
                setEmojiMenuOpen(false)
              }}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '1rem', lineHeight: 1, padding: 2 }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {message.reply_to_body && (
        <div
          style={{
            padding: '6px 10px',
            borderRadius: 8,
            borderLeft: '3px solid #f4c84b',
            background: 'rgba(5,13,29,.45)',
            fontSize: '0.8rem',
          }}
        >
          <strong style={{ display: 'block', color: '#f4c84b' }}>{message.reply_to_sender || 'Mensagem'}</strong>
          <span className="muted" style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 260 }}>
            {message.reply_to_body}
          </span>
        </div>
      )}

      {isEditing ? (
        <div style={{ display: 'grid', gap: 8, minWidth: 220 }}>
          <textarea
            value={editDraft}
            onChange={e => onChangeEdit(e.target.value)}
            maxLength={2000}
            rows={2}
            autoFocus
            style={{ width: '100%', padding: 8, borderRadius: 8, background: '#050d1d', color: '#eef2fa', border: '1px solid rgba(244,200,75,.45)', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button type="button" className="outline-button" onClick={onCancelEdit} disabled={busyAction} style={{ padding: '4px 10px', fontSize: '0.8rem' }}>
              <X size={13} /> Cancelar
            </button>
            <button type="button" className="primary-button" onClick={onSaveEdit} disabled={busyAction || !editDraft.trim()} style={{ padding: '4px 10px', fontSize: '0.8rem' }}>
              <Check size={13} /> Salvar
            </button>
          </div>
        </div>
      ) : (
        message.body && <div style={{ whiteSpace: 'pre-wrap' }}>{message.body}</div>
      )}

      {message.movie_id && (
        <button
          type="button"
          onClick={() => onOpenMovie(message)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: 8,
            borderRadius: 10,
            border: '1px solid rgba(244,200,75,.35)',
            background: 'rgba(5,13,29,.72)',
            color: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          {posterUrl ? (
            <img src={posterUrl} alt={message.movie_title || 'Filme'} style={{ width: 42, height: 62, objectFit: 'cover', borderRadius: 6 }} />
          ) : (
            <Film size={24} />
          )}
          <div>
            <strong style={{ display: 'block', fontSize: '0.92rem' }}>{message.movie_title || `Filme #${message.movie_id}`}</strong>
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              {message.movie_release_year ? `${message.movie_release_year} · ` : ''}Toque para ver detalhes
            </span>
          </div>
        </button>
      )}

      {groupedReactions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {groupedReactions.map(([emoji, info]) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onToggleReaction(emoji)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '2px 7px',
                borderRadius: 999,
                fontSize: '0.76rem',
                cursor: 'pointer',
                color: '#eef2fa',
                background: info.mine ? 'rgba(244,200,75,.28)' : 'rgba(5,13,29,.55)',
                border: info.mine ? '1px solid rgba(244,200,75,.65)' : '1px solid rgba(255,255,255,.14)',
              }}
            >
              <span>{emoji}</span>
              <b>{info.count}</b>
            </button>
          ))}
        </div>
      )}

      <div
        className="muted"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: mine ? 'flex-end' : 'flex-start',
          gap: 4,
          fontSize: '0.72rem',
          opacity: 0.85,
        }}
      >
        <span>{formatMessageTime(message.created_at)}</span>
        {message.edited_at && <span>· editada</span>}
        {mine && (
          message.read_at
            ? <CheckCheck size={13} color="#f4c84b" aria-label="Lida" />
            : <Check size={13} aria-label="Enviada" />
        )}
      </div>
    </div>
  )
}

export function FullScreenChatPage({
  me,
  otherId,
  onlineUsers,
  initialAttachment = null,
  onClearInitialAttachment,
  onReadMessages,
  onBack,
  onOpenMovie,
  notify,
}: {
  me: string
  otherId: string
  onlineUsers: Set<string>
  initialAttachment?: Movie | null
  onClearInitialAttachment?: () => void
  onReadMessages?: (senderId: string) => void
  onBack: () => void
  onOpenMovie: (movie: Movie) => void
  notify: (m: string) => void
}) {
  const [otherProfile, setOtherProfile] = useState<ProfileWithPresence | null>(null)
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [reactionsByMsg, setReactionsByMsg] = useState<Record<string, MessageReaction[]>>({})
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [attachedMovie, setAttachedMovie] = useState<Movie | null>(initialAttachment)
  const [replyTarget, setReplyTarget] = useState<DirectMessage | null>(null)
  const [otherTyping, setOtherTyping] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [busyMessageId, setBusyMessageId] = useState<string | null>(null)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [movieQuery, setMovieQuery] = useState('')
  const [movieResults, setMovieResults] = useState<Movie[]>([])
  const [movieLoading, setMovieLoading] = useState(false)

  const bottomRef = useRef<HTMLDivElement | null>(null)
  const typingTimerRef = useRef<number | null>(null)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const onReadRef = useRef(onReadMessages)
  onReadRef.current = onReadMessages
  const isOnline = onlineUsers.has(otherId)

  useEffect(() => {
    if (initialAttachment) {
      setAttachedMovie(initialAttachment)
      onClearInitialAttachment?.()
    }
  }, [initialAttachment, onClearInitialAttachment])

  useEffect(() => {
    let alive = true
    async function loadProfile() {
      const { data } = await db.from('profiles').select('*').eq('id', otherId).maybeSingle()
      if (alive && data) setOtherProfile(data as ProfileWithPresence)
    }
    void loadProfile()

    const channel = db
      .channel(`realtime:chat-profile:${otherId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${otherId}` }, payload => {
        if (alive && payload.new) setOtherProfile(payload.new as ProfileWithPresence)
      })
      .subscribe()

    return () => {
      alive = false
      void db.removeChannel(channel)
    }
  }, [otherId])

  useEffect(() => {
    if (!me || !otherId || me === otherId) return
    let alive = true

    async function markIncomingAsRead() {
      await db
        .from('direct_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', me)
        .eq('sender_id', otherId)
        .is('read_at', null)
      onReadRef.current?.(otherId)
    }

    async function loadMessages() {
      const { data, error } = await db
        .from('direct_messages')
        .select('*')
        .or(`and(sender_id.eq.${me},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${me})`)
        .order('created_at', { ascending: true })
        .limit(200)

      if (!alive) return
      if (error) {
        notify('Não foi possível carregar o chat. Confira a tabela direct_messages.')
        return
      }
      const list = (data ?? []) as DirectMessage[]
      setMessages(list)
      void markIncomingAsRead()

      const ids = list.map(m => m.id)
      if (ids.length) {
        const { data: rx } = await db.from('message_reactions').select('*').in('message_id', ids)
        if (!alive) return
        const grouped: Record<string, MessageReaction[]> = {}
        for (const r of (rx ?? []) as MessageReaction[]) {
          grouped[r.message_id] = [...(grouped[r.message_id] ?? []), r]
        }
        setReactionsByMsg(grouped)
      }
    }

    void loadMessages()

    const channelName = `dm:${[me, otherId].sort().join(':')}`
    const channel = db
      .channel(channelName)
      .on('broadcast', { event: 'typing' }, payload => {
        const p = payload.payload as { userId?: string; typing?: boolean } | undefined
        if (p?.userId === otherId) setOtherTyping(Boolean(p.typing))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as DirectMessage
        const isPair = (msg.sender_id === me && msg.recipient_id === otherId) || (msg.sender_id === otherId && msg.recipient_id === me)
        if (!isPair) return
        setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]))
        if (msg.sender_id === otherId) void markIncomingAsRead()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as DirectMessage
        const isPair = (msg.sender_id === me && msg.recipient_id === otherId) || (msg.sender_id === otherId && msg.recipient_id === me)
        if (!isPair) return
        setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, ...msg } : m)))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'direct_messages' }, payload => {
        const oldRow = payload.old as { id?: string } | undefined
        if (!oldRow?.id) return
        setMessages(prev => prev.filter(m => m.id !== oldRow.id))
        setEditingId(curr => (curr === oldRow.id ? null : curr))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, payload => {
        if (payload.eventType === 'DELETE') {
          const oldRx = payload.old as { id?: string } | undefined
          if (!oldRx?.id) return
          setReactionsByMsg(prev => {
            const next: Record<string, MessageReaction[]> = {}
            for (const key of Object.keys(prev)) {
              const filtered = prev[key].filter(item => item.id !== oldRx.id)
              if (filtered.length) next[key] = filtered
            }
            return next
          })
          return
        }
        const rx = payload.new as MessageReaction
        setReactionsByMsg(prev => {
          const current = prev[rx.message_id] ?? []
          if (current.some(item => item.id === rx.id)) return prev
          return { ...prev, [rx.message_id]: [...current, rx] }
        })
      })
      .subscribe()

    channelRef.current = channel

    return () => {
      alive = false
      channelRef.current = null
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current)
      void db.removeChannel(channel)
    }
  }, [me, otherId, notify])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  useEffect(() => {
    if (!pickerOpen || !isTmdbConfigured) return
    let alive = true
    setMovieLoading(true)
    const run = movieQuery.trim() ? searchMovies(movieQuery.trim()) : getTrending()
    run
      .then(rows => { if (alive) setMovieResults(rows.slice(0, 14)) })
      .catch(() => {})
      .finally(() => { if (alive) setMovieLoading(false) })
    return () => { alive = false }
  }, [pickerOpen, movieQuery])

  function emitTyping(val: string) {
    setText(val)
    const ch = channelRef.current
    if (!ch) return
    void ch.send({ type: 'broadcast', event: 'typing', payload: { userId: me, typing: true } })
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current)
    typingTimerRef.current = window.setTimeout(() => {
      void ch.send({ type: 'broadcast', event: 'typing', payload: { userId: me, typing: false } })
    }, 1500)
  }

  async function openMovieFromMessage(msg: DirectMessage) {
    if (!msg.movie_id) return
    try {
      const full = await getMovie(msg.movie_id)
      onOpenMovie(full)
    } catch {
      onOpenMovie({
        id: msg.movie_id,
        title: msg.movie_title || `Filme #${msg.movie_id}`,
        poster_path: msg.movie_poster_path ?? null,
        backdrop_path: null,
        release_date: msg.movie_release_year || undefined,
      })
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    const clean = text.trim()
    if ((!clean && !attachedMovie) || sending) return
    setSending(true)

    const payload = {
      sender_id: me,
      recipient_id: otherId,
      body: clean || (attachedMovie ? `Indicou "${attachedMovie.title}"` : ''),
      movie_id: attachedMovie?.id ?? null,
      movie_title: attachedMovie?.title ?? null,
      movie_poster_path: attachedMovie?.poster_path ?? null,
      movie_release_year: attachedMovie?.release_date?.slice(0, 4) ?? null,
      reply_to_id: replyTarget?.id ?? null,
      reply_to_body: replyTarget?.body ?? replyTarget?.movie_title ?? null,
      reply_to_sender: replyTarget ? (replyTarget.sender_id === me ? 'Você' : (otherProfile?.display_name || otherProfile?.username || 'Amigo')) : null,
    }

    const { data, error } = await db.from('direct_messages').insert(payload).select().single()
    if (error) {
      notify(error.message)
    } else if (data) {
      const created = data as DirectMessage
      setMessages(prev => (prev.some(m => m.id === created.id) ? prev : [...prev, created]))
      setText('')
      setAttachedMovie(null)
      setReplyTarget(null)
      if (channelRef.current) void channelRef.current.send({ type: 'broadcast', event: 'typing', payload: { userId: me, typing: false } })
    }
    setSending(false)
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const existing = (reactionsByMsg[messageId] ?? []).find(r => r.user_id === me && r.emoji === emoji)
    if (existing) {
      setReactionsByMsg(prev => ({
        ...prev,
        [messageId]: (prev[messageId] ?? []).filter(r => r.id !== existing.id),
      }))
      const { error } = await db.from('message_reactions').delete().eq('id', existing.id).eq('user_id', me)
      if (error) notify(error.message)
      return
    }
    const { data, error } = await db
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: me, emoji })
      .select()
      .single()
    if (error) {
      notify(error.message)
      return
    }
    if (data) {
      const created = data as MessageReaction
      setReactionsByMsg(prev => ({
        ...prev,
        [messageId]: [...(prev[messageId] ?? []), created],
      }))
    }
  }

  function startEditMessage(msg: DirectMessage) {
    setEditingId(msg.id)
    setEditDraft(msg.body)
  }

  function cancelEditMessage() {
    setEditingId(null)
    setEditDraft('')
  }

  async function saveEditMessage(msgId: string) {
    const clean = editDraft.trim()
    if (!clean || busyMessageId) return
    setBusyMessageId(msgId)
    const editedAt = new Date().toISOString()

    const { data, error } = await db
      .from('direct_messages')
      .update({ body: clean, edited_at: editedAt })
      .eq('id', msgId)
      .eq('sender_id', me)
      .select()
      .single()

    setBusyMessageId(null)
    if (error) {
      notify(error.message)
      return
    }
    if (data) {
      const updated = data as DirectMessage
      setMessages(prev => prev.map(m => (m.id === msgId ? { ...m, ...updated } : m)))
      setEditingId(null)
      setEditDraft('')
      notify('Mensagem editada.')
    }
  }

  async function deleteMessage(msgId: string) {
    if (busyMessageId) return
    if (!window.confirm('Apagar esta mensagem?')) return
    setBusyMessageId(msgId)

    const { error } = await db.from('direct_messages').delete().eq('id', msgId).eq('sender_id', me)
    setBusyMessageId(null)
    if (error) {
      notify(error.message)
      return
    }
    setMessages(prev => prev.filter(m => m.id !== msgId))
    if (editingId === msgId) cancelEditMessage()
    notify('Mensagem apagada.')
  }

  const otherName = otherProfile?.display_name || otherProfile?.username || 'Conversa'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 155px)', minHeight: 460, gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderRadius: 14, background: 'var(--panel)', border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button type="button" className="outline-button" onClick={onBack}>
            <ArrowLeft size={16} /> Voltar
          </button>
          <AvatarWithPresence profile={otherProfile} size="md" online={isOnline} />
          <div>
            <strong style={{ display: 'block' }}>{otherName}</strong>
            <span className="muted" style={{ fontSize: '0.84rem' }}>
              {otherTyping ? 'digitando...' : `${otherProfile?.username ? `@${otherProfile.username} · ` : ''}${formatLastSeen(otherProfile?.last_seen_at, isOnline)}`}
            </span>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12, padding: 16, borderRadius: 14, background: 'var(--panel)', border: '1px solid var(--border)' }}>
        {messages.length === 0 ? (
          <p className="muted">Nenhuma mensagem ainda. Mande o primeiro oi ou anexe um filme.</p>
        ) : (
          messages.map(m => (
            <MessageBubble
              key={m.id}
              message={m}
              mine={m.sender_id === me}
              me={me}
              reactions={reactionsByMsg[m.id] ?? []}
              isEditing={editingId === m.id}
              editDraft={editDraft}
              busyAction={busyMessageId === m.id}
              onReply={() => setReplyTarget(m)}
              onToggleReaction={emoji => void toggleReaction(m.id, emoji)}
              onStartEdit={() => startEditMessage(m)}
              onChangeEdit={setEditDraft}
              onCancelEdit={cancelEditMessage}
              onSaveEdit={() => void saveEditMessage(m.id)}
              onDelete={() => void deleteMessage(m.id)}
              onOpenMovie={msg => void openMovieFromMessage(msg)}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {replyTarget && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 12px', borderRadius: 12, background: 'rgba(255,255,255,.06)', borderLeft: '3px solid #f4c84b' }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: '0.82rem', color: '#f4c84b' }}>
              Respondendo a {replyTarget.sender_id === me ? 'você' : otherName}
            </strong>
            <span className="muted" style={{ fontSize: '0.84rem', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {replyTarget.body || replyTarget.movie_title || 'Filme'}
            </span>
          </div>
          <button type="button" className="icon-button tiny" onClick={() => setReplyTarget(null)} aria-label="Cancelar resposta">
            <X size={15} />
          </button>
        </div>
      )}

      {attachedMovie && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 12px', borderRadius: 12, background: 'rgba(244,200,75,.12)', border: '1px solid rgba(244,200,75,.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Film size={16} />
            <span>Filme anexado: <strong>{attachedMovie.title}</strong></span>
          </div>
          <button type="button" className="icon-button tiny" onClick={() => setAttachedMovie(null)} aria-label="Remover anexo">
            <X size={15} />
          </button>
        </div>
      )}

      <form onSubmit={e => void send(e)} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" className="outline-button" onClick={() => setPickerOpen(v => !v)} title="Anexar filme">
          <Film size={16} /> Filme
        </button>
        <input value={text} onChange={e => emitTyping(e.target.value)} maxLength={2000} placeholder={`Escreva para ${otherName}...`} style={{ flex: 1, minWidth: 160 }} />
        <button type="submit" className="primary-button" disabled={sending || (!text.trim() && !attachedMovie)}>
          <Send size={15} /> {sending ? 'Enviando...' : 'Enviar'}
        </button>
      </form>

      {pickerOpen && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setPickerOpen(false) }}>
          <div className="movie-modal" style={{ maxWidth: 560 }}>
            <button className="modal-close" onClick={() => setPickerOpen(false)}><X size={20} /></button>
            <div className="movie-modal-body" style={{ paddingTop: 28, display: 'grid', gap: 12 }}>
              <div>
                <span className="eyebrow">CATÁLOGO TMDB</span>
                <h3 style={{ margin: '4px 0 0' }}>Anexar filme ao chat</h3>
              </div>
              <div className="search-input-wrap">
                <Search size={18} />
                <input value={movieQuery} onChange={e => setMovieQuery(e.target.value)} placeholder="Buscar filme para enviar..." />
              </div>
              {movieLoading ? (
                <p className="muted">Carregando filmes...</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
                  {movieResults.map(m => (
                    <button key={m.id} type="button" onClick={() => { setAttachedMovie(m); setPickerOpen(false) }} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--panel)', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                      {poster(m.poster_path, 'w185') ? (
                        <img src={poster(m.poster_path, 'w185')!} alt={m.title} style={{ width: '100%', aspectRatio: '2/3', objectFit: 'cover', borderRadius: 6 }} />
                      ) : (
                        <div className="poster-fallback" style={{ aspectRatio: '2/3' }}><Film size={20} /></div>
                      )}
                      <strong style={{ fontSize: '0.84rem' }}>{m.title}</strong>
                      <span className="muted" style={{ fontSize: '0.75rem' }}>{m.release_date?.slice(0, 4) || '—'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function SocialPage({
  userId,
  me,
  onlineUsers,
  unreadBySender = {},
  onOpen,
  onOpenChat,
  onBack,
  onOpenMovie,
  onChange,
  notify,
}: {
  userId: string
  me: string
  onlineUsers: Set<string>
  unreadBySender?: Record<string, number>
  onOpen: (id: string) => void
  onOpenChat: (id: string) => void
  onBack: () => void
  onOpenMovie: (m: Movie) => void
  onChange: () => void
  notify: (m: string) => void
}) {
  const [links, setLinks] = useState<Friendship[]>([])
  const [people, setPeople] = useState<ProfileWithPresence[]>([])
  const [recentByUser, setRecentByUser] = useState<Record<string, DirectMessage>>({})
  const [friendFilter, setFriendFilter] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ProfileWithPresence[] | null>(null)

  const [profile, setProfile] = useState<ProfileWithPresence | null>(null)
  const [watched, setWatched] = useState<PersonalMovie[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistMovie[]>([])
  const [movies, setMovies] = useState<Movie[]>([])
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileTab, setProfileTab] = useState<ProfileTab>('watched')

  const load = useCallback(async () => {
    const [friendRes, dmRes] = await Promise.all([
      db.from('friendships').select('*'),
      db
        .from('direct_messages')
        .select('*')
        .or(`sender_id.eq.${me},recipient_id.eq.${me}`)
        .order('created_at', { ascending: false })
        .limit(120),
    ])
    if (friendRes.error) {
      notify('Não foi possível carregar amizades. O SQL social.sql foi executado?')
      return
    }
    const list = (friendRes.data ?? []) as Friendship[]
    setLinks(list)

    const map: Record<string, DirectMessage> = {}
    for (const msg of (dmRes.data ?? []) as DirectMessage[]) {
      const other = msg.sender_id === me ? msg.recipient_id : msg.sender_id
      if (!map[other]) map[other] = msg
    }
    setRecentByUser(map)

    const ids = [...new Set([
      ...list.map(f => (f.requester === me ? f.addressee : f.requester)),
      ...Object.keys(map),
    ])]
    const res = ids.length ? await db.from('profiles').select('*').in('id', ids) : { data: [] as ProfileWithPresence[] }
    setPeople((res.data ?? []) as ProfileWithPresence[])
  }, [me, notify])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const channel = db
      .channel(`realtime:social:${me}:${userId || 'list'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, () => { void load() })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, payload => {
        const updated = payload.new as ProfileWithPresence
        setPeople(prev => prev.map(p => (p.id === updated.id ? { ...p, ...updated } : p)))
        setProfile(prev => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev))
      })
      .subscribe()
    return () => { void db.removeChannel(channel) }
  }, [me, userId, load])

  useEffect(() => {
    let alive = true
    setProfile(null)
    setWatched([])
    setWatchlist([])
    setMovies([])
    setProfileTab('watched')

    if (!userId) {
      setProfileLoading(false)
      return
    }

    async function openProfile() {
      setProfileLoading(true)
      const [profileRes, watchedRes, watchlistRes] = await Promise.all([
        db.from('profiles').select('*').eq('id', userId).maybeSingle(),
        db.from('watched_movies').select('tmdb_id,watched_at,personal_rating,review,is_favorite').eq('user_id', userId).order('watched_at', { ascending: false }),
        db.from('watchlist_movies').select('tmdb_id,added_at').eq('user_id', userId).order('added_at', { ascending: false }),
      ])
      if (!alive) return
      if (profileRes.error || !profileRes.data) {
        notify('Não foi possível carregar este perfil.')
        setProfileLoading(false)
        return
      }
      const watchedRows = (watchedRes.data ?? []) as PersonalMovie[]
      const watchlistRows = (watchlistRes.data ?? []) as WatchlistMovie[]
      setProfile(profileRes.data as ProfileWithPresence)
      setWatched(watchedRows)
      setWatchlist(watchlistRows)

      const ids = [...new Set([...watchedRows.map(i => i.tmdb_id), ...watchlistRows.map(i => i.tmdb_id)])]
      if (isTmdbConfigured && ids.length > 0) {
        try {
          const found = await getMovies(ids)
          if (alive) setMovies(found)
        } catch {
          if (alive) notify('Não foi possível carregar os filmes do TMDB.')
        }
      }
      if (alive) setProfileLoading(false)
    }

    void openProfile()
    return () => { alive = false }
  }, [userId, notify])

  async function search(e: FormEvent) {
    e.preventDefault()
    const term = query.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()
    if (!term) return
    const { data, error } = await db.from('profiles').select('*').ilike('username', `${term.replace(/_/g, '\\_')}%`).limit(20)
    if (error) notify(error.message)
    setResults((data ?? []) as ProfileWithPresence[])
  }

  async function act(kind: 'add' | 'accept' | 'remove', other: string) {
    const link = links.find(f => f.requester === other || f.addressee === other)
    if (kind === 'remove' && link?.status === 'accepted' && !window.confirm('Desfazer a amizade?')) return

    const res = kind === 'add'
      ? await db.from('friendships').insert({ requester: me, addressee: other }).select()
      : kind === 'accept'
        ? await db.from('friendships').update({ status: 'accepted' }).eq('requester', other).eq('addressee', me).select()
        : await db.from('friendships').delete().eq('requester', link?.requester ?? me).eq('addressee', link?.addressee ?? other).select()

    if (res.error || !res.data?.length) notify('Não foi possível concluir. Atualize a página.')
    else notify(kind === 'add' ? 'Solicitação enviada!' : kind === 'accept' ? 'Agora vocês são amigos!' : 'Feito.')
    await load()
    onChange()
  }

  function actions(id: string) {
    if (id === me) return null
    const link = links.find(f => f.requester === id || f.addressee === id)
    const unread = unreadBySender[id] ?? 0
    const chatBtn = (
      <button type="button" className="outline-button" onClick={() => onOpenChat(id)}>
        <MessageCircle size={15} /> Chat
        {unread > 0 && (
          <span style={{ marginLeft: 4, padding: '1px 6px', borderRadius: 999, fontSize: '0.75rem', fontWeight: 700, background: '#f4c84b', color: '#09142a' }}>
            {unread}
          </span>
        )}
      </button>
    )

    if (!link) return <div style={row}>{chatBtn}<button className="primary-button" onClick={() => void act('add', id)}>Adicionar amigo</button></div>
    if (link.status === 'accepted') return <div style={row}>{chatBtn}<button className="outline-button" onClick={() => void act('remove', id)}>Desfazer amizade</button></div>
    if (link.requester === me) return <div style={row}>{chatBtn}<button className="outline-button" onClick={() => void act('remove', id)}>Cancelar solicitação</button></div>
    return (
      <div style={row}>
        {chatBtn}
        <button className="primary-button" onClick={() => void act('accept', id)}>Aceitar</button>
        <button className="outline-button" onClick={() => void act('remove', id)}>Recusar</button>
      </div>
    )
  }

  const list = (title: string, items: ProfileWithPresence[], empty: string) => (
    <section className="section-block">
      <div className="section-heading"><h2>{title}</h2></div>
      {items.length
        ? items.map(p => {
          const lastMsg = recentByUser[p.id]
          const unread = unreadBySender[p.id] ?? 0
          return (
            <div key={p.id} style={{ ...row, justifyContent: 'space-between', marginBottom: 10 }}>
              <button className="member-pill" style={{ color: 'inherit', textAlign: 'left' }} onClick={() => onOpen(p.id)}>
                <AvatarWithPresence profile={p} size="sm" online={onlineUsers.has(p.id)} />
                <div>
                  <b>{p.display_name}{unread > 0 ? ` · ${unread} nova(s)` : ''}</b>
                  <span>
                    @{p.username} · {formatLastSeen(p.last_seen_at, onlineUsers.has(p.id))}
                    {lastMsg ? ` · "${(lastMsg.body || lastMsg.movie_title || 'Filme').slice(0, 36)}"` : ''}
                  </span>
                </div>
              </button>
              {actions(p.id)}
            </div>
          )
        })
        : <p className="muted">{empty}</p>}
    </section>
  )

  const byStatus = (test: (f: Friendship) => boolean) => {
    const term = friendFilter.trim().toLowerCase().replace(/^@/, '')
    return people
      .filter(p => links.some(f => (f.requester === p.id || f.addressee === p.id) && test(f)))
      .filter(p => !term || p.display_name.toLowerCase().includes(term) || p.username.toLowerCase().includes(term))
  }

  const recentConversations = useMemo(() => {
    return Object.entries(recentByUser)
      .sort((a, b) => new Date(b[1].created_at).getTime() - new Date(a[1].created_at).getTime())
      .slice(0, 6)
      .map(([id, msg]) => ({ profile: people.find(p => p.id === id), msg }))
      .filter((item): item is { profile: ProfileWithPresence; msg: DirectMessage } => Boolean(item.profile))
  }, [recentByUser, people])

  const movieById = (id: number): Movie =>
    movies.find(m => m.id === id) ?? { id, title: `Filme #${id}`, poster_path: null, backdrop_path: null }

  const rated = watched.filter(i => i.personal_rating !== null && i.personal_rating !== undefined)
  const reviewed = watched.filter(i => Boolean(i.review?.trim()))
  const evaluated = watched.filter(i => (i.personal_rating !== null && i.personal_rating !== undefined) || Boolean(i.review?.trim()))
  const average = rated.length ? rated.reduce((sum, i) => sum + Number(i.personal_rating), 0) / rated.length : null

  if (userId) {
    const isOnline = onlineUsers.has(userId)
    return (
      <div className="page-stack">
        <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Voltar</button>
        {profileLoading && !profile ? (
          <p className="muted">Carregando perfil...</p>
        ) : profile ? (
          <>
            <section className="profile-hero">
              <AvatarWithPresence profile={profile} size="lg" online={isOnline} />
              <div className="profile-hero-info">
                <h2>{profile.display_name}</h2>
                <span>@{profile.username} · {formatLastSeen(profile.last_seen_at, isOnline)}</span>
                <p>{profile.bio || 'Sem bio.'}</p>
              </div>
              <div style={row}>{actions(profile.id)}</div>
            </section>

            <section className="profile-stats-grid">
              <div className="profile-stat"><b>{watched.length}</b><span>Assistidos</span></div>
              <div className="profile-stat"><b>{watchlist.length}</b><span>Na lista</span></div>
              <div className="profile-stat"><b>{average !== null ? average.toFixed(1) : '—'}</b><span>Média / 5</span></div>
              <div className="profile-stat"><b>{reviewed.length}</b><span>Críticas</span></div>
            </section>

            <div className="segmented-tabs">
              <button className={profileTab === 'watched' ? 'selected' : ''} onClick={() => setProfileTab('watched')}>Assistidos <span>{watched.length}</span></button>
              <button className={profileTab === 'watchlist' ? 'selected' : ''} onClick={() => setProfileTab('watchlist')}>Quero assistir <span>{watchlist.length}</span></button>
              <button className={profileTab === 'reviews' ? 'selected' : ''} onClick={() => setProfileTab('reviews')}>Avaliações <span>{evaluated.length}</span></button>
            </div>

            {profileTab === 'watched' && (
              watched.length ? (
                <div className="movie-grid">
                  {watched.map(w => {
                    const m = movieById(w.tmdb_id)
                    return (
                      <button key={w.tmdb_id} className="movie-card" onClick={() => onOpenMovie(m)}>
                        <div className="poster-wrap">
                          {poster(m.poster_path) ? <img src={poster(m.poster_path)!} alt={m.title} loading="lazy" /> : <div className="poster-fallback">{m.title}</div>}
                        </div>
                        <b>{m.title}</b>
                        <span>{w.personal_rating != null ? `${Number(w.personal_rating).toFixed(1)} / 5` : 'Sem nota'}</span>
                      </button>
                    )
                  })}
                </div>
              ) : <p className="muted">Nenhum filme assistido.</p>
            )}

            {profileTab === 'watchlist' && (
              watchlist.length ? (
                <div className="movie-grid">
                  {watchlist.map(w => {
                    const m = movieById(w.tmdb_id)
                    return (
                      <button key={w.tmdb_id} className="movie-card" onClick={() => onOpenMovie(m)}>
                        <div className="poster-wrap">
                          {poster(m.poster_path) ? <img src={poster(m.poster_path)!} alt={m.title} loading="lazy" /> : <div className="poster-fallback">{m.title}</div>}
                        </div>
                        <b>{m.title}</b>
                        <span>Na lista</span>
                      </button>
                    )
                  })}
                </div>
              ) : <p className="muted">Lista vazia.</p>
            )}

            {profileTab === 'reviews' && (
              evaluated.length ? (
                <div className="review-list">
                  {evaluated.map(w => {
                    const m = movieById(w.tmdb_id)
                    return (
                      <article className="review-card" key={w.tmdb_id}>
                        <div>
                          <b>{m.title}</b>
                          <span>{formatDate(w.watched_at)}{w.personal_rating != null ? ` · ${Number(w.personal_rating).toFixed(1)} / 5` : ''}</span>
                        </div>
                        {w.review && <p>{w.review}</p>}
                      </article>
                    )
                  })}
                </div>
              ) : <p className="muted">Sem avaliações.</p>
            )}
          </>
        ) : null}
      </div>
    )
  }

  return (
    <div className="page-stack">
      <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Voltar</button>
      <form className="search-panel" onSubmit={e => void search(e)}>
        <div className="search-input-wrap">
          <Search size={18} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar pessoas por @username..." />
          <button className="search-submit">Buscar</button>
        </div>
      </form>

      {recentConversations.length > 0 && (
        <section className="section-block">
          <div className="section-heading"><h2>Conversas recentes</h2></div>
          <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
            {recentConversations.map(({ profile: p, msg }) => {
              const unread = unreadBySender[p.id] ?? 0
              return (
                <button
                  key={p.id}
                  type="button"
                  className="outline-button"
                  onClick={() => onOpenChat(p.id)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexShrink: 0 }}
                >
                  <AvatarWithPresence profile={p} size="sm" online={onlineUsers.has(p.id)} />
                  <div style={{ textAlign: 'left' }}>
                    <strong style={{ display: 'block', fontSize: '0.88rem' }}>{p.display_name}</strong>
                    <span className="muted" style={{ fontSize: '0.76rem' }}>
                      {(msg.body || msg.movie_title || 'Filme').slice(0, 26)}
                    </span>
                  </div>
                  {unread > 0 && (
                    <span style={{ padding: '1px 6px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 700, background: '#f4c84b', color: '#09142a' }}>
                      {unread}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>
      )}

      <div className="search-input-wrap" style={{ maxWidth: 420 }}>
        <Search size={16} />
        <input value={friendFilter} onChange={e => setFriendFilter(e.target.value)} placeholder="Filtrar amigos e pedidos..." />
      </div>

      {results && list('Resultados', results, 'Ninguém encontrado.')}
      {list('Pedidos recebidos', byStatus(f => f.status === 'pending' && f.addressee === me), 'Nenhum pedido.')}
      {list('Amigos', byStatus(f => f.status === 'accepted'), 'Nenhum amigo ainda.')}
      {list('Enviados', byStatus(f => f.status === 'pending' && f.requester === me), 'Nada enviado.')}
    </div>
  )
}
