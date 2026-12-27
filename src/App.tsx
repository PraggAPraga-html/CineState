import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  ArrowLeft, ArrowUpRight, Bookmark, Check, ChevronLeft, ChevronRight, Clapperboard,
  Compass, Film, Heart, Home, LogOut, Menu, Plus, Search, Settings,
  ShieldCheck, Sparkles, Star, Users, X, CalendarDays, Clock3, UserRound,
  BarChart3, Copy, Camera, CircleHelp, LoaderCircle, SlidersHorizontal, Bell, Send,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { backdrop, discoverMovies, getGenres, getMovie, today, getPersonMovies, getPopular, getTopRated, getTrending, isTmdbConfigured, poster, searchMovies, searchPeople } from './lib/tmdb'
import type {
  CineGroup as BaseCineGroup, GroupMember, GroupMovie as BaseGroupMovie, GroupRating as BaseGroupRating,
  Movie, PersonalMovie as BasePersonalMovie, Profile, Tab, WatchlistMovie,
} from './types'
import { AvatarCropper, AvatarWithPresence, FullScreenChatPage, SocialPage, type DirectMessage, type Friendship } from './Social'

// Colunas do banco usadas aqui e que não estão declaradas em types.ts
type CineGroup = BaseCineGroup & { created_by?: string }
type PersonalMovie = BasePersonalMovie & { id: string; title: string; poster_path: string | null; release_date: string | null; rating?: number | null }
type GroupMovie = BaseGroupMovie & { id: string; title: string; poster_path: string | null; release_date: string | null; watched: boolean }
type GroupRating = BaseGroupRating & { id: string; group_movie_id: string }

// Monta um filme a partir de um registro salvo (que não tem imagem de fundo)
function toMovie(data: Record<string, unknown>): Movie {
  return { backdrop_path: null, ...data } as unknown as Movie
}

const db = supabase!
const STORAGE_NAV_KEY = 'cinestate:nav:v1'
const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Início', icon: Home },
  { id: 'explore', label: 'Explorar', icon: Compass },
  { id: 'lists', label: 'Minha lista', icon: Bookmark },
  { id: 'groups', label: 'Grupos', icon: Users },
  { id: 'profile', label: 'Perfil', icon: UserRound },
]

type SavedNavState = {
  tab?: Tab
  activeGroupId?: string | null
  social?: string | null
  chatUserId?: string | null
}

function readSavedNav(): SavedNavState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_NAV_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as SavedNavState
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeSavedNav(next: SavedNavState) {
  try {
    window.sessionStorage.setItem(STORAGE_NAV_KEY, JSON.stringify(next))
  } catch {
    // ignora erro de storage
  }
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(max-width: 820px)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

function playWaterDropSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(540, now)
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.13)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19)

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + 0.21)

    osc.onended = () => {
      void ctx.close().catch(() => {})
    }
  } catch {
    // ignora bloqueio de áudio antes de interação do usuário
  }
}

async function showIncomingMessageNotification(title: string, body: string, senderId: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return

  const options: NotificationOptions = {
    body,
    tag: `dm-${senderId}`,
    icon: '/favicon.ico',
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration()
      if (reg) {
        await reg.showNotification(title, options)
        return
      }
    }
    const n = new Notification(title, options)
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // ignora falha em ambientes restritos
  }
}

function StarRatingPicker({
  value,
  onChange,
  disabled = false,
  allowClear = true,
  ariaLabel = 'Avaliação por estrelas',
}: {
  value: number | null
  onChange: (next: number | null) => void
  disabled?: boolean
  allowClear?: boolean
  ariaLabel?: string
}) {
  const [hoverValue, setHoverValue] = useState<number | null>(null)
  const displayValue = hoverValue ?? value ?? 0

  function calcHalfValue(e: ReactMouseEvent<HTMLButtonElement>, starIndex: number): number {
    const rect = e.currentTarget.getBoundingClientRect()
    const isLeftHalf = e.clientX - rect.left < rect.width / 2
    return starIndex + (isLeftHalf ? 0.5 : 1)
  }

  function handleClick(e: ReactMouseEvent<HTMLButtonElement>, starIndex: number) {
    if (disabled) return
    const next = calcHalfValue(e, starIndex)
    if (allowClear && value === next) {
      onChange(null)
      setHoverValue(null)
      return
    }
    onChange(next)
  }

  return (
    <div
      className={`star-picker ${disabled ? 'is-disabled' : ''}`}
      role="radiogroup"
      aria-label={ariaLabel}
      onMouseLeave={() => setHoverValue(null)}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, userSelect: 'none', touchAction: 'manipulation' }}
    >
      {[0, 1, 2, 3, 4].map(starIndex => {
        const fillRatio = Math.max(0, Math.min(1, displayValue - starIndex))
        const fillPercent = fillRatio >= 1 ? 100 : fillRatio >= 0.5 ? 50 : 0

        return (
          <button
            key={starIndex}
            type="button"
            className="star-picker-btn"
            disabled={disabled}
            aria-label={`${starIndex + 0.5} ou ${starIndex + 1} estrelas`}
            onMouseMove={e => setHoverValue(calcHalfValue(e, starIndex))}
            onClick={e => handleClick(e, starIndex)}
            style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, padding: 0, border: 0, background: 'transparent', cursor: disabled ? 'default' : 'pointer' }}
          >
            <Star size={24} style={{ color: 'rgba(238,242,250,.28)' }} />
            <span style={{ position: 'absolute', inset: '0 auto 0 0', width: `${fillPercent}%`, overflow: 'hidden', display: 'flex', alignItems: 'center', pointerEvents: 'none' }}>
              <Star size={24} fill="currentColor" style={{ color: '#f4c84b', flexShrink: 0 }} />
            </span>
          </button>
        )
      })}
      <span style={{ marginLeft: 6, fontSize: '0.88rem', color: '#eef2fa', fontVariantNumeric: 'tabular-nums' }}>
        {value != null ? `${value.toFixed(1)} / 5` : 'Sem nota'}
      </span>
    </div>
  )
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!db) return
    let alive = true
    db.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data: listener } = db.auth.onAuthStateChange((event, nextSession) => {
      if (!alive) return
      setSession(prev => nextSession ?? (event === 'SIGNED_OUT' ? null : prev))
      if (event === 'SIGNED_OUT') setProfile(null)
      setAuthLoading(false)
    })
    return () => {
      alive = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const loadProfile = useCallback(async () => {
    if (!session?.user) return
    setProfileLoading(true)
    setAuthError('')
    try {
      const { data, error } = await db.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
      if (error) setAuthError(error.message)
      if (data) setProfile(data as Profile)
    } finally {
      setProfileLoading(false)
    }
  }, [session?.user])

  useEffect(() => {
    if (session?.user) void loadProfile()
  }, [session?.user, loadProfile])

  if (!isSupabaseConfigured || !db) return <SetupScreen />
  if (authLoading || (session && profileLoading && !profile)) return <LoadingScreen label="Preparando seu CineState..." />
  if (!session) return <AuthScreen error={authError} onError={setAuthError} />
  if (!profile && authError) {
    return (
      <div className="screen-center">
        <p>{authError}</p>
        <button className="primary-button" onClick={() => void loadProfile()}>Tentar de novo</button>
      </div>
    )
  }
  if (!profile || !profile.onboarded) return <ProfileSetup user={session.user} onComplete={setProfile} />
  return <Dashboard session={session} profile={profile} onProfileChange={setProfile} />
}

function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="screen-center">
      <div className="brand-mark"><Clapperboard /></div>
      <LoaderCircle className="spin" size={24} />
      <p>{label}</p>
    </div>
  )
}

function SetupScreen() {
  return (
    <div className="setup-page">
      <div className="setup-card">
        <Brand />
        <span className="eyebrow">PRIMEIRO PASSO</span>
        <h1>Vamos ligar o seu universo de cinema.</h1>
        <p>O código do CineState está pronto para receber suas contas e o catálogo real. Falta configurar os serviços gratuitos.</p>
        <div className="setup-step"><b>01</b><div><strong>Crie um projeto Supabase</strong><p>Você vai precisar da URL do projeto e da chave pública.</p><a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Abrir Supabase <ArrowUpRight size={14} /></a></div></div>
        <div className="setup-step"><b>02</b><div><strong>Configure o catálogo TMDB</strong><p>Solicite uma chave de API para exibir os filmes reais.</p><a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">Abrir configurações TMDB <ArrowUpRight size={14} /></a></div></div>
        <div className="setup-step"><b>03</b><div><strong>Preencha o arquivo .env.local</strong><p>Copie o <code>.env.example</code>, renomeie para <code>.env.local</code> e coloque as chaves. Depois execute o SQL em <code>supabase/schema.sql</code>.</p></div></div>
        <div className="setup-note"><ShieldCheck size={18} /><span>As chaves públicas do navegador não substituem as regras RLS. O banco já vem com políticas de acesso por usuário e grupo.</span></div>
      </div>
    </div>
  )
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}><div className="brand-icon"><Clapperboard size={compact ? 19 : 22} /></div><span>Cine<span>State</span></span></div>
}

