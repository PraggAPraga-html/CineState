import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { supabase } from './lib/supabase'
import { getMovies, getPopular, isTmdbConfigured, poster, searchMovies } from './lib/tmdb'
import type { Movie, Profile, PersonalMovie, WatchlistMovie } from './types'

import { SeriesShelf, useMySeries } from './Series'

const db = supabase!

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
  created_at: string
  edited_at?: string | null
  reply_to?: string | null
  movie_id?: number | null
  movie_title?: string | null
  movie_poster?: string | null
}

const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  alignItems: 'center',
}

type ProfileTab = 'watched' | 'watchlist' | 'reviews' | 'series'

// ---------- Online, offline e visto por último ----------
const OnlineContext = createContext<Set<string>>(new Set())

export function PresenceProvider({ me, children }: { me: string; children: ReactNode }) {
  const [online, setOnline] = useState<Set<string>>(new Set())

  useEffect(() => {
    let subscribed = false
    const touch = () => {
      void db.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', me).then(() => {})
    }
    const channel = db.channel('presence:cinestate', { config: { presence: { key: me } } })

    // online = app aberto e visível na tela
    const announce = () => {
      touch()
      if (!subscribed) return
      if (document.visibilityState === 'visible') void channel.track({ at: Date.now() })
      else void channel.untrack()
    }

    channel
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(channel.presenceState()))))
      .subscribe((status: string) => {
        subscribed = status === 'SUBSCRIBED'
        if (subscribed) announce()
        else setOnline(new Set())
      })

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') touch()
    }, 45_000)
    document.addEventListener('visibilitychange', announce)
    window.addEventListener('pagehide', touch)

    return () => {
      window.clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', announce)
      window.removeEventListener('pagehide', touch)
      void db.removeChannel(channel)
    }
  }, [me])

  return <OnlineContext.Provider value={online}>{children}</OnlineContext.Provider>
}

export function PresenceAvatar({ userId, children }: { userId: string; children: ReactNode }) {
  const isOnline = useContext(OnlineContext).has(userId)
  return (
    <div style={{ position: 'relative', display: 'inline-block', flex: '0 0 auto' }}>
      {children}
      <i
        title={isOnline ? 'Online' : 'Offline'}
        style={{
          position: 'absolute', right: 0, bottom: 0, width: 11, height: 11, borderRadius: '50%',
          border: '2px solid #071225', background: isOnline ? '#3ddc84' : '#8a93a5',
        }}
      />
    </div>
  )
}

function lastSeenText(value: string) {
  const date = new Date(value)
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (minutes < 1) return 'agora há pouco'
  if (minutes < 60) return `há ${minutes} min`
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  if (date.toDateString() === new Date().toDateString()) return `hoje às ${time}`
  if (date.toDateString() === yesterday.toDateString()) return `ontem às ${time}`
  return `em ${date.toLocaleDateString('pt-BR')} às ${time}`
}

export function LastSeen({ userId }: { userId: string }) {
  const isOnline = useContext(OnlineContext).has(userId)
  const [seen, setSeen] = useState<{ value: string | null; checked: number }>({ value: null, checked: 0 })

  useEffect(() => {
    if (isOnline) return
    let alive = true
    const fetchSeen = async () => {
      const { data } = await db.from('profiles').select('last_seen_at').eq('id', userId).maybeSingle()
      if (alive) setSeen({ value: data?.last_seen_at ?? null, checked: Date.now() })
    }
    void fetchSeen()
    const timer = window.setInterval(() => void fetchSeen(), 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [userId, isOnline])

  return (
    <small style={{ display: 'block', fontSize: 11, color: isOnline ? '#3ddc84' : '#8a93a5' }}>
      {isOnline ? 'online' : seen.value ? `visto por último ${lastSeenText(seen.value)}` : 'offline'}
    </small>
  )
}

// Número amarelo de mensagens não lidas
export function UnreadBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <b
      aria-label={`${count} mensagens não lidas`}
      style={{
        display: 'inline-grid', placeItems: 'center', minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9,
        background: '#f4c84b', color: '#10203a', fontSize: 11, fontWeight: 800, border: '1px solid #10203a',
      }}
    >
      {count > 99 ? '99+' : count}
    </b>
  )
}

function Pic({ p, size = 'sm' }: { p: Profile; size?: 'sm' | 'lg' }) {
  return (
    <div className={`avatar avatar-${size}`}>
      {p.avatar_url
        ? <img src={p.avatar_url} alt="" />
        : <span>{(p.display_name || p.username).slice(0, 1).toUpperCase()}</span>}
    </div>
  )
}

function formatDate(value: string) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR')
}

const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '😍', '🤔', '😴', '🤯', '👎', '💯', '🍿', '🎬', '⭐']

type Reaction = { message_id: string; user_id: string; emoji: string }

const toolButton: CSSProperties = {
  border: 0, background: 'transparent', color: '#eef3fc', fontSize: 12, fontWeight: 700, padding: '8px 9px', cursor: 'pointer',
}
const noteBar: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10,
  background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 12,
}
const recommendationText = (title: string) => `Recomendo: ${title}`

