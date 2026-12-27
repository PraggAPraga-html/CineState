import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent, type CSSProperties } from 'react'
import { Check, CheckCheck } from 'lucide-react'
import { supabase } from './lib/supabase'
import { getMovies, isTmdbConfigured, poster } from './lib/tmdb'
import type { Movie, Profile, PersonalMovie, WatchlistMovie } from './types'

const db = supabase!

export type Friendship = { requester: string; addressee: string; status: 'pending' | 'accepted' }
export type DirectMessage = {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  read_at?: string | null
  created_at: string
}

const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }

type ProfileTab = 'watched' | 'watchlist' | 'reviews'

function Pic({ p, size = 'sm' }: { p: Profile; size?: 'sm' | 'lg' }) {
  return (
    <div className={`avatar avatar-${size}`}>
      {p.avatar_url ? (
        <img src={p.avatar_url} alt="" />
      ) : (
        <span>{(p.display_name || p.username).slice(0, 1).toUpperCase()}</span>
      )}
    </div>
  )
}

function formatDate(value: string) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR')
}

function formatMessageTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function DirectChat({
  me,
  otherId,
  otherName,
  onReadMessages,
  notify,
}: {
  me: string
  otherId: string
  otherName: string
  onReadMessages?: (senderId: string) => void
  notify: (m: string) => void
}) {
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const onReadRef = useRef(onReadMessages)
  onReadRef.current = onReadMessages

  useEffect(() => {
    if (!me || !otherId || me === otherId) return
    let alive = true

    async function markIncomingAsRead() {
      const readAt = new Date().toISOString()
      const { data, error } = await db
        .from('direct_messages')
        .update({ read_at: readAt })
        .eq('recipient_id', me)
        .eq('sender_id', otherId)
        .is('read_at', null)
        .select('id')

      if (!alive) return
      if (error) {
        onReadRef.current?.(otherId)
        return
      }
      if (data && data.length > 0) {
        const ids = new Set(data.map(item => item.id))
        setMessages(prev => prev.map(m => (ids.has(m.id) ? { ...m, read_at: readAt } : m)))
        onReadRef.current?.(otherId)
      }
    }

    async function loadMessages() {
      const { data, error } = await db
        .from('direct_messages')
        .select('*')
        .or(`and(sender_id.eq.${me},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${me})`)
        .order('created_at', { ascending: true })
        .limit(100)

      if (!alive) return
      if (error) {
        notify('Não foi possível carregar o chat. Confira a tabela direct_messages.')
        return
      }
      setMessages((data ?? []) as DirectMessage[])
      await markIncomingAsRead()
    }

    void loadMessages()

    const channel = db
      .channel(`dm:${[me, otherId].sort().join(':')}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as DirectMessage
        const isPair =
          (msg.sender_id === me && msg.recipient_id === otherId) ||
          (msg.sender_id === otherId && msg.recipient_id === me)
        if (!isPair) return
        setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]))
        if (msg.sender_id === otherId) void markIncomingAsRead()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages' }, payload => {
        const msg = payload.new as Partial<DirectMessage> | undefined
        if (!msg?.id) return
        const isPair =
          (msg.sender_id === me && msg.recipient_id === otherId) ||
          (msg.sender_id === otherId && msg.recipient_id === me)
        if (!isPair) return
        setMessages(prev =>
          prev.map(m => (m.id === msg.id ? { ...m, ...msg, read_at: msg.read_at ?? m.read_at } : m))
        )
      })
      .subscribe()

    return () => {
      alive = false
      void db.removeChannel(channel)
    }
  }, [me, otherId, notify])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  async function send(e: FormEvent) {
    e.preventDefault()
    const clean = text.trim()
    if (!clean || sending) return
    setSending(true)
    const { data, error } = await db
      .from('direct_messages')
      .insert({ sender_id: me, recipient_id: otherId, body: clean })
      .select()
      .single()

    if (error) {
      notify(error.message)
    } else if (data) {
      const created = data as DirectMessage
      setMessages(prev => (prev.some(m => m.id === created.id) ? prev : [...prev, created]))
      setText('')
    }
    setSending(false)
  }

  return (
    <section className="section-block">
      <div className="section-heading">
        <div>
          <h2>Chat com {otherName}</h2>
          <p>Mensagens de texto em tempo real.</p>
        </div>
      </div>
      <div
        style={{
          maxHeight: 300,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          marginBottom: 10,
          padding: 12,
          borderRadius: 13,
          background: 'var(--panel)',
          border: '1px solid var(--border)',
        }}
      >
        {messages.length === 0 ? (
          <p className="muted">Nenhuma mensagem ainda. Mande o primeiro oi.</p>
        ) : (
          messages.map(m => {
            const mine = m.sender_id === me
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '80%',
                  padding: '8px 12px',
                  borderRadius: 12,
                  background: mine ? 'rgba(244,200,75,.2)' : 'rgba(255,255,255,.08)',
                  whiteSpace: 'pre-wrap',
                  display: 'grid',
                  gap: 4,
                }}
              >
                <div>{m.body}</div>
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
                  <span>{formatMessageTime(m.created_at)}</span>
                  {mine &&
                    (m.read_at ? (
                      <CheckCheck size={13} color="#f4c84b" aria-label="Lida" />
                    ) : (
                      <Check size={13} aria-label="Enviada" />
                    ))}
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={e => void send(e)} style={row}>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          maxLength={2000}
          placeholder={`Escreva para ${otherName}...`}
          style={{ flex: 1, minWidth: 180 }}
        />
        <button className="primary-button" disabled={sending || !text.trim()}>
          {sending ? 'Enviando...' : 'Enviar'}
        </button>
      </form>
    </section>
  )
}

export function SocialPage({
  userId,
  me,
  onOpen,
  onBack,
  onOpenMovie,
  onChange,
  onReadMessages,
  notify,
}: {
  userId: string
  me: string
  onOpen: (id: string) => void
  onBack: () => void
  onOpenMovie: (m: Movie) => void
  onChange: () => void
  onReadMessages?: (senderId: string) => void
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
  const [profileTab, setProfileTab] = useState<ProfileTab>('watched')

  const load = useCallback(async () => {
    const { data, error } = await db.from('friendships').select('*')
    if (error) {
      notify('Não foi possível carregar amizades. O SQL social.sql foi executado?')
      return
    }
    const list = (data ?? []) as Friendship[]
    setLinks(list)
    const ids = list.map(f => (f.requester === me ? f.addressee : f.requester))
    const res = ids.length ? await db.from('profiles').select('*').in('id', ids) : { data: [] }
    setPeople((res.data ?? []) as Profile[])
  }, [me, notify])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const channel = db
      .channel(`realtime:social:${me}:${userId || 'list'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => {
        void load()
      })
      .subscribe()
    return () => {
      void db.removeChannel(channel)
    }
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
        db
          .from('watched_movies')
          .select('tmdb_id,watched_at,personal_rating,review,is_favorite')
          .eq('user_id', userId)
          .order('watched_at', { ascending: false }),
        db
          .from('watchlist_movies')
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
        notify('Não foi possível carregar as listas. Confira as permissões de leitura no Supabase.')
        setProfile(profileRes.data as Profile)
        setProfileLoading(false)
        return
      }
      const watchedRows = (watchedRes.data ?? []) as PersonalMovie[]
      const watchlistRows = (watchlistRes.data ?? []) as WatchlistMovie[]
      setProfile(profileRes.data as Profile)
      setWatched(watchedRows)
      setWatchlist(watchlistRows)
      const ids = [...new Set([...watchedRows.map(item => item.tmdb_id), ...watchlistRows.map(item => item.tmdb_id)])]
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
      .channel(`realtime:profile:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watched_movies', filter: `user_id=eq.${userId}` }, () => {
        void openProfile()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watchlist_movies', filter: `user_id=eq.${userId}` }, () => {
        void openProfile()
      })
      .subscribe()
    return () => {
      alive = false
      void db.removeChannel(channel)
    }
  }, [userId, notify])

  async function search(e: FormEvent) {
    e.preventDefault()
    const term = query
      .trim()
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
    if (kind === 'remove' && link?.status === 'accepted' && !window.confirm('Desfazer a amizade?')) return
    const res =
      kind === 'add'
        ? await db.from('friendships').insert({ requester: me, addressee: other }).select()
        : kind === 'accept'
          ? await db.from('friendships').update({ status: 'accepted' }).eq('requester', other).eq('addressee', me).select()
          : await db
              .from('friendships')
              .delete()
              .eq('requester', link?.requester ?? me)
              .eq('addressee', link?.addressee ?? other)
              .select()
    if (res.error || !res.data?.length) {
      notify('Não foi possível concluir. Atualize a página.')
    } else {
      notify(kind === 'add' ? 'Solicitação enviada!' : kind === 'accept' ? 'Agora vocês são amigos!' : 'Feito.')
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
      <div className="section-heading">
        <h2>{title}</h2>
      </div>
      {items.length ? (
        items.map(p => (
          <div key={p.id} style={{ ...row, justifyContent: 'space-between', marginBottom: 10 }}>
            <button className="member-pill" style={{ color: 'inherit', textAlign: 'left' }} onClick={() => onOpen(p.id)}>
              <Pic p={p} />
              <div>
                <b>{p.display_name}</b>
                <span>@{p.username}</span>
              </div>
            </button>
            {actions(p.id)}
          </div>
        ))
      ) : (
        <p className="muted">{empty}</p>
      )}
    </section>
  )

  const byStatus = (test: (f: Friendship) => boolean) =>
    people.filter(p => links.some(f => (f.requester === p.id || f.addressee === p.id) && test(f)))

  const movieById = (id: number): Movie =>
    movies.find(m => m.id === id) ?? { id, title: `Filme #${id}`, poster_path: null, backdrop_path: null }

  const rated = watched.filter(item => item.personal_rating !== null && item.personal_rating !== undefined)
  const reviewed = watched.filter(item => Boolean(item.review?.trim()))
  const evaluated = watched.filter(
    item => (item.personal_rating !== null && item.personal_rating !== undefined) || Boolean(item.review?.trim())
  )
  const average = rated.length ? rated.reduce((sum, item) => sum + Number(item.personal_rating), 0) / rated.length : null

  if (userId) {
    return (
      <div className="page-stack">
        <button className="back-link" onClick={onBack}>
          ← Voltar
        </button>
        {profileLoading && !profile ? (
          <p className="muted">Carregando perfil...</p>
        ) : !profile ? (
          <p className="muted">Perfil não encontrado.</p>
        ) : (
          <>
            <section className="profile-hero">
              <Pic p={profile} size="lg" />
              <div className="profile-hero-info">
                <h2>{profile.display_name}</h2>
                <span>@{profile.username}</span>
                <p>{profile.bio || 'Ainda não escreveu uma bio.'}</p>
              </div>
            </section>
            {actions(profile.id)}
            {profile.id !== me && (
              <DirectChat
                me={me}
                otherId={profile.id}
                otherName={profile.display_name}
                onReadMessages={onReadMessages}
                notify={notify}
              />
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
                <button className={profileTab === 'watched' ? 'selected' : ''} onClick={() => setProfileTab('watched')}>
                  Assistidos ({watched.length})
                </button>
                <button className={profileTab === 'watchlist' ? 'selected' : ''} onClick={() => setProfileTab('watchlist')}>
                  Quero assistir ({watchlist.length})
                </button>
                <button className={profileTab === 'reviews' ? 'selected' : ''} onClick={() => setProfileTab('reviews')}>
                  Avaliações ({evaluated.length})
                </button>
              </div>
              {profileTab === 'watched' &&
                (watched.length > 0 ? (
                  <div className="movie-grid">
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
                            {image ? (
                              <img src={image} alt={movie.title} loading="lazy" />
                            ) : (
                              <div className="poster-fallback">
                                <span>{movie.title}</span>
                              </div>
                            )}
                          </div>
                          <b>{movie.title}</b>
                          <span className="muted">Assistido em {formatDate(item.watched_at)}</span>
                          {item.personal_rating !== null && (
                            <span style={{ color: 'var(--yellow)' }}> ★ {Number(item.personal_rating).toFixed(1)} / 5 </span>
                          )}
                          {item.is_favorite && <span style={{ color: '#ff9aa4' }}>♥ Favorito</span>}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="muted">Nenhum filme assistido ainda.</p>
                ))}
              {profileTab === 'watchlist' &&
                (watchlist.length > 0 ? (
                  <div className="movie-grid">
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
                            {image ? (
                              <img src={image} alt={movie.title} loading="lazy" />
                            ) : (
                              <div className="poster-fallback">
                                <span>{movie.title}</span>
                              </div>
                            )}
                          </div>
                          <b>{movie.title}</b>
                          <span className="muted">Adicionado em {formatDate(item.added_at)}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="muted">Nenhum filme na lista Quero assistir.</p>
                ))}
              {profileTab === 'reviews' &&
                (evaluated.length > 0 ? (
                  <div style={{ display: 'grid', gap: 12 }}>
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
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 10,
                              flexWrap: 'wrap',
                            }}
                          >
                            <b>{movie.title}</b>
                            {item.personal_rating !== null && (
                              <strong style={{ color: 'var(--yellow)' }}>
                                ★ {Number(item.personal_rating).toFixed(1)} / 5{' '}
                              </strong>
                            )}
                          </div>
                          <p style={{ color: 'var(--muted)', fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                            {item.review?.trim() || 'Nota registrada, sem crítica escrita.'}
                          </p>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span className="muted">Assistido em {formatDate(item.watched_at)}</span>
                            <button className="outline-button" onClick={() => onOpenMovie(movie)}>
                              Ver filme
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                ) : (
                  <p className="muted">Este perfil ainda não tem avaliações.</p>
                ))}
            </section>
            {profileTab !== 'reviews' && reviewed.length > 0 && (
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
                          ★ {Number(item.personal_rating).toFixed(1)} / 5{' '}
                        </span>
                      )}
                      <p style={{ color: 'var(--muted)', fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                        {item.review}
                      </p>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="page-stack">
      <button className="back-link" onClick={onBack}>
        ← Voltar
      </button>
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
      {list('Solicitações recebidas', byStatus(f => f.status === 'pending' && f.addressee === me), 'Nenhuma solicitação nova.')}
      {list('Amigos', byStatus(f => f.status === 'accepted'), 'Você ainda não adicionou ninguém.')}
      {list('Solicitações enviadas', byStatus(f => f.status === 'pending' && f.requester === me), 'Nenhuma pendente.')}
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
  }, [file, onCancel])

  useEffect(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !img) return
    const rad = (angle * Math.PI) / 180
    const scale = ((c.width * (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad)))) / Math.min(img.width, img.height)) * zoom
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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(1,7,17,.92)',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        overflow: 'auto',
      }}
    >
      <div className="inline-form-card" style={{ width: 'min(100%, 340px)' }}>
        <b>Ajuste sua foto (arraste para posicionar)</b>
        <canvas
          ref={canvas}
          width={512}
          height={512}
          style={{ width: '100%', borderRadius: '50%', touchAction: 'none', cursor: 'grab' }}
          onPointerDown={e => {
            drag.current = { x: e.clientX, y: e.clientY }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={move}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
        />
        <label>
          Zoom <input type="range" min="1" max="4" step="0.05" value={zoom} onChange={e => setZoom(Number(e.target.value))} />
        </label>
        <label>
          Ângulo ({angle}°) <input type="range" min="-180" max="180" value={angle} onChange={e => setAngle(Number(e.target.value))} />
        </label>
        <div style={row}>
          <button
            type="button"
            className="primary-button"
            disabled={!img}
            onClick={() => canvas.current?.toBlob(b => b && onDone(b), 'image/jpeg', 0.9)}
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