function AuthScreen({ error, onError }: { error: string; onError: (value: string) => void }) {
  const [busy, setBusy] = useState(false)
  async function signIn() {
    onError('')
    setBusy(true)
    const { error: signInError } = await db.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${window.location.pathname}${window.location.search}` },
    })
    if (signInError) {
      onError(signInError.message)
      setBusy(false)
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-glow" />
        <div className="auth-visual-inner">
          <Brand />
          <div className="auth-copy">
            <span className="eyebrow">SEU UNIVERSO DE CINEMA</span>
            <h1>Filmes são melhores quando viram <em>histórias compartilhadas.</em></h1>
            <p>Registre o que assistiu. Descubra o próximo favorito. Crie seu clube.</p>
            <div className="auth-poster-strip">
              <div className="poster-placeholder p1" /><div className="poster-placeholder p2" /><div className="poster-placeholder p3" /><div className="poster-placeholder p4" /><div className="poster-placeholder p5" />
            </div>
          </div>
        </div>
      </div>
      <div className="auth-panel">
        <div className="auth-box">
          <div className="mobile-brand"><Brand /></div>
          <span className="eyebrow">BEM-VINDO DE VOLTA</span>
          <h2>Entre no seu CineState.</h2>
          <p>Seu diário de cinema, suas avaliações e seus grupos em um só lugar.</p>
          <button className="google-button" onClick={() => void signIn()} disabled={busy}>
            <GoogleMark />{busy ? 'Redirecionando...' : 'Continuar com Google'}
          </button>
          {error && <div className="error-banner">{error}</div>}
          <div className="auth-foot"><ShieldCheck size={15} /> Login seguro por Google. Nunca vemos sua senha.</div>
          <div className="auth-legal">Ao continuar, você concorda em usar o CineState respeitando as regras da comunidade.</div>
        </div>
      </div>
    </div>
  )
}

function GoogleMark() {
  return <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15z"/><path fill="#FF3D00" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/><path fill="#4CAF50" d="M12.6 27.7a12 12 0 0 1 0-7.4V15H5.8a20 20 0 0 0 0 18l6.8-5.3z"/><path fill="#1976D2" d="M24 12.1c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.3c1.6-4.8 6.1-8.2 11.4-8.2z"/></svg>
}

function ProfileSetup({ user, onComplete }: { user: Session['user']; onComplete: (profile: Profile) => void }) {
  const [username, setUsername] = useState((user.user_metadata?.name || user.email?.split('@')[0] || 'cinefilo').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18))
  const [displayName, setDisplayName] = useState(user.user_metadata?.full_name || user.user_metadata?.name || '')
  const [bio, setBio] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      setError('Use 3 a 20 caracteres: letras, números ou _.')
      return
    }
    setBusy(true)
    try {
      const payload = {
        id: user.id,
        username: username.toLowerCase(),
        display_name: displayName.trim() || username,
        avatar_url: user.user_metadata?.avatar_url || null,
        bio: bio.trim() || null,
        onboarded: true,
      }
      const { data, error: saveError } = await db.from('profiles').upsert(payload).select().single()
      if (saveError) {
        setError(saveError.message.includes('profiles_username_lower_unique') ? 'Esse username já está em uso. Escolha outro.' : saveError.message)
      } else {
        onComplete(data as Profile)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="profile-setup-page">
      <div className="profile-setup-card">
        <Brand />
        <div className="setup-avatar">{user.user_metadata?.avatar_url ? <img src={user.user_metadata.avatar_url} alt="" /> : <UserRound />}</div>
        <span className="eyebrow">SUA IDENTIDADE</span>
        <h1>Como vamos te encontrar?</h1>
        <p>Escolha um username exclusivo. Você poderá editar seu perfil depois.</p>
        <form onSubmit={event => void submit(event)} className="form-stack">
          <label>Username <span className="muted">(exclusivo)</span>
            <div className="input-prefix"><span>@</span><input value={username} onChange={e => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20))} required minLength={3} maxLength={20} /></div>
          </label>
          <label>Nome de exibição<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={40} placeholder="Como quer aparecer" /></label>
          <label>Bio <span className="muted">(opcional)</span><textarea value={bio} onChange={e => setBio(e.target.value)} maxLength={180} placeholder="Que tipo de filme faz seu coração bater mais forte?" /></label>
          {error && <div className="error-banner">{error}</div>}
          <button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : 'Criar meu perfil'}<ArrowUpRight size={17} /></button>
        </form>
      </div>
    </div>
  )
}

type DashboardProps = { session: Session; profile: Profile; onProfileChange: (profile: Profile) => void }

function Dashboard({ session, profile, onProfileChange }: DashboardProps) {
  const initialNav = useMemo(() => readSavedNav(), [])
  const [tab, setTab] = useState<Tab>(initialNav.tab ?? 'home')
  const [watched, setWatched] = useState<PersonalMovie[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistMovie[]>([])
  const [groups, setGroups] = useState<CineGroup[]>([])
  const [friends, setFriends] = useState<Profile[]>([])
  const [trending, setTrending] = useState<Movie[]>([])
  const [popular, setPopular] = useState<Movie[]>([])
  const [topRated, setTopRated] = useState<Movie[]>([])
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null)
  const [movieBusy, setMovieBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [loadingData, setLoadingData] = useState(true)
  const [activeGroup, setActiveGroup] = useState<CineGroup | null>(null)
  const [mobileMenu, setMobileMenu] = useState(false)

  const [social, setSocial] = useState<string | null>(initialNav.social ?? null)
  const [chatUserId, setChatUserId] = useState<string | null>(initialNav.chatUserId ?? null)
  const [chatAttachment, setChatAttachment] = useState<Movie | null>(null)
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(() => new Set([session.user.id]))
  const [unreadBySender, setUnreadBySender] = useState<Record<string, number>>({})
  const [pending, setPending] = useState(0)
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  )

  const totalUnread = useMemo(
    () => Object.values(unreadBySender).reduce((acc, n) => acc + n, 0),
    [unreadBySender]
  )

  const activeChatRef = useRef<string | null>(chatUserId)
  activeChatRef.current = chatUserId
  const senderCacheRef = useRef<Map<string, string>>(new Map())
  const hydratedGroupRef = useRef(false)
  const movieHistoryDepthRef = useRef(0)
  const ignoringMoviePopRef = useRef(false)

  const navStackRef = useRef<SavedNavState[]>([])
  const ignoringPopRef = useRef(false)
  const prevNavRef = useRef<SavedNavState>({
    tab: initialNav.tab ?? 'home',
    activeGroupId: initialNav.activeGroupId ?? null,
    social: initialNav.social ?? null,
    chatUserId: initialNav.chatUserId ?? null,
  })

  const navStateRef = useRef({ selectedMovie, mobileMenu, groups })
  navStateRef.current = { selectedMovie, mobileMenu, groups }

  const toastTimerRef = useRef<number | null>(null)
  const notify = useCallback((message: string) => {
    setToast(message)
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setToast('')
      toastTimerRef.current = null
    }, 3200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const clearUnreadForSender = useCallback((senderId: string) => {
    setUnreadBySender(prev => {
      if (!prev[senderId]) return prev
      const next = { ...prev }
      delete next[senderId]
      return next
    })
  }, [])

  const refreshUnread = useCallback(async () => {
    const { data, error } = await db
      .from('direct_messages')
      .select('sender_id')
      .eq('recipient_id', session.user.id)
      .is('read_at', null)

    if (error) return
    const counts: Record<string, number> = {}
    for (const row of (data ?? []) as { sender_id: string }[]) {
      counts[row.sender_id] = (counts[row.sender_id] ?? 0) + 1
    }
    setUnreadBySender(counts)
  }, [session.user.id])

  const refreshFriends = useCallback(async () => {
    const { data } = await db.from('friendships').select('*').eq('status', 'accepted')
    const links = (data ?? []) as Friendship[]
    const ids = [...new Set(links.map(f => (f.requester === session.user.id ? f.addressee : f.requester)))]
    if (!ids.length) {
      setFriends([])
      return
    }
    const { data: profiles } = await db.from('profiles').select('*').in('id', ids)
    setFriends((profiles ?? []) as Profile[])
  }, [session.user.id])

  const requestNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      notify('Seu navegador não suporta notificações.')
      return
    }
    const perm = await Notification.requestPermission()
    setNotifPermission(perm)
    if (perm === 'granted') {
      playWaterDropSound()
      notify('Notificações ativadas!')
    } else {
      notify('Permissão de notificação não concedida.')
    }
  }, [notify])

  const refreshPersonal = useCallback(async () => {
    const [watchedRes, listRes, groupsRes] = await Promise.all([
      db.from('watched_movies').select('*').eq('user_id', session.user.id).order('watched_at', { ascending: false }),
      db.from('watchlist_movies').select('*').eq('user_id', session.user.id).order('added_at', { ascending: false }),
      db.from('group_members').select('group_id,role').eq('user_id', session.user.id),
    ])
    const failed = watchedRes.error || listRes.error || groupsRes.error
    if (failed) {
      notify('Não foi possível carregar seus dados. Recarregue a página.')
      return
    }
    setWatched((watchedRes.data ?? []) as PersonalMovie[])
    setWatchlist((listRes.data ?? []) as WatchlistMovie[])
    const groupIds = (groupsRes.data ?? []).map((row: { group_id: string }) => row.group_id)
    if (groupIds.length) {
      const { data } = await db.from('cine_groups').select('*').in('id', groupIds).order('created_at', { ascending: false })
      const mapped = (data ?? []).map((g: CineGroup) => ({
        ...g,
        role: (groupsRes.data ?? []).find((m: { group_id: string }) => m.group_id === g.id)?.role,
      }))
      setGroups(mapped as CineGroup[])
      if (!hydratedGroupRef.current && initialNav.activeGroupId) {
        hydratedGroupRef.current = true
        const savedGroup = mapped.find((g: CineGroup) => g.id === initialNav.activeGroupId)
        if (savedGroup) {
          setActiveGroup(prev => (prev && prev.id === savedGroup.id ? { ...savedGroup, ...prev } : (savedGroup as CineGroup)))
        }
      }
    } else {
      setGroups([])
    }
  }, [session.user.id, notify, initialNav.activeGroupId])

  const handleGroupUpdated = useCallback((updated: CineGroup) => {
    setActiveGroup(prev => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev))
    setGroups(prev => prev.map(g => (g.id === updated.id ? { ...g, ...updated } : g)))
  }, [])

  const checkRequests = useCallback(async () => {
    const { count } = await db.from('friendships').select('*', { count: 'exact', head: true }).eq('addressee', session.user.id).eq('status', 'pending')
    setPending(count ?? 0)
  }, [session.user.id])

  useEffect(() => {
    void checkRequests()
    void refreshUnread()
    void refreshFriends()
  }, [checkRequests, refreshUnread, refreshFriends, tab, social, chatUserId])

  useEffect(() => {
    const userId = session.user.id
    const channel = db
      .channel(`realtime:dm-alerts:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${userId}` },
        async payload => {
          const msg = payload.new as DirectMessage
          if (!msg || msg.sender_id === userId) return

          const tabVisible = document.visibilityState === 'visible' && document.hasFocus()
          const viewingThisChat = tabVisible && activeChatRef.current === msg.sender_id

          if (viewingThisChat) {
            clearUnreadForSender(msg.sender_id)
            return
          }

          void refreshUnread()

          let senderName: string = senderCacheRef.current.get(msg.sender_id) ?? ''
          if (!senderName) {
            const { data } = await db.from('profiles').select('display_name,username').eq('id', msg.sender_id).maybeSingle()
            senderName = data?.display_name || data?.username || 'Nova mensagem'
            senderCacheRef.current.set(msg.sender_id, senderName)
          }

          const preview = msg.movie_title
            ? `${msg.body ? `${msg.body} · ` : ''}Filme: ${msg.movie_title}`
            : msg.body || 'Enviou uma mensagem'

          if (isMobileViewport() || !tabVisible) {
            void showIncomingMessageNotification(senderName, preview, msg.sender_id)
          } else {
            playWaterDropSound()
            notify(`${senderName}: ${preview}`)
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${userId}` },
        () => { void refreshUnread() }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${userId}` },
        () => { void refreshUnread() }
      )
      .subscribe()

    return () => {
      void db.removeChannel(channel)
    }
  }, [session.user.id, notify, refreshUnread, clearUnreadForSender])

  useEffect(() => {
    const userId = session.user.id
    const touchLastSeen = () => {
      void db.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', userId).then(() => {})
    }
    touchLastSeen()
    const heartbeat = window.setInterval(touchLastSeen, 60_000)

    const presenceChannel = db.channel('presence:cinestate', {
      config: { presence: { key: userId } },
    })

    const syncOnline = () => {
      const state = presenceChannel.presenceState() as Record<string, unknown[]>
      const next = new Set<string>(Object.keys(state))
      next.add(userId)
      setOnlineUsers(next)
    }

    presenceChannel
      .on('presence', { event: 'sync' }, syncOnline)
      .on('presence', { event: 'join' }, syncOnline)
      .on('presence', { event: 'leave' }, syncOnline)
      .subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({ user_id: userId, online_at: new Date().toISOString() })
          syncOnline()
        }
      })

    const onUnload = () => { touchLastSeen() }
    window.addEventListener('beforeunload', onUnload)

    return () => {
      window.clearInterval(heartbeat)
      window.removeEventListener('beforeunload', onUnload)
      void db.removeChannel(presenceChannel)
    }
  }, [session.user.id])

  useEffect(() => {
    const channel = db
      .channel(`realtime:dashboard:${session.user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watched_movies', filter: `user_id=eq.${session.user.id}` }, () => { void refreshPersonal() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watchlist_movies', filter: `user_id=eq.${session.user.id}` }, () => { void refreshPersonal() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${session.user.id}` }, () => { void refreshPersonal() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cine_groups' }, () => { void refreshPersonal() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee=eq.${session.user.id}` }, () => { void checkRequests(); void refreshFriends() })
      .subscribe()

    return () => {
      void db.removeChannel(channel)
    }
  }, [session.user.id, refreshPersonal, checkRequests, refreshFriends])

  useEffect(() => {
    writeSavedNav({ tab, activeGroupId: activeGroup?.id ?? null, social, chatUserId })
    const current: SavedNavState = { tab, activeGroupId: activeGroup?.id ?? null, social, chatUserId }
    const prev = prevNavRef.current
    const changed =
      prev.tab !== current.tab ||
      prev.activeGroupId !== current.activeGroupId ||
      prev.social !== current.social ||
      prev.chatUserId !== current.chatUserId
    if (changed) {
      if (!ignoringPopRef.current) {
        navStackRef.current.push(prev)
        window.history.pushState({ cineStateNav: navStackRef.current.length }, '')
      }
      ignoringPopRef.current = false
      prevNavRef.current = current
    }
  }, [tab, activeGroup?.id, social, chatUserId])

  useEffect(() => {
    const onPopState = () => {
      if (ignoringMoviePopRef.current) {
        ignoringMoviePopRef.current = false
        return
      }
      const { selectedMovie: curMovie, mobileMenu: curMenu, groups: curGroups } = navStateRef.current
      if (curMovie) {
        movieHistoryDepthRef.current = Math.max(0, movieHistoryDepthRef.current - 1)
        setSelectedMovie(null)
        return
      }
      if (curMenu) {
        setMobileMenu(false)
        return
      }
      const prev = navStackRef.current.pop()
      if (prev) {
        ignoringPopRef.current = true
        setChatUserId(prev.chatUserId ?? null)
        setSocial(prev.social ?? null)
        if (prev.activeGroupId) {
          const found = curGroups.find(g => g.id === prev.activeGroupId) ?? null
          setActiveGroup(found)
        } else {
          setActiveGroup(null)
        }
        setTab(prev.tab ?? 'home')
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let alive = true
    async function init() {
      setLoadingData(true)
      try {
        if (isTmdbConfigured) {
          const results = await Promise.allSettled([getTrending(), getPopular(), getTopRated()])
          if (!alive) return
          if (results[0].status === 'fulfilled') setTrending(results[0].value)
          if (results[1].status === 'fulfilled') setPopular(results[1].value)
          if (results[2].status === 'fulfilled') setTopRated(results[2].value)
        }
        await refreshPersonal()
      } finally {
        if (alive) setLoadingData(false)
      }
    }
    void init()
    return () => { alive = false }
  }, [refreshPersonal])

  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get('convite')
    if (!inviteCode) return
    db.rpc('join_group_by_invite', { p_invite_code: inviteCode }).then(async ({ error }) => {
      window.history.replaceState({}, '', window.location.pathname)
      if (error) notify(error.message)
      else {
        await refreshPersonal()
        notify('Você entrou no grupo pelo convite!')
      }
    })
  }, [refreshPersonal, notify])

  const closeMovieModal = useCallback(() => {
    setSelectedMovie(null)
    if (movieHistoryDepthRef.current > 0) {
      movieHistoryDepthRef.current -= 1
      ignoringMoviePopRef.current = true
      window.history.back()
    }
  }, [])

  async function openMovie(movie: Movie) {
    setMovieBusy(true)
    window.history.pushState({ cineStateMovie: movie.id }, '')
    movieHistoryDepthRef.current += 1
    try {
      const details = await getMovie(movie.id)
      setSelectedMovie(details)
    } catch {
      setSelectedMovie(movie)
    } finally {
      setMovieBusy(false)
    }
  }

  async function updateProfile(next: Profile) {
    onProfileChange(next)
    notify('Perfil atualizado!')
  }

  async function signOut() {
    window.sessionStorage.removeItem(STORAGE_NAV_KEY)
    await db.auth.signOut()
  }

  const navTo = (next: Tab) => {
    setTab(next)
    setActiveGroup(null)
    setSocial(null)
    setChatUserId(null)
    setMobileMenu(false)
  }

  const breadcrumbLabel = chatUserId ? 'Chat' : activeGroup ? activeGroup.name : tabs.find(t => t.id === tab)?.label

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><Brand /></div>
        <div className="side-label">MENU PRINCIPAL</div>
        <nav className="side-nav">
          {tabs.map(item => (
            <button
              key={item.id}
              className={tab === item.id && !activeGroup && !chatUserId ? 'nav-item active' : 'nav-item'}
              onClick={() => navTo(item.id)}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
              {item.id === 'groups' && groups.length > 0 && <small>{groups.length}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="mini-profile">
            <Avatar profile={profile} size="sm" online={onlineUsers.has(profile.id)} />
            <div className="mini-profile-text"><b>{profile.display_name}</b><span>@{profile.username}</span></div>
            <button className="icon-button tiny" title="Sair" onClick={() => void signOut()}><LogOut size={16} /></button>
          </div>
          <div className="sidebar-version">CINESTATE <span>•</span> SEU DIÁRIO DE CINEMA</div>
        </div>
      </aside>
      {mobileMenu && <div className="sidebar-overlay" onClick={() => setMobileMenu(false)} />}
      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>Seu espaço</span><b>/</b><strong>{breadcrumbLabel}</strong></div>
          <div className="topbar-right">
            <span className="topbar-date">SEU UNIVERSO, NO SEU RITMO</span>
            {notifPermission === 'default' && (
              <button className="outline-button" onClick={() => void requestNotifications()} title="Ativar notificações de mensagens">
                <Bell size={15} /> Notificar
              </button>
            )}
            <button className="outline-button" onClick={() => { setChatUserId(null); setSocial('') }}>
              <Users size={15} /> Amigos{pending > 0 ? ` (${pending})` : ''}{totalUnread > 0 ? ` · ${totalUnread}` : ''}
            </button>
            <button className="top-avatar" onClick={() => navTo('profile')} title="Abrir perfil">
              <Avatar profile={profile} size="sm" online={onlineUsers.has(profile.id)} />
            </button>
          </div>
        </header>
        <div className="page-content">
          {chatUserId ? (
            <FullScreenChatPage
              me={session.user.id}
              otherId={chatUserId}
              onlineUsers={onlineUsers}
              initialAttachment={chatAttachment}
              onClearInitialAttachment={() => setChatAttachment(null)}
              onReadMessages={clearUnreadForSender}
              onBack={() => { const prev = chatUserId; setChatUserId(null); setSocial(prev) }}
              onOpenMovie={openMovie}
              notify={notify}
            />
          ) : social !== null ? (
            <SocialPage
              userId={social}
              me={session.user.id}
              onlineUsers={onlineUsers}
              unreadBySender={unreadBySender}
              onOpen={setSocial}
              onOpenChat={id => { setChatUserId(id); setSocial(null) }}
              onBack={() => setSocial(social && !activeGroup ? '' : null)}
              onOpenMovie={openMovie}
              onChange={() => { void checkRequests(); void refreshFriends() }}
              notify={notify}
            />
          ) : activeGroup ? (
            <GroupPage
              group={activeGroup}
              currentUserId={session.user.id}
              onlineUsers={onlineUsers}
              onBack={() => setActiveGroup(null)}
              onGroupUpdated={handleGroupUpdated}
              onLeft={async () => { setActiveGroup(null); await refreshPersonal() }}
              onOpenMovie={openMovie}
              onOpenProfile={setSocial}
              notify={notify}
            />
          ) : tab === 'home' ? (
            <HomePage
              profile={profile}
              trending={trending}
              popular={popular}
              topRated={topRated}
              watchedCount={watched.length}
              groupCount={groups.length}
              onOpenMovie={openMovie}
              onExplore={() => navTo('explore')}
              onGroups={() => navTo('groups')}
              loading={loadingData}
            />
          ) : tab === 'explore' ? (
            <ExplorePage onOpenMovie={openMovie} />
          ) : tab === 'lists' ? (
            <ListsPage watched={watched} watchlist={watchlist} onOpenMovie={openMovie} />
          ) : tab === 'groups' ? (
            <GroupsPage groups={groups} onOpenGroup={setActiveGroup} onRefresh={refreshPersonal} notify={notify} />
          ) : (
            <ProfilePage
              profile={profile}
              watched={watched}
              watchlist={watchlist}
              groups={groups}
              onlineUsers={onlineUsers}
              onSave={updateProfile}
              onOpenMovie={openMovie}
              onRefresh={refreshPersonal}
              notify={notify}
            />
          )}
        </div>
        <footer className="tmdb-attribution">
          Este produto utiliza a API do TMDB, mas não é endossado nem certificado pelo TMDB.{' '}
          <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">The Movie Database</a>.
        </footer>
        <nav className="mobile-nav">
          {tabs.map(item => (
            <button
              key={item.id}
              className={tab === item.id && !activeGroup && !chatUserId ? 'mobile-nav-item active' : 'mobile-nav-item'}
              onClick={() => navTo(item.id)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </main>
      {selectedMovie && (
        <MovieModal
          key={selectedMovie.id}
          movie={selectedMovie}
          userId={session.user.id}
          watched={watched.some(m => m.tmdb_id === selectedMovie.id)}
          watchlisted={watchlist.some(m => m.tmdb_id === selectedMovie.id)}
          groups={groups}
          friends={friends}
          onlineUsers={onlineUsers}
          onSendToChat={(friendId, movie) => {
            closeMovieModal()
            setChatAttachment(movie)
            setChatUserId(friendId)
            setSocial(null)
          }}
          onClose={closeMovieModal}
          onRefresh={refreshPersonal}
          notify={notify}
        />
      )}
      {movieBusy && <div className="loading-pill"><LoaderCircle className="spin" size={15} /> Carregando filme...</div>}
      {toast && <div className="toast"><Check size={16} />{toast}</div>}
    </div>
  )
}

function Avatar({ profile, size = 'md', online = false }: { profile?: Partial<Profile> | null; size?: 'sm' | 'md' | 'lg'; online?: boolean }) {
  return <AvatarWithPresence profile={profile} size={size} online={online} />
}

function HomePage({ profile, trending, popular, topRated, watchedCount, groupCount, onOpenMovie, onExplore, onGroups, loading }: {
  profile: Profile; trending: Movie[]; popular: Movie[]; topRated: Movie[]; watchedCount: number; groupCount: number; onOpenMovie: (movie: Movie) => void; onExplore: () => void; onGroups: () => void; loading: boolean
}) {
  const hero = trending[0]
  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <span className="eyebrow">SEU CINEMA, SUA HISTÓRIA</span>
          <h1>Olá, {profile.display_name.split(' ')[0]}<span className="yellow-dot">.</span></h1>
          <p>O que vamos assistir, descobrir ou avaliar hoje?</p>
        </div>
        <button className="outline-button" onClick={onExplore}><Compass size={16} /> Explorar catálogo</button>
      </section>
      {hero && (
        <section className="hero-card" style={{ backgroundImage: `linear-gradient(90deg, rgba(5,13,29,.98) 0%, rgba(5,13,29,.82) 46%, rgba(5,13,29,.12) 100%), linear-gradient(0deg, rgba(5,13,29,.65), transparent 55%), url(${backdrop(hero.backdrop_path)})` }}>
          <div className="hero-content">
            <span className="hero-tag"><Sparkles size={13} /> EM DESTAQUE NO TMDB</span>
            <h2>{hero.title}</h2>
            <div className="hero-meta">
              <span>{hero.release_date?.slice(0, 4) || '—'}</span>
              <span className="meta-dot" />
              <span><Star size={14} fill="currentColor" /> {hero.vote_average?.toFixed(1) || '—'}</span>
            </div>
            <p>{hero.overview || 'Descubra os filmes em destaque no seu catálogo.'}</p>
            <button className="primary-button" onClick={() => onOpenMovie(hero)}>Ver detalhes <ArrowUpRight size={17} /></button>
          </div>
          <div className="hero-index">01 <span>/</span> 10</div>
        </section>
      )}
      {!isTmdbConfigured && (
        <div className="inline-notice">
          <CircleHelp size={18} />
          <div><b>O catálogo está esperando a chave TMDB.</b><span>Configure <code>VITE_TMDB_API_KEY</code> no arquivo <code>.env.local</code> para carregar filmes reais.</span></div>
        </div>
      )}
      <section className="quick-stats">
        <div className="quick-stat"><div className="stat-icon"><Film size={18} /></div><div><b>{watchedCount}</b><span>Filmes assistidos</span></div></div>
        <div className="quick-stat"><div className="stat-icon"><Bookmark size={18} /></div><div><b>{groupCount}</b><span>Seus grupos</span></div></div>
        <div className="quick-stat"><div className="stat-icon"><Star size={18} /></div><div><b>{watchedCount ? 'Em andamento' : 'Comece hoje'}</b><span>Seu diário de cinema</span></div></div>
      </section>
      <MovieRow title="Em alta nesta semana" subtitle="O que está chamando atenção" movies={trending.slice(0, 12)} onOpenMovie={onOpenMovie} loading={loading} />
      <MovieRow title="Populares agora" subtitle="Filmes que estão no radar" movies={popular.slice(0, 12)} onOpenMovie={onOpenMovie} loading={loading} />
      <MovieRow title="Aclamados pelo público" subtitle="Notas altas no catálogo TMDB" movies={topRated.slice(0, 12)} onOpenMovie={onOpenMovie} loading={loading} />
      <section className="club-promo">
        <div className="club-promo-icon"><Users size={26} /></div>
        <div><span className="eyebrow">CINEMA É MELHOR EM GRUPO</span><h3>Crie seu clube de cinema.</h3><p>Convide seu irmão, seus amigos e montem uma lista para assistir juntos.</p></div>
        <button className="primary-button" onClick={onGroups}>Meus grupos <ArrowUpRight size={16} /></button>
      </section>
    </div>
  )
}

function MovieRow({ title, subtitle, movies, onOpenMovie, loading }: { title: string; subtitle: string; movies: Movie[]; onOpenMovie: (movie: Movie) => void; loading: boolean }) {
  const rowRef = useRef<HTMLDivElement>(null)
  function slide(dir: -1 | 1) {
    rowRef.current?.scrollBy({ left: dir * 560, behavior: 'smooth' })
  }
  return (
    <section className="row-section">
      <div className="row-head">
        <div><h2>{title}</h2><p>{subtitle}</p></div>
        <div className="row-arrows">
          <button className="icon-button" onClick={() => slide(-1)} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <button className="icon-button" onClick={() => slide(1)} aria-label="Avançar"><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="poster-row" ref={rowRef}>
        {loading && !movies.length ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="poster-card skeleton" />) : movies.map(movie => <MovieCard key={movie.id} movie={movie} onOpenMovie={onOpenMovie} />)}
      </div>
    </section>
  )
}

function MovieCard({ movie, onOpenMovie }: { movie: Movie; onOpenMovie: (movie: Movie) => void }) {
  return (
    <button className="poster-card" onClick={() => onOpenMovie(movie)}>
      <div className="poster-wrap">
        {poster(movie.poster_path) ? <img src={poster(movie.poster_path)!} alt={movie.title} loading="lazy" /> : <div className="poster-fallback"><Film size={28} /><span>{movie.title}</span></div>}
        <div className="poster-rating"><Star size={12} fill="currentColor" /> {movie.vote_average ? movie.vote_average.toFixed(1) : '—'}</div>
      </div>
      <b>{movie.title}</b>
      <span>{movie.release_date?.slice(0, 4) || 'Filme'}</span>
    </button>
  )
}

function ExplorePage({ onOpenMovie }: { onOpenMovie: (movie: Movie) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [trending, setTrending] = useState<Movie[]>([])
  const [genres, setGenres] = useState<{ id: number; name: string }[]>([])
  const [selectedGenre, setSelectedGenre] = useState<number | null>(null)
  const [sortBy, setSortBy] = useState('popularity.desc')
  const [year, setYear] = useState('')
  const [minRating, setMinRating] = useState('')
  const [people, setPeople] = useState<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }[]>([])
  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name: string } | null>(null)
  const [personMovies, setPersonMovies] = useState<Movie[]>([])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    if (!isTmdbConfigured) return
    void getTrending().then(setTrending).catch(() => {})
    void getGenres().then(setGenres).catch(() => {})
  }, [])

  const runDiscover = useCallback(async (genreId: number | null, sort: string, yr: string, minVote: string) => {
    if (!isTmdbConfigured) return
    setLoading(true)
    setSearched(true)
    setSelectedPerson(null)
    try {
      const filters = {
        genreId: genreId ?? undefined,
        sortBy: sort,
        year: yr ? Number(yr) : undefined,
        voteAverageGte: minVote ? Number(minVote) : undefined,
      }
      const list = await discoverMovies(filters as unknown as Parameters<typeof discoverMovies>[0])
      setResults(list)
    } finally {
      setLoading(false)
    }
  }, [])

  async function search(e: FormEvent) {
    e.preventDefault()
    if (!isTmdbConfigured) return
    const q = query.trim()
    setSelectedPerson(null)
    if (!q) {
      await runDiscover(selectedGenre, sortBy, year, minRating)
      return
    }
    setLoading(true)
    setSearched(true)
    try {
      const [moviesList, peopleList] = await Promise.all([
        searchMovies(q),
        searchPeople(q).catch(() => []),
      ])
      const filtered = moviesList.filter(m => {
        if (selectedGenre && !(m.genre_ids ?? []).includes(selectedGenre)) return false
        if (year && !(m.release_date ?? '').startsWith(year)) return false
        if (minRating && (m.vote_average ?? 0) < Number(minRating)) return false
        return true
      })
      setResults(filtered)
      setPeople(peopleList)
    } finally {
      setLoading(false)
    }
  }

  async function openPerson(person: { id: number; name: string }) {
    setSelectedPerson(person)
    setLoading(true)
    try {
      const list = await getPersonMovies(person.id)
      setPersonMovies(list)
    } finally {
      setLoading(false)
    }
  }

  function clearFilters() {
    setSelectedGenre(null)
    setSortBy('popularity.desc')
    setYear('')
    setMinRating('')
    setPeople([])
    setSelectedPerson(null)
    if (!query.trim()) {
      setSearched(false)
      setResults([])
    } else {
      void searchMovies(query.trim()).then(setResults)
    }
  }

  const activeFilterCount = (selectedGenre ? 1 : 0) + (year ? 1 : 0) + (minRating ? 1 : 0) + (sortBy !== 'popularity.desc' ? 1 : 0)
  const catalog = selectedPerson ? personMovies : searched ? results : trending

  return (
    <div className="page-stack">
      <PageTitle eyebrow="CATÁLOGO TMDB" title="Explorar filmes" subtitle="Busque por título, ator, diretor, gênero, ano, nota ou ordenação." />

      <form className="search-bar" onSubmit={e => void search(e)}>
        <Search size={18} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar filme, ator ou diretor..." />
        <button
          type="button"
          className={`outline-button ${filtersOpen || activeFilterCount > 0 ? 'active-filter' : ''}`}
          onClick={() => setFiltersOpen(v => !v)}
        >
          <SlidersHorizontal size={16} /> Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </button>
        <button className="primary-button" type="submit">Buscar</button>
      </form>

      {filtersOpen && (
        <div className="panel-card filter-panel">
          <div className="filter-grid">
            <label>
              Gênero
              <select
                value={selectedGenre ?? ''}
                onChange={e => {
                  const next = e.target.value ? Number(e.target.value) : null
                  setSelectedGenre(next)
                  if (!query.trim()) void runDiscover(next, sortBy, year, minRating)
                }}
              >
                <option value="">Todos os gêneros</option>
                {genres.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>

            <label>
              Ordenar por
              <select
                value={sortBy}
                onChange={e => {
                  setSortBy(e.target.value)
                  if (!query.trim()) void runDiscover(selectedGenre, e.target.value, year, minRating)
                }}
              >
                <option value="popularity.desc">Mais populares</option>
                <option value="vote_average.desc">Melhor avaliados</option>
                <option value="primary_release_date.desc">Lançamentos recentes</option>
                <option value="revenue.desc">Maior bilheteria</option>
              </select>
            </label>

            <label>
              Ano de lançamento
              <input
                type="number"
                min={1900}
                max={2035}
                value={year}
                placeholder="Ex: 2024"
                onChange={e => setYear(e.target.value)}
              />
            </label>

            <label>
              Nota mínima (TMDB)
              <select value={minRating} onChange={e => setMinRating(e.target.value)}>
                <option value="">Qualquer nota</option>
                <option value="6">6.0+</option>
                <option value="7">7.0+</option>
                <option value="8">8.0+</option>
              </select>
            </label>
          </div>

          <div className="filter-actions">
            <button type="button" className="ghost-button" onClick={clearFilters}>Limpar filtros</button>
            <button type="button" className="primary-button" onClick={() => void runDiscover(selectedGenre, sortBy, year, minRating)}>
              Aplicar filtros
            </button>
          </div>
        </div>
      )}

      {genres.length > 0 && (
        <div className="genre-pills">
          <button
            type="button"
            className={selectedGenre === null && !selectedPerson ? 'genre-pill active' : 'genre-pill'}
            onClick={() => {
              setSelectedGenre(null)
              setSelectedPerson(null)
              if (query.trim()) void searchMovies(query.trim()).then(setResults)
              else { setSearched(false); setResults([]) }
            }}
          >
            Todos
          </button>
          {genres.map(g => (
            <button
              key={g.id}
              type="button"
              className={selectedGenre === g.id ? 'genre-pill active' : 'genre-pill'}
              onClick={() => {
                setSelectedGenre(g.id)
                void runDiscover(g.id, sortBy, year, minRating)
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}

      {people.length > 0 && !selectedPerson && (
        <div className="panel-card">
          <div className="section-head"><h3>Pessoas encontradas</h3><span>Clique para ver a filmografia</span></div>
          <div className="people-strip">
            {people.slice(0, 8).map(person => (
              <button key={person.id} type="button" className="person-chip" onClick={() => void openPerson(person)}>
                {person.profile_path ? <img src={poster(person.profile_path)!} alt={person.name} /> : <UserRound size={16} />}
                <div><b>{person.name}</b><span>{person.known_for_department || 'Cinema'}</span></div>
              </button>
            ))}
          </div>
        </div>
      )}

      {selectedPerson && (
        <div className="inline-notice">
          <Film size={18} />
          <div><b>Filmografia de {selectedPerson.name}</b><span>{personMovies.length} títulos encontrados no TMDB.</span></div>
          <button type="button" className="ghost-button" onClick={() => setSelectedPerson(null)}>Voltar</button>
        </div>
      )}

      {loading ? (
        <div className="grid-loading"><LoaderCircle className="spin" size={26} /></div>
      ) : catalog.length ? (
        <div className="movie-grid">{catalog.map(movie => <MovieCard key={movie.id} movie={movie} onOpenMovie={onOpenMovie} />)}</div>
      ) : (
        <EmptyState icon={Search} title={searched ? 'Nenhum filme encontrado' : 'Catálogo indisponível'} description={searched ? 'Tente outro termo, pessoa ou filtro.' : 'Configure VITE_TMDB_API_KEY para explorar.'} />
      )}
    </div>
  )
}

function PageTitle({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-title"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>
}

function ListsPage({ watched, watchlist, onOpenMovie }: { watched: PersonalMovie[]; watchlist: WatchlistMovie[]; onOpenMovie: (movie: Movie) => void }) {
  const [view, setView] = useState<'watched' | 'watchlist'>('watched')
  const items = (view === 'watched' ? watched : watchlist) as PersonalMovie[]
  return (
    <div className="page-stack">
      <PageTitle eyebrow="BIBLIOTECA PESSOAL" title="Minha lista" subtitle="Acompanhe o que você já assistiu e o que quer ver em seguida." action={
        <div className="segmented"><button className={view === 'watched' ? 'active' : ''} onClick={() => setView('watched')}>Assistidos ({watched.length})</button><button className={view === 'watchlist' ? 'active' : ''} onClick={() => setView('watchlist')}>Quero ver ({watchlist.length})</button></div>
      } />
      {items.length ? (
        <div className="movie-grid">
          {items.map(item => (
            <MovieCard key={item.id} movie={toMovie({ id: item.tmdb_id, title: item.title, poster_path: item.poster_path, release_date: item.release_date, vote_average: item.rating ?? 0 })} onOpenMovie={onOpenMovie} />
          ))}
        </div>
      ) : <EmptyState icon={Bookmark} title={view === 'watched' ? 'Nenhum filme assistido ainda' : 'Sua lista está vazia'} description="Abra qualquer filme no catálogo para registrar ou salvar." />}
    </div>
  )
}

function GroupsPage({ groups, onOpenGroup, onRefresh, notify }: { groups: CineGroup[]; onOpenGroup: (group: CineGroup) => void; onRefresh: () => Promise<void>; notify: (msg: string) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [creating, setCreating] = useState(false)
  const [joining, setJoining] = useState(false)
  const [showCreate, setShowCreate] = useState(false)

  async function createGroup(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setCreating(true)
    const { data, error } = await db.rpc('create_cine_group', { p_name: name.trim(), p_description: description.trim() || null })
    setCreating(false)
    if (error) return notify(error.message)
    setName(''); setDescription(''); setShowCreate(false)
    await onRefresh()
    notify('Grupo criado!')
    if (data) onOpenGroup(data as CineGroup)
  }

  async function joinGroup(e: FormEvent) {
    e.preventDefault()
    // aceita tanto o código quanto o link de convite completo
    const code = inviteCode.trim().split('convite=').pop()?.split('&')[0] ?? ''
    if (!code) return
    setJoining(true)
    const { error } = await db.rpc('join_group_by_invite', { p_invite_code: code })
    setJoining(false)
    if (error) return notify(error.message)
    setInviteCode('')
    await onRefresh()
    notify('Você entrou no grupo!')
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="CLUBES DE CINEMA" title="Grupos" subtitle="Assista filmes em conjunto, vote no próximo título e avalie com a galera." action={<button className="primary-button" onClick={() => setShowCreate(!showCreate)}><Plus size={17} /> Novo grupo</button>} />
      {showCreate && (
        <form className="panel-card form-stack" onSubmit={e => void createGroup(e)}>
          <h3>Criar novo grupo</h3>
          <label>Nome do grupo<input value={name} onChange={e => setName(e.target.value)} required maxLength={60} placeholder="Ex: Clube das Sextas" /></label>
          <label>Descrição<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={220} placeholder="Qual é a vibe desse grupo?" /></label>
          <div className="row-actions"><button type="button" className="ghost-button" onClick={() => setShowCreate(false)}>Cancelar</button><button className="primary-button" disabled={creating}>{creating ? 'Criando...' : 'Criar grupo'}</button></div>
        </form>
      )}
      <form className="panel-card join-box" onSubmit={e => void joinGroup(e)}>
        <div><b>Entrar com código de convite</b><span>Cole o código ou link recebido de um amigo.</span></div>
        <div className="join-controls"><input value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="Código do convite" /><button className="outline-button" disabled={joining}>{joining ? 'Entrando...' : 'Entrar'}</button></div>
      </form>
      {groups.length ? (
        <div className="groups-grid">
          {groups.map(group => (
            <button key={group.id} className="group-card" onClick={() => onOpenGroup(group)}>
              <div className="group-card-top"><span className="role-pill">{group.role === 'owner' ? 'Dono' : 'Membro'}</span><ArrowUpRight size={18} /></div>
              <h3>{group.name}</h3>
              <p>{group.description || 'Clube privado de cinema.'}</p>
              <div className="group-code">Convite: <code>{group.invite_code}</code></div>
            </button>
          ))}
        </div>
      ) : <EmptyState icon={Users} title="Você ainda não participa de nenhum grupo" description="Crie um clube ou entre usando o código de convite do seu irmão." />}
    </div>
  )
}

function GroupPage({ group, currentUserId, onlineUsers, onBack, onGroupUpdated, onLeft, onOpenMovie, onOpenProfile, notify }: {
  group: CineGroup; currentUserId: string; onlineUsers: Set<string>; onBack: () => void; onGroupUpdated: (group: CineGroup) => void; onLeft: () => Promise<void>; onOpenMovie: (movie: Movie) => void; onOpenProfile: (userId: string) => void; notify: (msg: string) => void
}) {
  const [groupInfo, setGroupInfo] = useState<CineGroup>(group)
  const [movies, setMovies] = useState<GroupMovie[]>([])
  const [members, setMembers] = useState<GroupMember[]>([])
  const [ratings, setRatings] = useState<GroupRating[]>([])
  const [profiles, setProfiles] = useState<Record<string, Profile>>({})
  const [tab, setTab] = useState<'queue' | 'watched' | 'stats' | 'members'>('queue')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Movie[]>([])
  const [searching, setSearching] = useState(false)
  const [surprise, setSurprise] = useState<GroupMovie | null>(null)
  const [editing, setEditing] = useState(false)
  const editingRef = useRef(editing)
  editingRef.current = editing
  const [editName, setEditName] = useState(group.name)
  const [editDescription, setEditDescription] = useState(group.description ?? '')
  const [savingGroup, setSavingGroup] = useState(false)
  const [leavingGroup, setLeavingGroup] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [deletingGroup, setDeletingGroup] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState<string | null>(null)
  const [confirmRemoveMovieId, setConfirmRemoveMovieId] = useState<string | null>(null)
  const movieCacheRef = useRef<Map<number, Movie>>(new Map())

  const isOwner = useMemo(() => {
    if (groupInfo.created_by === currentUserId) return true
    if (groupInfo.role === 'owner') return true
    return members.some(m => m.user_id === currentUserId && m.role === 'owner')
  }, [groupInfo.created_by, groupInfo.role, currentUserId, members])

  const load = useCallback(async () => {
    const [groupRes, moviesRes, membersRes, ratingsRes] = await Promise.all([
      db.from('cine_groups').select('*').eq('id', group.id).maybeSingle(),
      db.from('group_movies').select('*').eq('group_id', group.id).order('added_at', { ascending: false }),
      db.from('group_members').select('*').eq('group_id', group.id),
      db.from('group_ratings').select('*').eq('group_id', group.id),
    ])
    if (groupRes.data) {
      const merged = { ...(groupRes.data as CineGroup), role: group.role }
      setGroupInfo(merged)
      if (!editingRef.current) {
        setEditName(merged.name)
        setEditDescription(merged.description ?? '')
      }
      onGroupUpdated(merged)
    }
    const memberRows = (membersRes.data ?? []) as GroupMember[]
    setMovies((moviesRes.data ?? []) as GroupMovie[])
    setMembers(memberRows)
    setRatings((ratingsRes.data ?? []) as GroupRating[])
    const ids = [...new Set(memberRows.map(m => m.user_id))]
    if (ids.length) {
      const { data: profs } = await db.from('profiles').select('*').in('id', ids)
      const map: Record<string, Profile> = {}
      for (const p of (profs ?? []) as Profile[]) map[p.id] = p
      setProfiles(map)
    }
  }, [group.id, group.role, onGroupUpdated])

  // só reinicia a tela quando troca de grupo
  useEffect(() => {
    setGroupInfo(group)
    setEditName(group.name)
    setEditDescription(group.description ?? '')
    setEditing(false)
    setConfirmLeave(false)
    setConfirmDelete(false)
    setConfirmRemoveMemberId(null)
    setConfirmRemoveMovieId(null)
  }, [group.id])

  useEffect(() => {
    void load()
    const channel = db
      .channel(`realtime:group:${group.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cine_groups', filter: `id=eq.${group.id}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_movies', filter: `group_id=eq.${group.id}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${group.id}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_ratings', filter: `group_id=eq.${group.id}` }, () => { void load() })
      .subscribe()
    return () => { void db.removeChannel(channel) }
  }, [group.id, load])

  async function search(e: FormEvent) {
    e.preventDefault()
    if (!query.trim()) return
    setSearching(true)
    try { setResults(await searchMovies(query.trim())) } finally { setSearching(false) }
  }

  async function addMovie(movie: Movie) {
    const { error } = await db.from('group_movies').insert({ group_id: group.id, tmdb_id: movie.id, title: movie.title, poster_path: movie.poster_path, release_date: movie.release_date || null, added_by: currentUserId })
    if (error) return notify(error.message.includes('duplicate') ? 'Esse filme já está na lista do grupo.' : error.message)
    setQuery(''); setResults([])
    await load()
    notify('Filme adicionado ao grupo!')
  }

  async function toggleWatched(item: GroupMovie) {
    const nextWatched = !item.watched
    const { error } = await db.from('group_movies').update({ watched: nextWatched, watched_at: nextWatched ? today() : null }).eq('id', item.id)
    if (error) return notify(error.message)
    await load()
    notify(nextWatched ? 'Marcado como assistido pelo grupo!' : 'Devolvido para a fila.')
  }

  async function removeMovie(item: GroupMovie) {
    const { error } = await db.from('group_movies').delete().eq('id', item.id)
    if (error) return notify(error.message)
    setConfirmRemoveMovieId(null)
    await load()
    notify('Filme removido do grupo.')
  }

  async function openGroupMovie(item: GroupMovie) {
    const cached = movieCacheRef.current.get(item.tmdb_id)
    if (cached) {
      onOpenMovie(cached)
      return
    }
    try {
      const details = await getMovie(item.tmdb_id)
      movieCacheRef.current.set(item.tmdb_id, details)
      onOpenMovie(details)
    } catch {
      onOpenMovie(toMovie({ id: item.tmdb_id, title: item.title, poster_path: item.poster_path, release_date: item.release_date, vote_average: 0 }))
    }
  }

  async function saveGroupInfo(e: FormEvent) {
    e.preventDefault()
    if (!editName.trim()) return notify('Digite um nome para o grupo.')
    setSavingGroup(true)
    const { data, error } = await db
      .from('cine_groups')
      .update({ name: editName.trim(), description: editDescription.trim() || null })
      .eq('id', group.id)
      .select('*')
      .single()
    setSavingGroup(false)
    if (error) return notify(error.message)
    const updated = { ...(data as CineGroup), role: groupInfo.role }
    setGroupInfo(updated)
    onGroupUpdated(updated)
    setEditing(false)
    notify('Grupo atualizado!')
  }

  async function leaveGroup() {
    setLeavingGroup(true)
    const { error } = await db.from('group_members').delete().eq('group_id', group.id).eq('user_id', currentUserId)
    setLeavingGroup(false)
    if (error) return notify(error.message)
    notify('Você saiu do grupo.')
    await onLeft()
  }

  async function removeMember(memberId: string) {
    const { error } = await db.from('group_members').delete().eq('group_id', group.id).eq('user_id', memberId)
    if (error) return notify(error.message)
    setConfirmRemoveMemberId(null)
    await load()
    notify('Membro removido do grupo.')
  }

  async function deleteGroup() {
    setDeletingGroup(true)
    const { error } = await db.from('cine_groups').delete().eq('id', group.id)
    setDeletingGroup(false)
    if (error) return notify(error.message)
    notify('Grupo excluído.')
    await onLeft()
  }

  const queue = movies.filter(m => !m.watched)
  const watched = movies.filter(m => m.watched)

  function drawSurprise() {
    if (!queue.length) return notify('Adicione filmes à fila antes de sortear.')
    setSurprise(queue[Math.floor(Math.random() * queue.length)])
  }

  async function copyInvite() {
    const url = `${window.location.origin}${window.location.pathname}?convite=${groupInfo.invite_code}`
    try {
      await navigator.clipboard.writeText(url)
      notify('Link de convite copiado!')
    } catch {
      notify(`Não foi possível copiar. Código: ${groupInfo.invite_code}`)
    }
  }

  return (
    <div className="page-stack">
      <div className="group-topbar">
        <button className="ghost-button" onClick={onBack}><ArrowLeft size={17} /> Voltar aos grupos</button>
        <div className="row-actions">
          {isOwner && (
            <button className="outline-button" onClick={() => { setEditing(v => !v); setEditName(groupInfo.name); setEditDescription(groupInfo.description ?? '') }}>
              <Settings size={16} /> {editing ? 'Fechar edição' : 'Editar grupo'}
            </button>
          )}
          <button className="outline-button" onClick={() => void copyInvite()}><Copy size={16} /> Convite: <code>{groupInfo.invite_code}</code></button>
          <button className="primary-button" onClick={drawSurprise}><Sparkles size={16} /> Sortear filme</button>
        </div>
      </div>

      <div className="panel-card group-hero">
        <div>
          <span className="eyebrow">CLUBE DE CINEMA</span>
          <h1>{groupInfo.name}</h1>
          <p>{groupInfo.description || 'Lista compartilhada do grupo.'}</p>
        </div>
        <div className="group-metrics">
          <div><b>{queue.length}</b><span>Na fila</span></div>
          <div><b>{watched.length}</b><span>Assistidos</span></div>
          <div><b>{members.length}</b><span>Membros</span></div>
        </div>
      </div>

      {editing && isOwner && (
        <form className="panel-card form-stack" onSubmit={e => void saveGroupInfo(e)}>
          <h3>Editar informações do grupo</h3>
          <label>Nome do grupo<input value={editName} onChange={e => setEditName(e.target.value)} maxLength={60} required /></label>
          <label>Descrição<textarea value={editDescription} onChange={e => setEditDescription(e.target.value)} maxLength={220} placeholder="Descrição do clube..." /></label>
          <div className="row-actions">
            <button type="button" className="ghost-button" onClick={() => setEditing(false)}>Cancelar</button>
            <button className="primary-button" disabled={savingGroup}>{savingGroup ? 'Salvando...' : 'Salvar alterações'}</button>
          </div>
        </form>
      )}

      <form className="search-bar compact" onSubmit={e => void search(e)}>
        <Search size={18} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Adicionar filme à fila do grupo..." />
        <button className="primary-button" disabled={searching}>{searching ? 'Buscando...' : 'Buscar'}</button>
      </form>

      {results.length > 0 && (
        <div className="search-results-panel">
          {results.slice(0, 6).map(movie => (
            <div key={movie.id} className="search-result-row">
              {poster(movie.poster_path) && <img src={poster(movie.poster_path)!} alt={movie.title} />}
              <div><b>{movie.title}</b><span>{movie.release_date?.slice(0, 4) || 'Filme'}</span></div>
              <button className="primary-button small" onClick={() => void addMovie(movie)}><Plus size={15} /> Adicionar</button>
            </div>
          ))}
        </div>
      )}

      <div className="segmented">
        <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>Fila ({queue.length})</button>
        <button className={tab === 'watched' ? 'active' : ''} onClick={() => setTab('watched')}>Assistidos ({watched.length})</button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>Estatísticas</button>
        <button className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>Membros ({members.length})</button>
      </div>

      {(tab === 'queue' || tab === 'watched') && (
        <div className="group-movies-list">
          {(tab === 'queue' ? queue : watched).map(item => {
            const itemRatings = ratings.filter(r => r.group_movie_id === item.id)
            const avg = itemRatings.length ? (itemRatings.reduce((acc, r) => acc + Number(r.rating), 0) / itemRatings.length).toFixed(1) : null
            const confirmingRemoveMovie = confirmRemoveMovieId === item.id
            return (
              <div key={item.id} className="group-movie-card">
                <button className="group-movie-poster" onClick={() => void openGroupMovie(item)}>
                  {poster(item.poster_path) ? <img src={poster(item.poster_path)!} alt={item.title} /> : <div className="poster-fallback"><Film /></div>}
                </button>
                <div className="group-movie-body">
                  <div className="group-movie-head">
                    <div><h3>{item.title}</h3><span>{item.release_date?.slice(0, 4) || 'Filme'} • Adicionado por {profiles[item.added_by]?.display_name || 'membro'}</span></div>
                    <div className="row-actions">
                      <button className="outline-button small" onClick={() => void toggleWatched(item)}>{item.watched ? 'Voltar p/ fila' : 'Marcar assistido'}</button>
                      {!confirmingRemoveMovie ? (
                        <button className="ghost-button small danger-text" onClick={() => setConfirmRemoveMovieId(item.id)}>Remover</button>
                      ) : (
                        <>
                          <button className="danger-button small" onClick={() => void removeMovie(item)}>Confirmar</button>
                          <button className="ghost-button small" onClick={() => setConfirmRemoveMovieId(null)}>Cancelar</button>
                        </>
                      )}
                    </div>
                  </div>
                  {item.watched && <GroupRatingEditor groupMovieId={item.id} userId={currentUserId} ratings={ratings} profiles={profiles} onSaved={load} notify={notify} />}
                  {avg && <div className="avg-pill"><Star size={14} fill="currentColor" /> Média do grupo: <b>{avg}</b> / 5 ({itemRatings.length} {itemRatings.length === 1 ? 'voto' : 'votos'})</div>}
                </div>
              </div>
            )
          })}
          {!(tab === 'queue' ? queue : watched).length && <EmptyState icon={Film} title={tab === 'queue' ? 'Nenhum filme na fila' : 'Nenhum filme assistido ainda'} description="Busque um título acima para começar." />}
        </div>
      )}

      {tab === 'stats' && <GroupStats members={members} movies={watched} ratings={ratings} profiles={profiles} />}

      {tab === 'members' && (
        <div className="panel-card stack-sm">
          {members.map(m => {
            const p = profiles[m.user_id]
            const isSelf = m.user_id === currentUserId
            const confirmingMember = confirmRemoveMemberId === m.user_id
            return (
              <div key={m.user_id} className="member-row">
                <button className="member-link" onClick={() => onOpenProfile(m.user_id)}>
                  <Avatar profile={p} online={onlineUsers.has(m.user_id)} />
                  <div><b>{p?.display_name || 'Membro'}</b><span>@{p?.username || 'usuario'}</span></div>
                </button>
                <div className="row-actions">
                  <span className="role-pill">{m.role === 'owner' ? 'Dono' : 'Membro'}</span>
                  {isOwner && !isSelf && m.role !== 'owner' && (
                    !confirmingMember ? (
                      <button className="ghost-button small danger-text" onClick={() => setConfirmRemoveMemberId(m.user_id)}>Remover</button>
                    ) : (
                      <>
                        <button className="danger-button small" onClick={() => void removeMember(m.user_id)}>Confirmar</button>
                        <button className="ghost-button small" onClick={() => setConfirmRemoveMemberId(null)}>Cancelar</button>
                      </>
                    )
                  )}
                </div>
              </div>
            )
          })}

          <div className="danger-zone">
            {!isOwner ? (
              !confirmLeave ? (
                <button className="ghost-button danger-text" onClick={() => setConfirmLeave(true)}>Sair do grupo</button>
              ) : (
                <div className="row-actions">
                  <span className="muted">Tem certeza que deseja sair deste grupo?</span>
                  <button className="danger-button small" disabled={leavingGroup} onClick={() => void leaveGroup()}>
                    {leavingGroup ? 'Saindo...' : 'Confirmar saída'}
                  </button>
                  <button className="ghost-button small" onClick={() => setConfirmLeave(false)}>Cancelar</button>
                </div>
              )
            ) : (
              !confirmDelete ? (
                <button className="ghost-button danger-text" onClick={() => setConfirmDelete(true)}>Excluir grupo</button>
              ) : (
                <div className="row-actions">
                  <span className="muted">Isso apaga o grupo, a fila e as avaliações para todos.</span>
                  <button className="danger-button small" disabled={deletingGroup} onClick={() => void deleteGroup()}>
                    {deletingGroup ? 'Excluindo...' : 'Confirmar exclusão'}
                  </button>
                  <button className="ghost-button small" onClick={() => setConfirmDelete(false)}>Cancelar</button>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {surprise && <SurpriseMovieModal item={surprise} onClose={() => setSurprise(null)} onOpen={() => { const target = surprise; setSurprise(null); void openGroupMovie(target) }} />}
    </div>
  )
}

function SurpriseMovieModal({ item, onClose, onOpen }: { item: GroupMovie; onClose: () => void; onOpen: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card surprise-card" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X size={18} /></button>
        <span className="eyebrow">SORTEIO DA NOITE</span>
        <h2>{item.title}</h2>
        {poster(item.poster_path) && <img src={poster(item.poster_path)!} alt={item.title} className="surprise-poster" />}
        <div className="row-actions"><button className="ghost-button" onClick={onClose}>Sortear outro depois</button><button className="primary-button" onClick={onOpen}>Abrir filme</button></div>
      </div>
    </div>
  )
}

function GroupRatingEditor({ groupMovieId, userId, ratings, profiles, onSaved, notify }: {
  groupMovieId: string; userId: string; ratings: GroupRating[]; profiles: Record<string, Profile>; onSaved: () => Promise<void>; notify: (msg: string) => void
}) {
  const mine = ratings.find(r => r.group_movie_id === groupMovieId && r.user_id === userId)
  const [rating, setRating] = useState<number>(mine ? Number(mine.rating) : 4)
  const [review, setReview] = useState(mine?.review ?? '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setRating(mine ? Number(mine.rating) : 4)
    setReview(mine?.review ?? '')
  }, [mine?.rating, mine?.review])

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { error } = await db.from('group_ratings').upsert({ group_movie_id: groupMovieId, user_id: userId, rating, review: review.trim() || null }, { onConflict: 'group_movie_id,user_id' })
    setSaving(false)
    if (error) return notify(error.message)
    await onSaved()
    notify('Avaliação do grupo salva!')
  }

  return (
    <div className="rating-box">
      <form className="rating-form" onSubmit={e => void save(e)}>
        <StarRatingPicker
          value={rating}
          onChange={val => setRating(val ?? 0.5)}
          allowClear={false}
          ariaLabel="Avaliação do filme no grupo"
        />
        <input value={review} onChange={e => setReview(e.target.value)} placeholder="Comentário rápido do grupo..." />
        <button className="outline-button small" disabled={saving}>{saving ? 'Salvando...' : 'Avaliar'}</button>
      </form>
      {ratings.filter(r => r.group_movie_id === groupMovieId).length > 0 && (
        <div className="reviews-list">
          {ratings.filter(r => r.group_movie_id === groupMovieId).map(r => (
            <div key={r.id} className="review-item"><b>{profiles[r.user_id]?.display_name || 'Membro'}</b><span><Star size={12} fill="currentColor" /> {Number(r.rating).toFixed(1)}</span>{r.review && <p>{r.review}</p>}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function GroupStats({ members, movies, ratings, profiles }: { members: GroupMember[]; movies: GroupMovie[]; ratings: GroupRating[]; profiles: Record<string, Profile> }) {
  const memberStats = members.map(m => {
    const mine = ratings.filter(r => r.user_id === m.user_id)
    const avg = mine.length ? (mine.reduce((a, b) => a + Number(b.rating), 0) / mine.length).toFixed(1) : '—'
    return { member: m, count: mine.length, avg }
  })
  const ranked = movies.map(movie => {
    const list = ratings.filter(r => r.group_movie_id === movie.id)
    const avg = list.length ? list.reduce((a, b) => a + Number(b.rating), 0) / list.length : 0
    return { movie, avg, count: list.length }
  }).filter(x => x.count > 0).sort((a, b) => b.avg - a.avg)

  return (
    <div className="stats-grid">
      <div className="panel-card">
        <div className="section-head"><h3>Ranking do grupo</h3><BarChart3 size={18} /></div>
        {ranked.length ? ranked.map((item, i) => (
          <div key={item.movie.id} className="rank-row"><b>#{i + 1}</b><div><strong>{item.movie.title}</strong><span>{item.count} {item.count === 1 ? 'voto' : 'votos'}</span></div><span className="score-badge"><Star size={13} fill="currentColor" /> {item.avg.toFixed(1)}</span></div>
        )) : <p className="muted">Marque filmes como assistidos e avalie para gerar o ranking.</p>}
      </div>
      <div className="panel-card">
        <div className="section-head"><h3>Participação</h3><Users size={18} /></div>
        {memberStats.map(({ member, count, avg }) => (
          <div key={member.user_id} className="rank-row"><b>•</b><div><strong>{profiles[member.user_id]?.display_name || 'Membro'}</strong><span>{count} {count === 1 ? 'avaliação' : 'avaliações'}</span></div><span className="score-badge">Média {avg}</span></div>
        ))}
      </div>
    </div>
  )
}

function ProfilePage({ profile, watched, watchlist, groups, onlineUsers, onSave, onOpenMovie, onRefresh, notify }: {
  profile: Profile; watched: PersonalMovie[]; watchlist: WatchlistMovie[]; groups: CineGroup[]; onlineUsers: Set<string>; onSave: (profile: Profile) => Promise<void>; onOpenMovie: (movie: Movie) => void; onRefresh: () => Promise<void>; notify: (msg: string) => void
}) {
  const [displayName, setDisplayName] = useState(profile.display_name)
  const [bio, setBio] = useState(profile.bio ?? '')
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url ?? '')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setDisplayName(profile.display_name)
    setBio(profile.bio ?? '')
    setAvatarUrl(profile.avatar_url ?? '')
  }, [profile])

  function onSelectAvatarFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return notify('Escolha uma imagem JPG, PNG ou WEBP.')
    if (file.size > 6 * 1024 * 1024) return notify('A foto precisa ter no máximo 6 MB.')
    setCropFile(file)
  }

  async function applyCroppedAvatar(blob: Blob) {
    if (uploading) return
    setUploading(true)
    try {
      const path = `${profile.id}/avatar-${Date.now()}.jpg`
      const { error: uploadError } = await db.storage
        .from('avatars')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true })

      if (uploadError) {
        notify(`Falha ao enviar foto: ${uploadError.message}`)
        return
      }

      const { data: pub } = db.storage.from('avatars').getPublicUrl(path)
      const publicUrl = `${pub.publicUrl}?v=${Date.now()}`

      const { data, error: saveError } = await db
        .from('profiles')
        .update({ avatar_url: publicUrl })
        .eq('id', profile.id)
        .select('*')
        .single()

      if (saveError) {
        notify(saveError.message)
        return
      }

      setAvatarUrl(publicUrl)
      setCropFile(null)
      await onSave(data as Profile)
      notify('Foto de perfil atualizada!')
    } finally {
      setUploading(false)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { data, error } = await db
      .from('profiles')
      .update({
        display_name: displayName.trim() || profile.username,
        bio: bio.trim() || null,
        avatar_url: avatarUrl.trim() || null,
      })
      .eq('id', profile.id)
      .select('*')
      .single()
    setSaving(false)
    if (error) return notify(error.message)
    await onSave(data as Profile)
  }

  async function removeWatched(tmdbId: number) {
    const { error } = await db.from('watched_movies').delete().eq('user_id', profile.id).eq('tmdb_id', tmdbId)
    if (error) return notify(error.message)
    await onRefresh()
    notify('Removido dos assistidos.')
  }

  const previewProfile: Profile = {
    ...profile,
    display_name: displayName.trim() || profile.display_name,
    bio: bio.trim() || null,
    avatar_url: avatarUrl.trim() || null,
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="SUA IDENTIDADE" title="Perfil" subtitle="Personalize como seus amigos veem você no CineState." />
      <div className="profile-layout">
        <form className="panel-card form-stack" onSubmit={e => void save(e)}>
          <div className="profile-banner">
            <Avatar profile={previewProfile} size="lg" online={onlineUsers.has(profile.id)} />
            <div className="profile-avatar-actions">
              <div><b>{previewProfile.display_name}</b><span>@{profile.username}</span></div>
              <div className="row-actions">
                <button type="button" className="outline-button small" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                  <Camera size={15} /> {uploading ? 'Enviando...' : 'Trocar foto'}
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    className="ghost-button small"
                    onClick={() => setAvatarUrl('')}
                    disabled={uploading}
                  >
                    Remover
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={onSelectAvatarFile}
              />
            </div>
          </div>

          <label>Nome de exibição<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={40} /></label>
          <label>Bio<textarea value={bio} onChange={e => setBio(e.target.value)} maxLength={180} /></label>
          <button className="primary-button" disabled={saving || uploading}>{saving ? 'Salvando...' : 'Salvar alterações'}</button>
        </form>

        <div className="panel-card stats-summary">
          <h3>Resumo</h3>
          <div className="summary-line"><span>Filmes assistidos</span><b>{watched.length}</b></div>
          <div className="summary-line"><span>Na lista para ver</span><b>{watchlist.length}</b></div>
          <div className="summary-line"><span>Grupos</span><b>{groups.length}</b></div>
        </div>
      </div>

      <div className="panel-card">
        <div className="section-head"><h3>Histórico de assistidos</h3><span>{watched.length} títulos</span></div>
        {watched.length ? (
          <div className="history-list">
            {watched.map(item => (
              <div key={item.id} className="history-row">
                <button className="history-title" onClick={() => void onOpenMovie(toMovie({ id: item.tmdb_id, title: item.title, poster_path: item.poster_path, release_date: item.release_date, vote_average: item.rating ?? 0 }))}>
                  <b>{item.title}</b>
                  <span>{item.watched_at || 'Assistido'}{item.rating ? ` • ★ ${Number(item.rating).toFixed(1)}` : ''}</span>
                </button>
                <button className="ghost-button small" onClick={() => void removeWatched(item.tmdb_id)}>Excluir</button>
              </div>
            ))}
          </div>
        ) : <p className="muted">Você ainda não registrou filmes assistidos.</p>}
      </div>

      {cropFile && (
        <AvatarCropper
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onDone={blob => void applyCroppedAvatar(blob)}
        />
      )}
    </div>
  )
}

function MovieModal({ movie, userId, watched, watchlisted, groups, friends, onlineUsers, onSendToChat, onClose, onRefresh, notify }: {
  movie: Movie; userId: string; watched: boolean; watchlisted: boolean; groups: CineGroup[]; friends: Profile[]; onlineUsers: Set<string>; onSendToChat: (friendId: string, movie: Movie) => void; onClose: () => void; onRefresh: () => Promise<void>; notify: (msg: string) => void
}) {
  const [rating, setRating] = useState<number | null>(4.5)
  const [review, setReview] = useState('')
  const [watchedDate, setWatchedDate] = useState<string>(today())
  const [busy, setBusy] = useState(false)
  const [loadingRecord, setLoadingRecord] = useState(true)
  const [shareOpen, setShareOpen] = useState(false)
  const [friendSearch, setFriendSearch] = useState('')

  // carrega o registro já salvo, para não sobrescrever nota, comentário e data
  useEffect(() => {
    let alive = true
    async function loadRecord() {
      const { data, error } = await db.from('watched_movies').select('rating,review,watched_at').eq('user_id', userId).eq('tmdb_id', movie.id).maybeSingle()
      if (!alive) return
      if (error) return notify('Não foi possível carregar seu registro. Feche e abra o filme de novo.')
      if (data) {
        setRating(data.rating == null ? null : Number(data.rating))
        setReview(data.review ?? '')
        if (data.watched_at) setWatchedDate(String(data.watched_at).slice(0, 10))
      }
      setLoadingRecord(false)
    }
    void loadRecord()
    return () => { alive = false }
  }, [userId, movie.id, notify])

  const filteredFriends = useMemo(() => {
    const q = friendSearch.trim().toLowerCase()
    if (!q) return friends
    return friends.filter(f =>
      (f.display_name || '').toLowerCase().includes(q) ||
      (f.username || '').toLowerCase().includes(q)
    )
  }, [friends, friendSearch])

  async function markWatched(e: FormEvent) {
    e.preventDefault()
    if (loadingRecord) return
    setBusy(true)
    const { error } = await db.from('watched_movies').upsert({ user_id: userId, tmdb_id: movie.id, title: movie.title, poster_path: movie.poster_path, release_date: movie.release_date || null, rating, review: review.trim() || null, watched_at: watchedDate || today() }, { onConflict: 'user_id,tmdb_id' })
    setBusy(false)
    if (error) return notify(error.message)
    await onRefresh()
    notify('Filme registrado como assistido!')
  }

  async function toggleWatchlist() {
    setBusy(true)
    const { error } = watchlisted
      ? await db.from('watchlist_movies').delete().eq('user_id', userId).eq('tmdb_id', movie.id)
      : await db.from('watchlist_movies').upsert({ user_id: userId, tmdb_id: movie.id, title: movie.title, poster_path: movie.poster_path, release_date: movie.release_date || null }, { onConflict: 'user_id,tmdb_id' })
    setBusy(false)
    if (error) return notify(error.message)
    notify(watchlisted ? 'Removido da sua lista.' : 'Salvo em Quero ver!')
    await onRefresh()
  }

  async function addToGroup(groupId: string) {
    setBusy(true)
    const { error } = await db.from('group_movies').insert({ group_id: groupId, tmdb_id: movie.id, title: movie.title, poster_path: movie.poster_path, release_date: movie.release_date || null, added_by: userId })
    setBusy(false)
    if (error) return notify(error.message.includes('duplicate') ? 'Esse filme já está nesse grupo.' : error.message)
    notify('Enviado para a fila do grupo!')
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card movie-modal" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X size={18} /></button>
        <div className="movie-modal-hero" style={{ backgroundImage: `linear-gradient(180deg, rgba(7,17,38,.25), rgba(7,17,38,.96)), url(${backdrop(movie.backdrop_path)})` }}>
          {poster(movie.poster_path) && <img src={poster(movie.poster_path)!} alt={movie.title} className="modal-poster" />}
          <div>
            <span className="eyebrow">DETALHES DO FILME</span>
            <h2>{movie.title}</h2>
            <div className="hero-meta">
              <span><CalendarDays size={14} /> {movie.release_date?.slice(0, 4) || '—'}</span>
              {movie.runtime ? <span><Clock3 size={14} /> {movie.runtime} min</span> : null}
              <span><Star size={14} fill="currentColor" /> {movie.vote_average?.toFixed(1) || '—'}</span>
            </div>
            {movie.genres && <div className="genre-list">{movie.genres.map(g => <span key={g.id}>{g.name}</span>)}</div>}
          </div>
        </div>
        <div className="movie-modal-body">
          <p className="overview">{movie.overview || 'Sinopse não disponível para este título.'}</p>
          <div className="modal-actions">
            <button className={watchlisted ? 'outline-button active' : 'outline-button'} onClick={() => void toggleWatchlist()} disabled={busy}><Heart size={16} /> {watchlisted ? 'Na sua lista' : 'Quero ver'}</button>
            <button className="outline-button" onClick={() => setShareOpen(v => !v)} disabled={busy}>
              <Send size={16} /> Enviar para amigo
            </button>
            {groups.length > 0 && (
              <div className="group-add-select">
                <Plus size={16} />
                <select defaultValue="" onChange={e => { if (e.target.value) { void addToGroup(e.target.value); e.target.value = '' } }}>
                  <option value="" disabled>Adicionar ao grupo...</option>
                  {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            )}
          </div>

          {shareOpen && (
            <div className="panel-card share-friend-box">
              <div className="section-head">
                <h3>Enviar filme no chat</h3>
                <span>Escolha um amigo</span>
              </div>
              <input
                value={friendSearch}
                onChange={e => setFriendSearch(e.target.value)}
                placeholder="Buscar amigo por nome ou @username..."
              />
              {filteredFriends.length ? (
                <div className="share-friend-list">
                  {filteredFriends.map(friend => (
                    <button
                      key={friend.id}
                      type="button"
                      className="share-friend-row"
                      onClick={() => onSendToChat(friend.id, movie)}
                    >
                      <Avatar profile={friend} size="sm" online={onlineUsers.has(friend.id)} />
                      <div>
                        <b>{friend.display_name}</b>
                        <span>@{friend.username}</span>
                      </div>
                      <Send size={15} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="muted">Nenhum amigo encontrado.</p>
              )}
            </div>
          )}

          <form className="panel-card form-stack" onSubmit={e => void markWatched(e)}>
            <div className="section-head"><h3>{watched ? 'Atualizar registro de assistido' : 'Marcar como assistido'}</h3>{watched && <span className="badge-ok">Já assistido</span>}</div>
            <div className="two-col">
              <label>Data em que assistiu<input type="date" value={watchedDate} onChange={e => setWatchedDate(e.target.value)} /></label>
              <div>
                <span className="field-label">Sua nota (0,5 a 5 estrelas)</span>
                <StarRatingPicker
                  value={rating}
                  onChange={setRating}
                  allowClear={true}
                  ariaLabel="Sua nota para o filme"
                />
              </div>
            </div>
            <label>Seu comentário<textarea value={review} onChange={e => setReview(e.target.value)} placeholder="O que você achou do filme?" /></label>
            <button className="primary-button" disabled={busy || loadingRecord}>{busy ? 'Salvando...' : watched ? 'Salvar alterações' : 'Registrar como assistido'}</button>
          </form>
        </div>
      </div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, description }: { icon: typeof Film; title: string; description: string }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={24} /></div><h3>{title}</h3><p>{description}</p></div>
}

export default App