// Janela para escolher um filme do catálogo
function MoviePicker({ onPick, onClose }: { onPick: (m: Movie) => void; onClose: () => void }) {
  const [term, setTerm] = useState('')
  const [movies, setMovies] = useState<Movie[]>([])
  const [status, setStatus] = useState('Carregando...')

  useEffect(() => {
    let alive = true
    if (!isTmdbConfigured) {
      setStatus('Catálogo indisponível.')
      return
    }
    setStatus('Carregando...')
    const timer = window.setTimeout(async () => {
      try {
        const found = term.trim() ? await searchMovies(term.trim()) : await getPopular()
        if (!alive) return
        setMovies(found)
        setStatus(found.length ? '' : 'Nenhum filme encontrado.')
      } catch {
        if (alive) setStatus('Não foi possível buscar os filmes.')
      }
    }, 350)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [term])

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(1,7,17,.92)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="inline-form-card" style={{ width: 'min(100%, 420px)', maxHeight: '85dvh', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <b>Recomendar filme</b>
          <button type="button" className="outline-button" onClick={onClose}>Fechar</button>
        </div>
        <label>
          Buscar no catálogo
          <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Nome do filme" />
        </label>
        {status && <p className="muted">{status}</p>}
        <div style={{ overflowY: 'auto', minHeight: 0, display: 'grid', gap: 8 }}>
          {movies.map(movie => {
            const image = poster(movie.poster_path)
            return (
              <button key={movie.id} type="button" onClick={() => onPick(movie)} style={{ ...noteBar, color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                {image && <img src={image} alt="" loading="lazy" style={{ width: 40, borderRadius: 6 }} />}
                <b>{movie.title}</b>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function ChatPage({
  me,
  otherId,
  onBack,
  onOpenProfile,
  onOpenMovie,
  notify,
}: {
  me: string
  otherId: string
  onBack: () => void
  onOpenProfile: (id: string) => void
  onOpenMovie: (m: Movie) => void
  notify: (m: string) => void
}) {
  const [other, setOther] = useState<Profile | null>(null)
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null)
  const [editing, setEditing] = useState<DirectMessage | null>(null)
  const [attachment, setAttachment] = useState<Movie | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)
  const touchOnly = window.matchMedia('(hover: none)').matches

  const addMessages = useCallback((incoming: DirectMessage[]) => {
    setMessages(prev => {
      const byId = new Map([...prev, ...incoming].map(m => [m.id, m]))
      return [...byId.values()].sort((x, y) => x.created_at.localeCompare(y.created_at))
    })
  }, [])

  const loadReactions = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    const { data, error } = await db.from('message_reactions').select('message_id,user_id,emoji').in('message_id', ids)
    if (!error) setReactions((data ?? []) as Reaction[])
  }, [])

  const idsRef = useRef<string[]>([])
  idsRef.current = messages.map(m => m.id)
  const idsKey = idsRef.current.join(',')

  useEffect(() => {
    void loadReactions(idsRef.current)
  }, [idsKey, loadReactions])

  useEffect(() => {
    let alive = true

    void db.from('profiles').select('*').eq('id', otherId).maybeSingle()
      .then(({ data }) => { if (alive && data) setOther(data as Profile) })

    async function loadMessages() {
      const { data, error } = await db
        .from('direct_messages')
        .select('*')
        .or(`and(sender_id.eq.${me},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${me})`)
        .order('created_at', { ascending: false })
        .limit(100)

      if (!alive) return
      if (error) {
        notify('Não foi possível carregar o chat. Confira a tabela direct_messages.')
        return
      }
      // substitui a lista, para sumirem as mensagens apagadas enquanto o app estava fechado
      setMessages(((data ?? []) as DirectMessage[]).reverse())
      markRead()
    }

    // só marca como lida se a conversa estiver visível na tela
    function markRead() {
      if (document.visibilityState !== 'visible') return
      void db.rpc('mark_messages_read', { p_other: otherId }).then(() => {})
    }

    const isPair = (msg: DirectMessage) =>
      (msg.sender_id === me && msg.recipient_id === otherId) ||
      (msg.sender_id === otherId && msg.recipient_id === me)

    const channel = db
      .channel(`dm:${[me, otherId].sort().join(':')}:${Math.random()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as DirectMessage
        if (!isPair(msg)) return
        addMessages([msg])
        if (msg.sender_id === otherId) markRead()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as DirectMessage
        if (isPair(msg)) addMessages([msg])
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'direct_messages' }, payload => {
        const id = (payload.old as Partial<DirectMessage>).id
        setMessages(prev => prev.filter(m => m.id !== id))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, () => {
        void loadReactions(idsRef.current)
      })
      .subscribe()

    void loadMessages()
    // ao voltar para o app, busca o que mudou enquanto estava em segundo plano
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void loadMessages()
      void loadReactions(idsRef.current)
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      void db.removeChannel(channel)
    }
  }, [me, otherId, notify, addMessages, loadReactions])

  const lastId = messages[messages.length - 1]?.id
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [lastId])

  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }

  useEffect(() => cancelPress, [])

  function openActions(id: string) {
    setActive(id)
    setEmojiOpen(false)
  }

  function closeActions() {
    setActive(null)
    setEmojiOpen(false)
  }

  // celular: segurar o dedo abre as opções
  function startPress(e: PointerEvent<HTMLDivElement>, id: string) {
    e.stopPropagation()
    if (e.pointerType === 'mouse') return
    cancelPress()
    press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => openActions(id), 450) }
  }

  function movePress(e: PointerEvent<HTMLDivElement>) {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancelPress()
  }

  function startReply(message: DirectMessage) {
    if (editing) setText('')
    setEditing(null)
    setReplyTo(message)
    closeActions()
    inputRef.current?.focus()
  }

  function startEdit(message: DirectMessage) {
    setReplyTo(null)
    setAttachment(null)
    setEditing(message)
    setText(message.body)
    closeActions()
    inputRef.current?.focus()
  }

  async function removeMessage(message: DirectMessage) {
    closeActions()
    if (!window.confirm('Apagar esta mensagem para os dois?')) return
    const { data, error } = await db.from('direct_messages').delete().eq('id', message.id).select()
    if (error || !data?.length) {
      notify(error?.message || 'Não foi possível apagar. Confira o SQL do chat.')
      return
    }
    setMessages(prev => prev.filter(m => m.id !== message.id))
    if (replyTo?.id === message.id) setReplyTo(null)
    if (editing?.id === message.id) {
      setEditing(null)
      setText('')
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    closeActions()
    const mine = reactions.some(r => r.message_id === messageId && r.user_id === me && r.emoji === emoji)
    const { error } = mine
      ? await db.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', me).eq('emoji', emoji)
      : await db.from('message_reactions').insert({ message_id: messageId, user_id: me, emoji })
    if (error) notify(error.message)
    await loadReactions(idsRef.current)
  }

  async function openRecommended(message: DirectMessage) {
    const id = message.movie_id!
    try {
      const [found] = await getMovies([id])
      if (found) {
        onOpenMovie(found)
        return
      }
    } catch {
      // abre com os dados salvos na mensagem
    }
    onOpenMovie({ id, title: message.movie_title ?? 'Filme', poster_path: message.movie_poster ?? null, backdrop_path: null })
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    const clean = text.trim()
    if (sending || (!clean && !attachment)) return
    setSending(true)

    const { data, error } = editing
      ? await db.from('direct_messages')
          .update({ body: clean, edited_at: new Date().toISOString() })
          .eq('id', editing.id)
          .select()
          .single()
      : await db.from('direct_messages')
          .insert({
            sender_id: me,
            recipient_id: otherId,
            body: clean || recommendationText(attachment!.title),
            ...(replyTo ? { reply_to: replyTo.id } : {}),
            ...(attachment ? { movie_id: attachment.id, movie_title: attachment.title, movie_poster: attachment.poster_path } : {}),
          })
          .select()
          .single()

    if (error) {
      notify(error.message)
    } else if (data) {
      // avisa o celular de quem recebeu (edições não notificam)
      if (!editing) {
        // diagnóstico temporário: mostra na tela o resultado da notificação
        void db.functions.invoke('push', { body: { action: 'send', messageId: (data as DirectMessage).id } })
          .then(async ({ data: result, error: pushError }) => {
            if (!pushError) {
              window.alert(`Push: ${result?.report ?? 'função antiga, sem relatório'}`)
              return
            }
            const response = (pushError as { context?: Response }).context
            const detail = await response?.clone?.().text().catch(() => '')
            window.alert(`Push falhou: ${response?.status ?? ''} ${detail || pushError.message}`)
          })
      }
      addMessages([data as DirectMessage])
      setText('')
      setReplyTo(null)
      setEditing(null)
      setAttachment(null)
    }
    setSending(false)
  }

  const nameOf = (id: string) => (id === me ? 'Você' : other?.display_name ?? 'Amigo')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, height: 'calc(100dvh - 200px)', minHeight: 320 }}>
      <div style={{ ...row, flexWrap: 'nowrap' }}>
        <button type="button" className="back-link" onClick={onBack} aria-label="Voltar">←</button>
        {other && (
          <button
            type="button"
            onClick={() => onOpenProfile(other.id)}
            style={{ ...row, flexWrap: 'nowrap', border: 0, background: 'transparent', color: 'inherit', textAlign: 'left', padding: 0 }}
          >
            <PresenceAvatar userId={other.id}><Pic p={other} /></PresenceAvatar>
            <div>
              <b>{other.display_name}</b>
              <div className="muted" style={{ fontSize: 12 }}>@{other.username}</div>
              <LastSeen userId={other.id} />
            </div>
          </button>
        )}
      </div>

      <div
        ref={listRef}
        onPointerDown={closeActions}
        style={{
          flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 8,
          padding: 12, borderRadius: 13, background: 'var(--panel)', border: '1px solid var(--border)',
        }}
      >
        {messages.length === 0
          ? <p className="muted">Nenhuma mensagem ainda. Mande o primeiro oi.</p>
          : messages.map((m, index) => {
            const mine = m.sender_id === me
            const quoted = m.reply_to ? messages.find(x => x.id === m.reply_to) : undefined
            const own = reactions.filter(r => r.message_id === m.id)
            const image = m.movie_id ? poster(m.movie_poster ?? null) : null
            return (
              <div
                key={m.id}
                id={`msg-${m.id}`}
                onPointerEnter={e => { if (e.pointerType === 'mouse') openActions(m.id) }}
                onPointerLeave={e => { cancelPress(); if (e.pointerType === 'mouse') closeActions() }}
                onPointerDown={e => startPress(e, m.id)}
                onPointerMove={movePress}
                onPointerUp={cancelPress}
                onPointerCancel={cancelPress}
                onContextMenu={e => { if (touchOnly) e.preventDefault() }}
                style={{
                  position: 'relative', alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%',
                  display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start',
                  ...(touchOnly ? { userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } : {}),
                }}
              >
                {active === m.id && (
                  <div
                    onPointerDown={e => e.stopPropagation()}
                    style={{
                      position: 'absolute', zIndex: 5, [index < 3 ? 'top' : 'bottom']: '100%', [mine ? 'right' : 'left']: 0,
                      display: emojiOpen ? 'grid' : 'flex', gridTemplateColumns: 'repeat(6, 36px)',
                      background: '#08162c', border: '1px solid var(--border)', borderRadius: 12, padding: 3, whiteSpace: 'nowrap',
                    }}
                  >
                    {emojiOpen
                      ? EMOJIS.map(emoji => (
                        <button key={emoji} type="button" onClick={() => void toggleReaction(m.id, emoji)} style={{ ...toolButton, fontSize: 20, padding: 4 }}>{emoji}</button>
                      ))
                      : <>
                        <button type="button" style={toolButton} onClick={() => startReply(m)}>Responder</button>
                        <button type="button" style={toolButton} onClick={() => setEmojiOpen(true)}>Reagir</button>
                        {mine && <button type="button" style={toolButton} onClick={() => startEdit(m)}>Editar</button>}
                        {mine && <button type="button" style={{ ...toolButton, color: '#ff9aa4' }} onClick={() => void removeMessage(m)}>Apagar</button>}
                      </>}
                  </div>
                )}

                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    background: mine ? '#f4c84b' : '#22395f',
                    color: mine ? '#10203a' : '#eef3fc',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {m.reply_to && (
                    <div
                      onClick={() => document.getElementById(`msg-${m.reply_to}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
                      style={{ borderLeft: '3px solid currentColor', padding: '3px 8px', marginBottom: 5, borderRadius: 4, background: 'rgba(0,0,0,.12)', fontSize: 12, cursor: 'pointer' }}
                    >
                      <b style={{ display: 'block' }}>{quoted ? nameOf(quoted.sender_id) : 'Resposta'}</b>
                      {quoted ? quoted.body.slice(0, 90) : 'Mensagem indisponível'}
                    </div>
                  )}
                  {m.movie_id && (
                    <button type="button" onClick={() => void openRecommended(m)} style={{ display: 'block', width: 140, padding: 0, border: 0, background: 'transparent', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                      {image && <img src={image} alt="" draggable={false} style={{ width: '100%', borderRadius: 8 }} />}
                      <b style={{ display: 'block' }}>{m.movie_title}</b>
                      <span style={{ fontSize: 11, textDecoration: 'underline' }}>Ver filme</span>
                    </button>
                  )}
                  {!(m.movie_id && m.body === recommendationText(m.movie_title ?? '')) && <div>{m.body}</div>}
                  <div style={{ fontSize: 10, opacity: 0.65, textAlign: 'right' }}>
                    {m.edited_at ? 'editada · ' : ''}
                    {new Date(m.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>

                {own.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                    {[...new Set(own.map(r => r.emoji))].map(emoji => {
                      const list = own.filter(r => r.emoji === emoji)
                      const reacted = list.some(r => r.user_id === me)
                      return (
                        <button
                          key={emoji}
                          type="button"
                          title={list.map(r => nameOf(r.user_id)).join(', ')}
                          onClick={() => void toggleReaction(m.id, emoji)}
                          style={{ border: `1px solid ${reacted ? '#f4c84b' : 'var(--border)'}`, background: reacted ? 'rgba(244,200,75,.18)' : '#08162c', color: '#eef3fc', borderRadius: 10, padding: '2px 8px', fontSize: 13, cursor: 'pointer' }}
                        >
                          {emoji} {list.length}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
      </div>

      {(replyTo || editing || attachment) && (
        <div style={noteBar}>
          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {editing && <div>Editando: {editing.body}</div>}
            {replyTo && <div>Respondendo a {nameOf(replyTo.sender_id)}: {replyTo.body}</div>}
            {attachment && <div>Filme: <b>{attachment.title}</b></div>}
          </div>
          <button
            type="button"
            className="outline-button"
            onClick={() => { if (editing) setText(''); setEditing(null); setReplyTo(null); setAttachment(null) }}
          >
            Cancelar
          </button>
        </div>
      )}

      <form onSubmit={e => void send(e)} style={{ ...row, flexWrap: 'nowrap' }}>
        <button
          type="button"
          className="outline-button"
          onClick={() => setPickerOpen(true)}
          disabled={Boolean(editing)}
          aria-label="Recomendar filme"
          title="Recomendar filme"
        >
          🎬
        </button>
        <input
          ref={inputRef}
          value={text}
          onChange={e => setText(e.target.value)}
          maxLength={2000}
          placeholder="Escreva uma mensagem..."
          style={{ flex: 1, minWidth: 0, padding: '12px 13px', borderRadius: 10, border: '1px solid var(--border)', background: '#08162c', color: '#eef3fc', fontSize: 16 }}
        />
        <button className="primary-button" disabled={sending || (!text.trim() && !attachment)}>
          {sending ? 'Enviando...' : editing ? 'Salvar' : 'Enviar'}
        </button>
      </form>

      {pickerOpen && <MoviePicker onClose={() => setPickerOpen(false)} onPick={movie => { setAttachment(movie); setPickerOpen(false) }} />}
    </div>
  )
}

// ---------- Selos de perfil ----------
type BadgeStats = {
  months: number
  groups: number
  watched: number
  same_day: number
  reviews: number
  rated: number
  average: number | null
  max_ratings: number
  friends: number
  recommendations: number
  hosted: number
  movie_ids: number[]
}

type Badge = { icon: string; name: string; how: string; earned: boolean; progress?: string }

const AGE_BADGES = [
  { months: 1, icon: '🌱', name: 'Broto', how: '1 mês de conta' },
  { months: 6, icon: '🌿', name: 'Muda', how: '6 meses de conta' },
  { months: 12, icon: '🪴', name: 'Planta', how: '1 ano de conta' },
  { months: 36, icon: '🌲', name: 'Árvore jovem', how: '3 anos de conta' },
  { months: 60, icon: '🌳', name: 'Árvore crescida', how: '5 anos de conta' },
]

function buildBadges(s: BadgeStats, movies: Movie[]): Badge[] {
  const goal = (icon: string, name: string, how: string, value: number, target: number): Badge => ({
    icon, name, how, earned: value >= target, progress: `${Math.min(value, target)}/${target}`,
  })
  // selos de tempo evoluem: mostra o mais alto conquistado e o próximo
  const highest = AGE_BADGES.filter(a => s.months >= a.months).pop()
  const next = AGE_BADGES.find(a => s.months < a.months)
  const age: Badge[] = [
    ...(highest ? [{ ...highest, earned: true }] : []),
    ...(next ? [{ ...next, earned: false }] : []),
  ]
  const genres = new Set(movies.flatMap(m => m.genres?.map(g => g.id) ?? [])).size
  const classics = movies.filter(m => m.release_date && m.release_date < '1970').length
  const demanding = s.rated >= 10 && s.average !== null && Number(s.average) < 2.5

  return [
    ...age,
    goal('🎉', 'Extrovertido', 'Esteja em 5 grupos', s.groups, 5),
    goal('🎟️', 'Primeira sessão', 'Marque 1 filme como assistido', s.watched, 1),
    goal('🍿', 'Pipoqueiro', 'Assista a 25 filmes', s.watched, 25),
    goal('🎬', 'Cinéfilo', 'Assista a 100 filmes', s.watched, 100),
    goal('🔥', 'Maratonista', '3 filmes no mesmo dia', s.same_day, 3),
    goal('🗺️', 'Explorador', 'Filmes de 10 gêneros diferentes', genres, 10),
    goal('🕰️', 'Viajante do tempo', 'Um filme de antes de 1970', classics, 1),
    goal('✍️', 'Crítico', 'Escreva 20 comentários', s.reviews, 20),
    { icon: '🧐', name: 'Exigente', how: 'Média abaixo de 2,5 com pelo menos 10 notas', earned: demanding },
    goal('💖', 'Coração mole', 'Dê 10 notas máximas', s.max_ratings, 10),
    goal('🤝', 'Popular', 'Tenha 10 amigos', s.friends, 10),
    goal('📣', 'Curador', 'Recomende 10 filmes no chat', s.recommendations, 10),
    goal('👑', 'Anfitrião', 'Crie um grupo com 5 membros', s.hosted, 1),
  ]
}

export function ProfileBadges({ userId }: { userId: string }) {
  const [badges, setBadges] = useState<Badge[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [selected, setSelected] = useState<Badge | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [beta, setBeta] = useState(false)
  const [savingBeta, setSavingBeta] = useState(false)

  useEffect(() => {
    let alive = true
    setBeta(false)
    async function loadBeta() {
      const { data } = await db.from('beta_testers').select('user_id').eq('user_id', userId).maybeSingle()
      if (alive) setBeta(Boolean(data))
    }
    void db.rpc('is_app_admin').then((res: { data: unknown }) => { if (alive) setIsAdmin(res.data === true) })
    void loadBeta()
    const channel = db
      .channel(`beta:${userId}:${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'beta_testers' }, () => { void loadBeta() })
      .subscribe()
    return () => {
      alive = false
      void db.removeChannel(channel)
    }
  }, [userId])

  async function toggleBeta() {
    setSavingBeta(true)
    const { error } = beta
      ? await db.from('beta_testers').delete().eq('user_id', userId)
      : await db.from('beta_testers').insert({ user_id: userId })
    setSavingBeta(false)
    if (error) { window.alert(`Não foi possível alterar o selo: ${error.message}`); return }
    setBeta(!beta)
    setSelected(null)
  }

  useEffect(() => {
    let alive = true
    setBadges(null)
    setFailed(false)
    setSelected(null)
    setShowAll(false)

    async function load() {
      const { data, error } = await db.rpc('get_profile_badges', { p_user: userId })
      if (!alive) return
      if (error || !data) {
        setFailed(true)
        return
      }
      const stats = data as BadgeStats
      setBadges(buildBadges(stats, []))
      // gêneros e ano vêm do catálogo
      if (isTmdbConfigured && stats.movie_ids.length) {
        const movies = await getMovies(stats.movie_ids.slice(0, 200))
        if (alive) setBadges(buildBadges(stats, movies))
      }
    }

    void load()
    return () => { alive = false }
  }, [userId])

  if (failed) return <p className="muted">Não foi possível carregar os selos.</p>
  if (!badges) return <p className="muted">Carregando selos...</p>

  const allBadges: Badge[] = [{ icon: '🧪', name: 'Beta tester', how: 'Concedido pelo criador do CineState a quem ajudou a testar', earned: beta }, ...badges]
  const visible = showAll ? allBadges : allBadges.filter(b => b.earned)

  return (
    <section style={{ display: 'grid', gap: 8 }}>
      <div style={{ ...row }}>
        {visible.map(badge => (
          <button
            key={badge.name}
            type="button"
            onClick={() => setSelected(current => current?.name === badge.name ? null : badge)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px', borderRadius: 20, fontSize: 12, fontWeight: 700, cursor: 'pointer',
              color: '#eef3fc', background: badge.earned ? 'rgba(244,200,75,.14)' : 'transparent',
              border: `1px solid ${badge.earned ? '#f4c84b' : 'var(--border)'}`, opacity: badge.earned ? 1 : 0.55,
            }}
          >
            <span style={{ fontSize: 17 }}>{badge.icon}</span>{badge.name}
          </button>
        ))}
        {!visible.length && <span className="muted">Nenhum selo ainda.</span>}
        <button type="button" className="outline-button" onClick={() => { setShowAll(v => !v); setSelected(null) }}>
          {showAll ? 'Só conquistados' : 'Ver todos os selos'}
        </button>
        {isAdmin && (
          <button type="button" className="primary-button" onClick={() => void toggleBeta()} disabled={savingBeta}>
            {beta ? 'Remover Beta tester' : 'Dar selo Beta tester'}
          </button>
        )}
      </div>
      {selected && (
        <p className="muted" style={{ margin: 0 }}>
          {selected.icon} <b>{selected.name}:</b> {selected.how}. {selected.earned ? 'Conquistado!' : selected.progress ? `Progresso: ${selected.progress}` : 'Ainda não conquistado.'}
        </p>
      )}
    </section>
  )
}

export function SocialPage({
  userId,
  me,
  unread,
  onOpen,
  onOpenChat,
  onBack,
  onOpenMovie,
  onChange,
  notify,
}: {
  userId: string
  me: string
  unread: Record<string, number>
  onOpen: (id: string) => void
  onOpenChat: (id: string) => void
  onBack: () => void
  onOpenMovie: (m: Movie) => void
  onChange: () => void
  notify: (m: string) => void
}) {
  const [links, setLinks] = useState<Friendship[]>([])
  const [people, setPeople] = useState<Profile[]>([])
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Profile[] | null>(null)

  const [profile, setProfile] = useState<Profile | null>(null)
  const [watched, setWatched] = useState<PersonalMovie[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistMovie[]>([])
  const [movies, setMovies] = useState<Movie[]>([])
  const [profileLoading, setProfileLoading] = useState(false)
  const series = useMySeries(userId)
  const [profileTab, setProfileTab] = useState<ProfileTab>('watched')

  const load = useCallback(async () => {
    const { data, error } = await db.from('friendships').select('*')

    if (error) {
      notify('Não foi possível carregar amizades. O SQL social.sql foi executado?')
      return
    }

    const list = (data ?? []) as Friendship[]
    setLinks(list)

    const ids = list.map(f => f.requester === me ? f.addressee : f.requester)
    const res = ids.length
      ? await db.from('profiles').select('*').in('id', ids)
      : { data: [] }

    setPeople((res.data ?? []) as Profile[])
  }, [me, notify])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const channel = db
      .channel(`realtime:social:${me}:${userId || 'list'}:${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => { void load() })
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
        db.from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle(),

        db.from('watched_movies')
          .select('tmdb_id,watched_at,personal_rating,review,is_favorite')
          .eq('user_id', userId)
          .order('watched_at', { ascending: false }),

        db.from('watchlist_movies')
          .select('tmdb_id,added_at')
          .eq('user_id', userId)
          .order('added_at', { ascending: false }),
      ])

      if (!alive) return

      if (profileRes.error || !profileRes.data) {
        notify('Não foi possível carregar este perfil.')
        setProfileLoading(false)
        return
      }

      if (watchedRes.error || watchlistRes.error) {
        notify(
          'Não foi possível carregar as listas. Confira as permissões de leitura no Supabase.'
        )
        setProfile(profileRes.data as Profile)
        setProfileLoading(false)
        return
      }

      const watchedRows = (watchedRes.data ?? []) as PersonalMovie[]
      const watchlistRows = (watchlistRes.data ?? []) as WatchlistMovie[]

      setProfile(profileRes.data as Profile)
      setWatched(watchedRows)
      setWatchlist(watchlistRows)

      const ids = [...new Set([
        ...watchedRows.map(item => item.tmdb_id),
        ...watchlistRows.map(item => item.tmdb_id),
      ])]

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

    const channel = db
      .channel(`realtime:profile:${userId}:${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watched_movies', filter: `user_id=eq.${userId}` }, () => { void openProfile() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watchlist_movies', filter: `user_id=eq.${userId}` }, () => { void openProfile() })
      .subscribe()

    return () => {
      alive = false
      void db.removeChannel(channel)
    }
  }, [userId, notify])

  async function search(e: FormEvent) {
    e.preventDefault()

    const term = query.trim()
      .replace(/^@/, '')
      .replace(/[^a-zA-Z0-9_]/g, '')
      .toLowerCase()

    if (!term) return

    const { data, error } = await db
      .from('profiles')
      .select('*')
      .ilike('username', `${term.replace(/_/g, '\\_')}%`)
      .limit(20)

    if (error) notify(error.message)
    setResults((data ?? []) as Profile[])
  }

  async function act(kind: 'add' | 'accept' | 'remove', other: string) {
    const link = links.find(f => f.requester === other || f.addressee === other)

    if (kind === 'remove' && link?.status === 'accepted' &&
      !window.confirm('Desfazer a amizade?')) return

    const res = kind === 'add'
      ? await db.from('friendships')
          .insert({ requester: me, addressee: other })
          .select()
      : kind === 'accept'
        ? await db.from('friendships')
            .update({ status: 'accepted' })
            .eq('requester', other)
            .eq('addressee', me)
            .select()
        : await db.from('friendships')
            .delete()
            .eq('requester', link?.requester ?? me)
            .eq('addressee', link?.addressee ?? other)
            .select()

    if (res.error || !res.data?.length) {
      notify('Não foi possível concluir. Atualize a página.')
    } else {
      notify(
        kind === 'add'
          ? 'Solicitação enviada!'
          : kind === 'accept'
            ? 'Agora vocês são amigos!'
            : 'Feito.'
      )
    }

    await load()
    onChange()
  }

  function actions(id: string) {
    if (id === me) return null

    const link = links.find(f => f.requester === id || f.addressee === id)

    if (!link) {
      return (
        <button className="primary-button" onClick={() => void act('add', id)}>
          Adicionar amigo
        </button>
      )
    }

    if (link.status === 'accepted') {
      return (
        <button className="outline-button" onClick={() => void act('remove', id)}>
          Desfazer amizade
        </button>
      )
    }

    if (link.requester === me) {
      return (
        <button className="outline-button" onClick={() => void act('remove', id)}>
          Cancelar solicitação
        </button>
      )
    }

    return (
      <div style={row}>
        <button className="primary-button" onClick={() => void act('accept', id)}>
          Aceitar
        </button>
        <button className="outline-button" onClick={() => void act('remove', id)}>
          Recusar
        </button>
      </div>
    )
  }

  const list = (title: string, items: Profile[], empty: string) => (
    <section className="section-block">
      <div className="section-heading"><h2>{title}</h2></div>
      {items.length
        ? items.map(p => (
          <div
            key={p.id}
            style={{ ...row, justifyContent: 'space-between', marginBottom: 10 }}
          >
            <button
              className="member-pill"
              style={{ color: 'inherit', textAlign: 'left' }}
              onClick={() => onOpen(p.id)}
            >
              <PresenceAvatar userId={p.id}><Pic p={p} /></PresenceAvatar>
              <div><b>{p.display_name}</b><span>@{p.username}</span><LastSeen userId={p.id} /></div>
            </button>
            {(Boolean(unread[p.id]) || links.some(f => f.status === 'accepted' && (f.requester === p.id || f.addressee === p.id))) && (
              <button type="button" className="primary-button" onClick={() => onOpenChat(p.id)}>
                Chat <UnreadBadge count={unread[p.id] ?? 0} />
              </button>
            )}
            {actions(p.id)}
          </div>
        ))
        : <p className="muted">{empty}</p>}
    </section>
  )

  const byStatus = (test: (f: Friendship) => boolean) =>
    people.filter(p => links.some(f =>
      (f.requester === p.id || f.addressee === p.id) && test(f)
    ))

  const movieById = (id: number): Movie =>
    movies.find(m => m.id === id) ?? {
      id,
      title: `Filme #${id}`,
      poster_path: null,
      backdrop_path: null,
    }

  const rated = watched.filter(item =>
    item.personal_rating !== null && item.personal_rating !== undefined
  )

  const reviewed = watched.filter(item => Boolean(item.review?.trim()))

  const evaluated = watched.filter(item =>
    item.personal_rating !== null && item.personal_rating !== undefined ||
    Boolean(item.review?.trim())
  )

  const average = rated.length
    ? rated.reduce((sum, item) => sum + Number(item.personal_rating), 0) / rated.length
    : null

  if (userId) {
    return (
      <div className="page-stack">
        <button className="back-link" onClick={onBack}>← Voltar</button>

        {profileLoading && !profile
          ? <p className="muted">Carregando perfil...</p>
          : !profile
            ? <p className="muted">Perfil não encontrado.</p>
            : <>
              <section className="profile-hero">
                <PresenceAvatar userId={profile.id}><Pic p={profile} size="lg" /></PresenceAvatar>
                <div className="profile-hero-info">
                  <h2>{profile.display_name}</h2>
                  <span>@{profile.username}</span>
                  <LastSeen userId={profile.id} />
                  <p>{profile.bio || 'Ainda não escreveu uma bio.'}</p>
                </div>
              </section>

              <ProfileBadges userId={profile.id} />

              {actions(profile.id)}

              {links.some(f => f.status === 'accepted' && (f.requester === profile.id || f.addressee === profile.id)) && (
                <button type="button" className="primary-button" onClick={() => onOpenChat(profile.id)}>
                  Chat <UnreadBadge count={unread[profile.id] ?? 0} />
                </button>
              )}

              <section className="profile-stats-grid">
                <div className="profile-stat">
                  <b>{watched.length}</b>
                  <span>Assistidos</span>
                </div>
                <div className="profile-stat">
                  <b>{watchlist.length}</b>
                  <span>Quero assistir</span>
                </div>
                <div className="profile-stat">
                  <b>{rated.length}</b>
                  <span>Com nota</span>
                </div>
                <div className="profile-stat">
                  <b>{average !== null ? average.toFixed(1) : '—'}</b>
                  <span>Média pessoal / 5</span>
                </div>
              </section>

              <section className="section-block">
                <div className="section-heading">
                  <div>
                    <h2>Estante de {profile.display_name}</h2>
                    <p>Filmes, notas e opiniões deste perfil.</p>
                  </div>
                </div>

                <div className="segmented-filter" style={{ flexWrap: 'wrap' }}>
                  <button
                    className={profileTab === 'watched' ? 'selected' : ''}
                    onClick={() => setProfileTab('watched')}
                  >
                    Assistidos ({watched.length})
                  </button>
                  <button
                    className={profileTab === 'watchlist' ? 'selected' : ''}
                    onClick={() => setProfileTab('watchlist')}
                  >
                    Quero assistir ({watchlist.length})
                  </button>
                  <button
                    className={profileTab === 'reviews' ? 'selected' : ''}
                    onClick={() => setProfileTab('reviews')}
                  >
                    Avaliações ({evaluated.length + series.ratings.length})
                  </button>
                  <button
                    className={profileTab === 'series' ? 'selected' : ''}
                    onClick={() => setProfileTab('series')}
                  >
                    Episódios ({series.watched.length})
                  </button>
                </div>

                {profileTab === 'watched' && (
                  watched.length > 0
                    ? <div className="movie-grid">
                      {watched.map(item => {
                        const movie = movieById(item.tmdb_id)
                        const image = poster(movie.poster_path)

                        return (
                          <button
                            key={item.tmdb_id}
                            className="movie-card"
                            onClick={() => onOpenMovie(movie)}
                            style={{ textAlign: 'left' }}
                          >
                            <div className="poster-wrap">
                              {image
                                ? <img src={image} alt={movie.title} loading="lazy" />
                                : <div className="poster-fallback"><span>{movie.title}</span></div>}
                            </div>
                            <b>{movie.title}</b>
                            <span className="muted">
                              Assistido em {formatDate(item.watched_at)}
                            </span>
                            {item.personal_rating !== null && (
                              <span style={{ color: 'var(--yellow)' }}>
                                ★ {Number(item.personal_rating).toFixed(1)} / 5
                              </span>
                            )}
                            {item.is_favorite && (
                              <span style={{ color: '#ff9aa4' }}>♥ Favorito</span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    : <p className="muted">Nenhum filme assistido ainda.</p>
                )}

                {profileTab === 'watchlist' && (
                  watchlist.length > 0
                    ? <div className="movie-grid">
                      {watchlist.map(item => {
                        const movie = movieById(item.tmdb_id)
                        const image = poster(movie.poster_path)

                        return (
                          <button
                            key={item.tmdb_id}
                            className="movie-card"
                            onClick={() => onOpenMovie(movie)}
                            style={{ textAlign: 'left' }}
                          >
                            <div className="poster-wrap">
                              {image
                                ? <img src={image} alt={movie.title} loading="lazy" />
                                : <div className="poster-fallback"><span>{movie.title}</span></div>}
                            </div>
                            <b>{movie.title}</b>
                            <span className="muted">
                              Adicionado em {formatDate(item.added_at)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    : <p className="muted">Nenhum filme na lista Quero assistir.</p>
                )}

                {profileTab === 'reviews' && (
                  evaluated.length > 0
                    ? <div style={{ display: 'grid', gap: 12 }}>
                      {evaluated.map(item => {
                        const movie = movieById(item.tmdb_id)

                        return (
                          <article
                            key={item.tmdb_id}
                            style={{
                              padding: 15,
                              borderRadius: 13,
                              background: 'var(--panel)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <div style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 10,
                              flexWrap: 'wrap',
                            }}>
                              <b>{movie.title}</b>
                              {item.personal_rating !== null && (
                                <strong style={{ color: 'var(--yellow)' }}>
                                  ★ {Number(item.personal_rating).toFixed(1)} / 5
                                </strong>
                              )}
                            </div>
                            <p style={{
                              color: 'var(--muted)',
                              fontSize: 12,
                              lineHeight: 1.6,
                              whiteSpace: 'pre-wrap',
                            }}>
                              {item.review?.trim() || 'Nota registrada, sem crítica escrita.'}
                            </p>
                            <div style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                            }}>
                              <span className="muted">
                                Assistido em {formatDate(item.watched_at)}
                              </span>
                              <button
                                className="outline-button"
                                onClick={() => onOpenMovie(movie)}
                              >
                                Ver filme
                              </button>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                    : <p className="muted">Este perfil ainda não tem avaliações.</p>
                )}
                {profileTab === 'series' && <SeriesShelf data={series} viewerId={me} mode="watched" />}
                {profileTab === 'reviews' && <SeriesShelf data={series} viewerId={me} mode="reviews" />}
              </section>

              {profileTab !== 'reviews' && profileTab !== 'series' && reviewed.length > 0 && (
                <section className="section-block">
                  <div className="section-heading">
                    <div>
                      <h2>Críticas de {profile.display_name}</h2>
                      <p>Opiniões escritas sobre os filmes assistidos.</p>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 12 }}>
                    {reviewed.map(item => (
                      <article
                        key={item.tmdb_id}
                        style={{
                          padding: 15,
                          borderRadius: 13,
                          background: 'var(--panel)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <b>{movieById(item.tmdb_id).title}</b>
                        {item.personal_rating !== null && (
                          <span style={{ color: 'var(--yellow)', marginLeft: 10 }}>
                            ★ {Number(item.personal_rating).toFixed(1)} / 5
                          </span>
                        )}
                        <p style={{
                          color: 'var(--muted)',
                          fontSize: 12,
                          lineHeight: 1.6,
                          whiteSpace: 'pre-wrap',
                        }}>
                          {item.review}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </>}
      </div>
    )
  }

  return (
    <div className="page-stack">
      <button className="back-link" onClick={onBack}>← Voltar</button>

      <form className="inline-form-card" onSubmit={e => void search(e)}>
        <label>
          Buscar pessoa pelo @
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="@usuario"
            autoCapitalize="none"
          />
        </label>
        <button className="primary-button">Buscar</button>
      </form>

      {results && list('Resultados', results, 'Ninguém encontrado com esse @.')}
      {list(
        'Solicitações recebidas',
        byStatus(f => f.status === 'pending' && f.addressee === me),
        'Nenhuma solicitação nova.'
      )}
      {list(
        'Amigos',
        byStatus(f => f.status === 'accepted'),
        'Você ainda não adicionou ninguém.'
      )}
      {list(
        'Solicitações enviadas',
        byStatus(f => f.status === 'pending' && f.requester === me),
        'Nenhuma pendente.'
      )}
    </div>
  )
}

export function AvatarCropper({
  file,
  onDone,
  onCancel,
}: {
  file: File
  onDone: (b: Blob) => void
  onCancel: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [angle, setAngle] = useState(0)
  const [pos, setPos] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const image = new Image()

    image.onload = () => setImg(image)
    image.onerror = () => {
      window.alert('Não foi possível abrir essa imagem.')
      onCancel()
    }
    image.src = url

    return () => {
      image.onload = null
      image.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  useEffect(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')

    if (!c || !ctx || !img) return

    const rad = angle * Math.PI / 180
    const scale =
      c.width * (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad))) /
      Math.min(img.width, img.height) * zoom

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#071225'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.translate(c.width / 2 + pos.x, c.height / 2 + pos.y)
    ctx.rotate(rad)
    ctx.scale(scale, scale)
    ctx.drawImage(img, -img.width / 2, -img.height / 2)
  }, [img, zoom, angle, pos])

  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return

    const k = e.currentTarget.width / e.currentTarget.clientWidth
    const dx = (e.clientX - drag.current.x) * k
    const dy = (e.clientY - drag.current.y) * k

    drag.current = { x: e.clientX, y: e.clientY }
    setPos(p => ({ x: p.x + dx, y: p.y + dy }))
  }

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 80,
      background: 'rgba(1,7,17,.92)',
      display: 'grid',
      placeItems: 'center',
      padding: 16,
      overflow: 'auto',
    }}>
      <div className="inline-form-card" style={{ width: 'min(100%, 340px)' }}>
        <b>Ajuste sua foto (arraste para posicionar)</b>
        <canvas
          ref={canvas}
          width={512}
          height={512}
          style={{
            width: '100%',
            borderRadius: '50%',
            touchAction: 'none',
            cursor: 'grab',
          }}
          onPointerDown={e => {
            drag.current = { x: e.clientX, y: e.clientY }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={move}
          onPointerUp={() => { drag.current = null }}
          onPointerCancel={() => { drag.current = null }}
        />
        <label>
          Zoom
          <input
            type="range"
            min="1"
            max="4"
            step="0.05"
            value={zoom}
            onChange={e => setZoom(Number(e.target.value))}
          />
        </label>
        <label>
          Ângulo ({angle}°)
          <input
            type="range"
            min="-180"
            max="180"
            value={angle}
            onChange={e => setAngle(Number(e.target.value))}
          />
        </label>
        <div style={row}>
          <button
            type="button"
            className="primary-button"
            disabled={!img}
            onClick={() => canvas.current?.toBlob(
              b => b && onDone(b),
              'image/jpeg',
              0.9
            )}
          >
            Usar foto
          </button>
          <button type="button" className="outline-button" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}


