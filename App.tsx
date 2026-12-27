import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  ArrowDown, ArrowLeft, ArrowUpRight, Bookmark, Check, ChevronLeft, ChevronRight, Clapperboard,
  Compass, Film, Heart, Home, LogOut, Menu, Plus, Search, Settings,
  ShieldCheck, Sparkles, Star, Users, X, CalendarDays, Clock3, UserRound,
  BarChart3, Copy, Camera, CircleHelp, LoaderCircle, SlidersHorizontal, Bell, Send,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { backdrop, discoverMovies, getGenres, getMovie, getMovies, today, getPersonMovies, getPopular, getTopRated, getTrending, isTmdbConfigured, poster, searchMovies, searchPeople } from './lib/tmdb'
import type { CineGroup, GroupMember, GroupMovie, GroupRating, Movie, PersonalMovie, Profile, Tab, WatchlistMovie } from './types'
import { AvatarCropper, AvatarWithPresence, FullScreenChatPage, SocialPage, type DirectMessage, type Friendship } from './Social'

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
      if (event === 'SIGNED_OUT' || !nextSession) {
        if (event === 'SIGNED_OUT') setProfile(null)
      }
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
      void db.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', userId)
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

function MovieRow({ title, subtitle, movies, onOpenMovie, loading = false }: { title: string; subtitle: string; movies: Movie[]; onOpenMovie: (movie: Movie) => void; loading?: boolean }) {
  return (
    <section className="section-block">
      <div className="section-heading">
        <div><h2>{title}</h2><p>{subtitle}</p></div>
        <span className="section-count">{movies.length ? `${movies.length} títulos` : loading ? 'Carregando...' : '—'}</span>
      </div>
      {movies.length ? (
        <div className="movie-row">{movies.map(movie => <MovieCard key={movie.id} movie={movie} onClick={() => onOpenMovie(movie)} />)}</div>
      ) : (
        <div className="row-empty">{loading ? <><LoaderCircle className="spin" size={18} /> Buscando filmes...</> : 'Nenhum filme encontrado.'}</div>
      )}
    </section>
  )
}

function MovieCard({ movie, onClick, compact = false }: { movie: Movie; onClick: () => void; compact?: boolean }) {
  return (
    <button className={`movie-card ${compact ? 'movie-card-compact' : ''}`} onClick={onClick}>
      <div className="poster-wrap">
        {poster(movie.poster_path) ? <img src={poster(movie.poster_path)!} alt={`Pôster de ${movie.title}`} loading="lazy" /> : <div className="poster-fallback"><Film size={26} /><span>{movie.title}</span></div>}
        <div className="poster-overlay"><span><Star size={12} fill="currentColor" /> {movie.vote_average?.toFixed(1) || '—'}</span></div>
      </div>
      <b>{movie.title}</b>
      <span>{movie.release_date?.slice(0, 4) || 'Ano indisponível'}</span>
    </button>
  )
}

function ExplorePage({ onOpenMovie }: { onOpenMovie: (movie: Movie) => void }) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<Movie[]>([])
  const [genres, setGenres] = useState<{ id: number; name: string }[]>([])
  const [genre, setGenre] = useState('')
  const [year, setYear] = useState('')
  const [sort, setSort] = useState('popularity.desc')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    if (isTmdbConfigured) void getGenres().then(setGenres).catch(() => {})
  }, [])

  const runSearch = useCallback(async (event?: FormEvent) => {
    event?.preventDefault()
    if (!isTmdbConfigured) {
      setError('Configure sua chave TMDB em .env.local para pesquisar.')
      return
    }
    setBusy(true)
    setError('')
    setSearched(true)
    try {
      let result: Movie[]
      if (query.trim()) {
        const titled = await searchMovies(query.trim())
        const people = await searchPeople(query.trim())
        const directorCredits = await Promise.allSettled(people.slice(0, 2).map(person => getPersonMovies(person.id)))
        const byPeople = directorCredits.flatMap(row => row.status === 'fulfilled' ? row.value : [])
        const unique = new Map<number, Movie>()
        ;[...titled, ...byPeople].forEach(movie => unique.set(movie.id, movie))
        result = [...unique.values()]
        if (genre) result = result.filter(movie => movie.genre_ids?.includes(Number(genre)) || movie.genres?.some(g => g.id === Number(genre)))
        if (year) result = result.filter(movie => movie.release_date?.startsWith(year))
        if (sort === 'vote_average.desc') result.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))
        else if (sort === 'primary_release_date.desc') result.sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''))
        else result.sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
      } else {
        result = await discoverMovies({ genre: genre ? Number(genre) : undefined, year, sort })
      }
      setItems(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar o catálogo.')
    } finally {
      setBusy(false)
    }
  }, [query, genre, year, sort])

  useEffect(() => {
    if (isTmdbConfigured) {
      void discoverMovies().then(setItems).catch(e => setError(e instanceof Error ? e.message : 'Erro ao carregar catálogo.'))
    }
  }, [])

  return (
    <div className="page-stack">
      <PageTitle eyebrow="DESCUBRA ALGO NOVO" title="Explorar catálogo" subtitle="Pesquise milhões de filmes e encontre sua próxima sessão." />
      <form className="search-panel" onSubmit={e => void runSearch(e)}>
        <div className="search-input-wrap">
          <Search size={19} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar por filme, título original, diretor ou elenco..." />
          <button type="submit" className="search-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : 'Buscar'}</button>
        </div>
        <div className="filter-row">
          <label><SlidersHorizontal size={15} /> Gênero<select value={genre} onChange={e => setGenre(e.target.value)}><option value="">Todos os gêneros</option>{genres.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
          <label><CalendarDays size={15} /> Ano<input type="number" min="1900" max="2099" placeholder="Qualquer ano" value={year} onChange={e => setYear(e.target.value)} /></label>
          <label><ArrowDown size={15} /> Ordenar<select value={sort} onChange={e => setSort(e.target.value)}><option value="popularity.desc">Mais populares</option><option value="vote_average.desc">Melhores notas</option><option value="primary_release_date.desc">Mais recentes</option><option value="revenue.desc">Maior bilheteria</option></select></label>
          <button className="filter-apply" type="button" onClick={() => void runSearch()} disabled={busy}>Aplicar filtros</button>
        </div>
      </form>
      {error && <div className="error-banner">{error}</div>}
      <div className="section-heading results-heading">
        <div><h2>{query ? `Resultados para “${query}”` : searched ? 'Resultados do catálogo' : 'Filmes para descobrir'}</h2><p>{items.length} filmes encontrados</p></div>
      </div>
      {busy ? (
        <div className="center-loading"><LoaderCircle className="spin" /> Buscando no catálogo...</div>
      ) : items.length ? (
        <div className="movie-grid">{items.map(m => <MovieCard key={m.id} movie={m} onClick={() => onOpenMovie(m)} />)}</div>
      ) : (
        <EmptyState icon={Film} title="Nada por aqui ainda" description={isTmdbConfigured ? 'Tente outro título ou ajuste os filtros.' : 'Configure a API do TMDB para começar a explorar filmes reais.'} />
      )}
    </div>
  )
}

function PageTitle({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-title-row"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>
}

function ListsPage({ watched, watchlist, onOpenMovie }: { watched: PersonalMovie[]; watchlist: WatchlistMovie[]; onOpenMovie: (m: Movie) => void }) {
  const [mode, setMode] = useState<'watchlist' | 'watched'>('watchlist')
  const [movies, setMovies] = useState<Movie[]>([])
  const [busy, setBusy] = useState(false)
  const rows = mode === 'watchlist' ? watchlist : watched
  const idsKey = useMemo(() => rows.map(r => r.tmdb_id).join(','), [rows])

  useEffect(() => {
    let alive = true
    async function load() {
      setBusy(true)
      try {
        if (!isTmdbConfigured || !idsKey) {
          if (alive) setMovies([])
          return
        }
        const results = await getMovies(idsKey.split(',').map(Number))
        if (alive) setMovies(results)
      } finally {
        if (alive) setBusy(false)
      }
    }
    void load()
    return () => { alive = false }
  }, [mode, idsKey])

  return (
    <div className="page-stack">
      <PageTitle eyebrow="SUA ESTANTE" title="Minha lista" subtitle="Tudo o que você quer assistir e o que já faz parte da sua história." />
      <div className="segmented-tabs">
        <button className={mode === 'watchlist' ? 'selected' : ''} onClick={() => setMode('watchlist')}><Bookmark size={16} /> Quero assistir <span>{watchlist.length}</span></button>
        <button className={mode === 'watched' ? 'selected' : ''} onClick={() => setMode('watched')}><Check size={16} /> Já assisti <span>{watched.length}</span></button>
      </div>
      {busy ? (
        <div className="center-loading"><LoaderCircle className="spin" /> Carregando sua estante...</div>
      ) : movies.length ? (
        <div className="movie-grid">
          {movies.map(m => (
            <div key={m.id} className="movie-grid-item">
              <MovieCard movie={m} onClick={() => onOpenMovie(m)} />
              {mode === 'watched' && (
                <div className="personal-rating-note">
                  {watched.find(w => w.tmdb_id === m.id)?.personal_rating != null ? (
                    <><Star size={12} fill="currentColor" /> {watched.find(w => w.tmdb_id === m.id)?.personal_rating?.toFixed(1)} / 5</>
                  ) : (
                    'Ainda sem nota'
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={mode === 'watchlist' ? Bookmark : Film}
          title={mode === 'watchlist' ? 'Sua lista está vazia' : 'Ainda não há filmes assistidos'}
          description={mode === 'watchlist' ? 'Explore o catálogo e salve os filmes que quer ver.' : 'Quando marcar um filme como assistido, ele aparecerá aqui.'}
        />
      )}
    </div>
  )
}

function GroupsPage({ groups, onOpenGroup, onRefresh, notify }: { groups: CineGroup[]; onOpenGroup: (group: CineGroup) => void; onRefresh: () => Promise<void>; notify: (m: string) => void }) {
  const [creating, setCreating] = useState(false)
  const [joining, setJoining] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [invite, setInvite] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function createGroup(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { data, error: err } = await db.rpc('create_cine_group', { p_name: name.trim(), p_description: description.trim() || null, p_image_url: null })
      if (err) {
        setError(err.message)
      } else if (!data) {
        setError('Grupo criado, mas não foi possível obter o identificador.')
      } else {
        await onRefresh()
        const { data: createdGroup } = await db.from('cine_groups').select('*').eq('id', data).maybeSingle()
        notify('Grupo criado!')
        setCreating(false)
        setName('')
        setDescription('')
        if (createdGroup) onOpenGroup(createdGroup as CineGroup)
      }
    } finally {
      setBusy(false)
    }
  }

  async function joinGroup(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { error: err } = await db.rpc('join_group_by_invite', { p_invite_code: invite.trim() })
      if (err) {
        setError(err.message)
      } else {
        await onRefresh()
        notify('Você entrou no grupo!')
        setJoining(false)
        setInvite('')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page-stack">
      <PageTitle
        eyebrow="ASSISTIR JUNTOS"
        title="Seus grupos"
        subtitle="Clubes independentes para compartilhar listas, opiniões e sessões."
        action={
          <div className="title-actions">
            <button className="outline-button" onClick={() => { setJoining(!joining); setCreating(false); setError('') }}><Users size={16} /> Entrar com código</button>
            <button className="primary-button" onClick={() => { setCreating(!creating); setJoining(false); setError('') }}><Plus size={17} /> Criar grupo</button>
          </div>
        }
      />
      {(creating || joining) && (
        <form className="inline-form-card" onSubmit={creating ? e => void createGroup(e) : e => void joinGroup(e)}>
          <div className="inline-form-heading">
            <div><span className="eyebrow">{creating ? 'NOVO CLUBE' : 'CONVITE'}</span><h3>{creating ? 'Dê um nome ao seu grupo.' : 'Entre com um código de convite.'}</h3></div>
            <button type="button" className="icon-button" onClick={() => { setCreating(false); setJoining(false) }}><X size={18} /></button>
          </div>
          {creating ? (
            <>
              <label>Nome do grupo<input value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={50} required placeholder="Ex.: Clube da sexta-feira" /></label>
              <label>Descrição <span className="muted">(opcional)</span><textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={240} placeholder="Qual é a proposta do clube?" /></label>
            </>
          ) : (
            <label>Código de convite<input className="invite-input" value={invite} onChange={e => setInvite(e.target.value.toUpperCase())} maxLength={8} required placeholder="Ex.: A1B2C3D4" /></label>
          )}
          {error && <div className="error-banner">{error}</div>}
          <button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : creating ? 'Criar grupo' : 'Participar do grupo'}</button>
        </form>
      )}
      {groups.length ? (
        <div className="group-grid">
          {groups.map(group => (
            <button className="group-card" key={group.id} onClick={() => onOpenGroup(group)}>
              <div className="group-card-banner" style={group.image_url ? { backgroundImage: `linear-gradient(180deg, rgba(5,13,29,.25), rgba(5,13,29,.88)), url(${group.image_url})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
                <div className="group-avatar" style={group.image_url ? { overflow: 'hidden', padding: 0 } : undefined}>
                  {group.image_url ? <img src={group.image_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Users size={26} />}
                </div>
                <span className="group-role">{group.role === 'owner' ? 'CRIADOR' : 'MEMBRO'}</span>
              </div>
              <div className="group-card-body">
                <h3>{group.name}</h3>
                <p>{group.description || 'Um espaço para compartilhar filmes e opiniões.'}</p>
                <div className="group-card-foot"><span><Users size={14} /> Clube de cinema</span><span>Abrir <ArrowUpRight size={14} /></span></div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Users}
          title="Você ainda não participa de grupos"
          description="Crie seu primeiro clube ou entre com um código que recebeu de um amigo."
          action={<button className="primary-button" onClick={() => setCreating(true)}><Plus size={17} /> Criar primeiro grupo</button>}
        />
      )}
    </div>
  )
}

function GroupPage({ group, currentUserId, onlineUsers, onBack, onGroupUpdated, onLeft, onOpenMovie, onOpenProfile, notify }: {
  group: CineGroup; currentUserId: string; onlineUsers: Set<string>; onBack: () => void; onGroupUpdated: (updated: CineGroup) => void; onLeft: () => Promise<void>; onOpenMovie: (movie: Movie) => void; onOpenProfile: (id: string) => void; notify: (m: string) => void
}) {
  const [members, setMembers] = useState<GroupMember[]>([])
  const [groupMovies, setGroupMovies] = useState<GroupMovie[]>([])
  const [ratings, setRatings] = useState<GroupRating[]>([])
  const [movieDetails, setMovieDetails] = useState<Movie[]>([])
  const [busy, setBusy] = useState(true)
  const [filter, setFilter] = useState<'all' | 'watchlist' | 'watched'>('all')
  const [showInvite, setShowInvite] = useState(false)
  const [showSurprise, setShowSurprise] = useState(false)
  const [error, setError] = useState('')
  const loadSeqRef = useRef(0)
  const movieCacheRef = useRef<Map<number, Movie>>(new Map())

  const [editingGroup, setEditingGroup] = useState(false)
  const [editName, setEditName] = useState(group.name)
  const [editDescription, setEditDescription] = useState(group.description || '')
  const [editImageUrl, setEditImageUrl] = useState(group.image_url || '')
  const [savingGroup, setSavingGroup] = useState(false)
  const [uploadingCover, setUploadingCover] = useState(false)

  useEffect(() => {
    setEditName(group.name)
    setEditDescription(group.description || '')
    setEditImageUrl(group.image_url || '')
  }, [group.id, group.name, group.description, group.image_url])

  const loadRatings = useCallback(async () => {
    const { data, error: rErr } = await db.from('group_ratings').select('*').eq('group_id', group.id)
    if (!rErr) setRatings((data ?? []) as GroupRating[])
  }, [group.id])

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setBusy(true)
    setError('')
    try {
      const [memberRes, movieRes, ratingRes] = await Promise.all([
        db.from('group_members').select('*').eq('group_id', group.id),
        db.from('group_movies').select('*').eq('group_id', group.id).order('created_at', { ascending: false }),
        db.from('group_ratings').select('*').eq('group_id', group.id),
      ])
      if (seq !== loadSeqRef.current) return
      const hasPartialError = Boolean(memberRes.error || movieRes.error || ratingRes.error)
      if (hasPartialError) {
        setError(memberRes.error?.message || movieRes.error?.message || ratingRes.error?.message || 'Erro ao carregar grupo.')
      }
      if (!memberRes.error) {
        const memberRows = (memberRes.data ?? []) as GroupMember[]
        const ids = memberRows.map(m => m.user_id)
        const { data: profiles } = ids.length ? await db.from('profiles').select('*').in('id', ids) : { data: [] as Profile[] }
        if (seq !== loadSeqRef.current) return
        const withProfiles = memberRows.map(m => ({ ...m, profile: (profiles ?? []).find((p: Profile) => p.id === m.user_id) }))
        setMembers(withProfiles)
      }
      if (!movieRes.error) {
        const movieRows = (movieRes.data ?? []) as GroupMovie[]
        const movieIds = movieRows.map(m => m.tmdb_id)
        const missingIds = movieIds.filter(id => !movieCacheRef.current.has(id))
        if (isTmdbConfigured && missingIds.length) {
          const fetched = await getMovies(missingIds)
          if (seq !== loadSeqRef.current) return
          fetched.forEach(movie => movieCacheRef.current.set(movie.id, movie))
        }
        if (seq !== loadSeqRef.current) return
        const orderedDetails = movieIds.map(id => movieCacheRef.current.get(id)).filter((m): m is Movie => Boolean(m))
        setGroupMovies(movieRows)
        setMovieDetails(orderedDetails)
      }
      if (!ratingRes.error) {
        setRatings((ratingRes.data ?? []) as GroupRating[])
      }
    } finally {
      if (seq === loadSeqRef.current) setBusy(false)
    }
  }, [group.id])

  useEffect(() => { void load() }, [load])

  const groupRef = useRef(group)
  groupRef.current = group

  useEffect(() => {
    const channel = db
      .channel(`realtime:group:${group.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_movies', filter: `group_id=eq.${group.id}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_ratings', filter: `group_id=eq.${group.id}` }, () => { void loadRatings() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${group.id}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cine_groups', filter: `id=eq.${group.id}` }, payload => {
        const next = payload.new as Partial<CineGroup> | undefined
        if (next?.id) onGroupUpdated({ ...groupRef.current, ...next })
      })
      .subscribe()

    return () => {
      void db.removeChannel(channel)
    }
  }, [group.id, load, loadRatings, onGroupUpdated])

  const filteredMovies = groupMovies.filter(m => filter === 'all' || m.status === filter)
  const overallAvg = ratings.length ? (ratings.reduce((sum, r) => sum + Number(r.rating), 0) / ratings.length * 2) : null
  const totalMembers = members.length
  const totalPossibleRatings = groupMovies.length * totalMembers
  const groupRatingStats = useMemo(() => groupMovies.map(gm => {
    const movieRatings = ratings.filter(r => r.tmdb_id === gm.tmdb_id)
    const avg = movieRatings.length ? movieRatings.reduce((sum, r) => sum + Number(r.rating), 0) / movieRatings.length : null
    return { ...gm, ratingCount: movieRatings.length, average: avg, pending: Math.max(0, totalMembers - movieRatings.length) }
  }), [groupMovies, ratings, totalMembers])
  const existingMovieIds = useMemo(() => groupMovies.map(m => m.tmdb_id), [groupMovies])

  async function uploadCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { notify('Escolha uma imagem.'); return }
    if (file.size > 15 * 1024 * 1024) { notify('A imagem precisa ter até 15 MB.'); return }

    setUploadingCover(true)
    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${group.id}/${crypto.randomUUID()}.${ext}`
      const { error: uploadErr } = await db.storage.from('group-covers').upload(path, file, { contentType: file.type })
      if (uploadErr) { notify(uploadErr.message); return }
      const { data } = db.storage.from('group-covers').getPublicUrl(path)
      setEditImageUrl(data.publicUrl)
      notify('Capa enviada. Clique em Salvar grupo para aplicar.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Falha ao enviar capa.')
    } finally {
      setUploadingCover(false)
    }
  }

  async function saveGroupEdit(event: FormEvent) {
    event.preventDefault()
    const cleanName = editName.trim()
    if (cleanName.length < 2) { notify('O nome do grupo precisa ter pelo menos 2 caracteres.'); return }

    setSavingGroup(true)
    try {
      const { data, error: saveErr } = await db
        .from('cine_groups')
        .update({
          name: cleanName,
          description: editDescription.trim() || null,
          image_url: editImageUrl.trim() || null,
        })
        .eq('id', group.id)
        .eq('owner_id', currentUserId)
        .select()
        .single()

      if (saveErr) { notify(saveErr.message); return }
      if (data) {
        const updated = { ...(data as CineGroup), role: group.role }
        onGroupUpdated(updated)
        setEditingGroup(false)
        notify('Grupo atualizado!')
      }
    } finally {
      setSavingGroup(false)
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?convite=${group.invite_code}`)
      notify('Link de convite copiado!')
    } catch {
      setShowInvite(true)
    }
  }

  async function changeStatus(item: GroupMovie, status: GroupMovie['status']) {
    const { data, error: err } = await db.from('group_movies').update({ status, updated_at: new Date().toISOString() }).eq('group_id', group.id).eq('tmdb_id', item.tmdb_id).select()
    if (err) notify(err.message)
    else if (!data?.length) notify('Não foi possível mudar o status. Atualize a página.')
    else notify(status === 'watched' ? 'Movido para assistidos.' : 'Movido para quero assistir.')
    await load()
  }

  async function removeMovie(item: GroupMovie) {
    if (!window.confirm('Remover este filme do grupo? As notas de todos para ele serão apagadas.')) return
    const { data, error: err } = await db.from('group_movies').delete().eq('group_id', group.id).eq('tmdb_id', item.tmdb_id).select()
    if (err) notify(err.message)
    else if (!data?.length) notify('Só quem sugeriu o filme ou um administrador pode removê-lo.')
    else { await load(); notify('Filme removido do grupo.') }
  }

  const isOwner = group.owner_id === currentUserId

  async function leaveOrDelete() {
    if (!window.confirm(isOwner ? 'Excluir o grupo para todos? Filmes e notas serão apagados.' : 'Sair do grupo? Suas notas neste grupo serão apagadas.')) return
    const { data, error: err } = isOwner
      ? await db.from('cine_groups').delete().eq('id', group.id).select()
      : await db.from('group_members').delete().eq('group_id', group.id).eq('user_id', currentUserId).select()
    if (err) notify(err.message)
    else if (!data?.length) notify('Não foi possível. Confira se o schema.sql atualizado foi executado.')
    else { notify(isOwner ? 'Grupo excluído.' : 'Você saiu do grupo.'); await onLeft() }
  }

  return (
    <div className="page-stack">
      <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> Voltar aos grupos</button>
      <section className="group-hero" style={group.image_url ? { backgroundImage: `linear-gradient(90deg, rgba(5,13,29,.92) 0%, rgba(5,13,29,.75) 60%, rgba(5,13,29,.45) 100%), url(${group.image_url})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
        <div className="group-hero-icon" style={group.image_url ? { overflow: 'hidden', padding: 0 } : undefined}>
          {group.image_url ? <img src={group.image_url} alt={group.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Users size={30} />}
        </div>
        <div className="group-hero-copy">
          <span className="eyebrow">CLUBE DE CINEMA</span>
          <h1>{group.name}</h1>
          <p>{group.description || 'Um espaço para compartilhar filmes, notas e descobertas.'}</p>
          <div className="group-hero-meta">
            <span><Users size={14} /> {members.length} integrantes</span>
            <span><Film size={14} /> {groupMovies.length} filmes</span>
            <span><Star size={14} /> {overallAvg != null ? `${overallAvg.toFixed(1)} / 10 média coletiva` : 'Sem avaliações ainda'}</span>
          </div>
        </div>
        <div className="title-actions" style={{ flexWrap: 'wrap' }}>
          <button className="primary-button" onClick={() => setShowSurprise(true)}><Sparkles size={15} /> Surpreenda-me</button>
          {isOwner && <button className="outline-button" onClick={() => setEditingGroup(v => !v)}><Settings size={15} /> Editar grupo</button>}
          <button className="outline-button invite-button" onClick={() => { setShowInvite(!showInvite); void copyInvite() }}><Copy size={15} /> Convidar</button>
        </div>
      </section>
      {isOwner && editingGroup && (
        <form className="inline-form-card" onSubmit={e => void saveGroupEdit(e)}>
          <div className="inline-form-heading">
            <div><span className="eyebrow">CONFIGURAÇÕES DO CLUBE</span><h3>Editar grupo</h3></div>
            <button type="button" className="icon-button" onClick={() => setEditingGroup(false)}><X size={18} /></button>
          </div>
          <label>Nome do grupo<input value={editName} onChange={e => setEditName(e.target.value)} minLength={2} maxLength={50} required /></label>
          <label>Descrição <span className="muted">(opcional)</span><textarea value={editDescription} onChange={e => setEditDescription(e.target.value)} maxLength={240} placeholder="Qual é a proposta do clube?" /></label>
          <div className="edit-avatar-row">
            <label className="upload-button"><Camera size={15} /> {uploadingCover ? 'Enviando capa...' : 'Escolher foto de capa'}<input type="file" accept="image/*" onChange={e => void uploadCover(e)} hidden disabled={uploadingCover} /></label>
            {editImageUrl && <button type="button" className="outline-button" onClick={() => setEditImageUrl('')}>Remover capa</button>}
            <span className="muted">Até 15 MB</span>
          </div>
          <button className="primary-button" disabled={savingGroup || uploadingCover}>{savingGroup ? 'Salvando...' : 'Salvar grupo'}</button>
        </form>
      )}
      {showInvite && (
        <div className="invite-box">
          <div><b>Código de convite</b><strong>{group.invite_code}</strong><span>Compartilhe o código ou o link para seus amigos entrarem.</span></div>
          <button className="outline-button" onClick={() => void copyInvite()}><Copy size={15} /> Copiar link</button>
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}
      <section className="group-metrics">
        <div className="metric-card"><span>MÉDIA DO GRUPO</span><b>{overallAvg != null ? overallAvg.toFixed(1) : '—'}<small>/10</small></b><p>Média das notas enviadas</p></div>
        <div className="metric-card"><span>AVALIAÇÕES</span><b>{ratings.length}</b><p>Notas registradas</p></div>
        <div className="metric-card"><span>INTEGRANTES</span><b>{totalMembers}</b><p>Participantes do clube</p></div>
        <div className="metric-card"><span>PENDÊNCIAS</span><b>{Math.max(0, totalPossibleRatings - ratings.length)}</b><p>Notas ainda não enviadas</p></div>
      </section>
      <section className="section-block">
        <div className="section-heading">
          <div><h2>Estante do grupo</h2><p>Filmes sugeridos e sessões compartilhadas.</p></div>
          <div className="segmented-filter">
            <button className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>Todos</button>
            <button className={filter === 'watchlist' ? 'selected' : ''} onClick={() => setFilter('watchlist')}>Quero assistir</button>
            <button className={filter === 'watched' ? 'selected' : ''} onClick={() => setFilter('watched')}>Assistidos</button>
          </div>
        </div>
        {busy && !groupMovies.length ? (
          <div className="center-loading"><LoaderCircle className="spin" /> Carregando estante...</div>
        ) : filteredMovies.length ? (
          <div className="movie-grid">
            {filteredMovies.map(item => {
              const movie = movieDetails.find(m => m.id === item.tmdb_id)
              const stats = groupRatingStats.find(s => s.tmdb_id === item.tmdb_id)
              return movie ? (
                <div className="movie-grid-item" key={item.tmdb_id}>
                  <MovieCard movie={movie} onClick={() => onOpenMovie(movie)} />
                  <div className="group-movie-meta">
                    <span>{item.status === 'watched' ? <><Check size={12} /> Assistido</> : <><Bookmark size={12} /> Na lista</>}</span>
                    <span>{stats ? <><Star size={12} fill="currentColor" /> {stats.average != null ? `${(stats.average * 2).toFixed(1)} / 10` : '—'} · {stats.ratingCount}/{members.length} notas · {stats.pending} pendentes</> : 'Sem avaliações'}</span>
                  </div>
                  <div className="suggested-by">Sugerido por {members.find(m => m.user_id === item.added_by)?.profile?.display_name || 'integrante'}</div>
                  <div className="group-card-actions" style={{ flexWrap: 'wrap' }}>
                    <select aria-label="Status do filme" style={{ flex: '1 0 100%', width: '100%', minWidth: 0, padding: '8px', borderRadius: 9, background: '#0b1a33', color: '#eef2fa', border: '1px solid rgba(244,200,75,.35)' }} value={item.status} onChange={e => void changeStatus(item, e.target.value as GroupMovie['status'])}>
                      <option value="watchlist">Quero assistir</option>
                      <option value="watched">Assistidos</option>
                    </select>
                    <button onClick={() => void removeMovie(item)}>Remover</button>
                  </div>
                  <GroupRatingEditor groupId={group.id} movieId={item.tmdb_id} currentUserId={currentUserId} ratings={ratings.filter(r => r.tmdb_id === item.tmdb_id)} members={members} onSaved={loadRatings} notify={notify} />
                </div>
              ) : null
            })}
          </div>
        ) : (
          <EmptyState icon={Film} title="A estante ainda está vazia" description="Abra um filme no catálogo e adicione-o a este grupo." />
        )}
      </section>
      <section className="section-block">
        <div className="section-heading"><div><h2>Integrantes</h2><p>Notas individuais não são compartilhadas fora deste grupo.</p></div></div>
        <div className="members-row">
          {members.map(member => (
            <button className="member-pill" style={{ color: 'inherit', textAlign: 'left' }} key={member.user_id} onClick={() => onOpenProfile(member.user_id)}>
              <Avatar profile={member.profile} size="sm" online={onlineUsers.has(member.user_id)} />
              <div><b>{member.profile?.display_name || 'Cinéfilo'}</b><span>@{member.profile?.username || 'membro'} {member.user_id === currentUserId ? '• você' : ''}</span></div>
              {member.role === 'owner' && <span className="owner-chip">CRIADOR</span>}
            </button>
          ))}
        </div>
      </section>
      <GroupStats groupMovies={groupMovies} ratings={ratings} members={members} movieDetails={movieDetails} />
      <button className="outline-button" onClick={() => void leaveOrDelete()}><LogOut size={15} /> {isOwner ? 'Excluir grupo' : 'Sair do grupo'}</button>
      {showSurprise && <SurpriseMovieModal groupId={group.id} groupName={group.name} currentUserId={currentUserId} existingIds={existingMovieIds} onAdded={load} onClose={() => setShowSurprise(false)} notify={notify} />}
    </div>
  )
}

function SurpriseMovieModal({ groupId, groupName, currentUserId, existingIds, onAdded, onClose, notify }: {
  groupId: string; groupName: string; currentUserId: string; existingIds: number[]; onAdded: () => Promise<void>; onClose: () => void; notify: (m: string) => void
}) {
  const [genres, setGenres] = useState<{ id: number; name: string }[]>([])
  const [selectedGenre, setSelectedGenre] = useState('')
  const [history, setHistory] = useState<Movie[]>([])
  const [index, setIndex] = useState(-1)
  const [loading, setLoading] = useState(false)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const queueRef = useRef<Movie[]>([])
  const seenRef = useRef<Set<number>>(new Set())
  const requestIdRef = useRef(0)

  const currentMovie = index >= 0 ? history[index] : null
  const isInGroup = currentMovie ? existingIds.includes(currentMovie.id) : false

  useEffect(() => {
    if (!isTmdbConfigured) return
    void getGenres().then(setGenres).catch(() => {})
  }, [])

  const pullNextRandom = useCallback(async (genreValue: string, resetHistory: boolean) => {
    if (!isTmdbConfigured) {
      setError('Configure a chave VITE_TMDB_API_KEY para usar o Surpreenda-me.')
      return
    }
    const reqId = ++requestIdRef.current
    setLoading(true)
    setError('')
    try {
      if (resetHistory) {
        queueRef.current = []
        seenRef.current = new Set()
      }

      const excluded = new Set<number>([...existingIds, ...seenRef.current])

      let candidate: Movie | undefined
      while (queueRef.current.length > 0 && !candidate) {
        const next = queueRef.current.shift()
        if (next && !excluded.has(next.id)) candidate = next
      }

      if (!candidate) {
        for (let attempt = 0; attempt < 3 && !candidate; attempt++) {
          if (reqId !== requestIdRef.current) return
          const randomPage = Math.floor(Math.random() * 50) + 1
          const batch = await discoverMovies({
            genre: genreValue ? Number(genreValue) : undefined,
            sort: 'popularity.desc',
            page: randomPage,
          })
          if (reqId !== requestIdRef.current) return
          const shuffled = [...batch].sort(() => Math.random() - 0.5)
          const filtered = shuffled.filter(m => !excluded.has(m.id))
          if (filtered.length > 0) {
            candidate = filtered[0]
            queueRef.current = filtered.slice(1)
          }
        }
      }

      if (!candidate) {
        if (reqId !== requestIdRef.current) return
        const fallback = await discoverMovies({
          genre: genreValue ? Number(genreValue) : undefined,
          sort: 'popularity.desc',
          page: 1,
        })
        if (reqId !== requestIdRef.current) return
        candidate = fallback.find(m => !excluded.has(m.id)) ?? fallback[0]
      }

      if (!candidate) {
        if (reqId === requestIdRef.current) setError('Nenhum filme encontrado para esse filtro.')
        return
      }

      seenRef.current.add(candidate.id)
      let fullMovie = candidate
      try {
        fullMovie = await getMovie(candidate.id)
      } catch {
        // usa dados básicos se falhar detalhe
      }
      if (reqId !== requestIdRef.current) return

      if (resetHistory) {
        setHistory([fullMovie])
        setIndex(0)
      } else {
        setHistory(prev => {
          const nextHistory = [...prev, fullMovie]
          setIndex(nextHistory.length - 1)
          return nextHistory
        })
      }
    } catch (e) {
      if (reqId === requestIdRef.current) {
        setError(e instanceof Error ? e.message : 'Não foi possível sortear um filme agora.')
      }
    } finally {
      if (reqId === requestIdRef.current) setLoading(false)
    }
  }, [existingIds])

  useEffect(() => {
    void pullNextRandom(selectedGenre, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGenre])

  function handlePrev() {
    if (index > 0) setIndex(i => i - 1)
  }

  function handleNext() {
    if (loading) return
    if (index < history.length - 1) {
      setIndex(i => i + 1)
    } else {
      void pullNextRandom(selectedGenre, false)
    }
  }

  async function addCurrentToGroup() {
    if (!currentMovie || isInGroup) return
    setAdding(true)
    try {
      const { data, error: err } = await db
        .from('group_movies')
        .upsert(
          { group_id: groupId, tmdb_id: currentMovie.id, added_by: currentUserId, status: 'watchlist' },
          { onConflict: 'group_id,tmdb_id', ignoreDuplicates: true }
        )
        .select()
      if (err) {
        notify(err.message)
        return
      }
      if (data?.length) {
        notify(`"${currentMovie.title}" adicionado a ${groupName}!`)
        await onAdded()
      } else {
        notify('Esse filme já está no grupo.')
      }
    } finally {
      setAdding(false)
    }
  }

  const movieGenreNames = currentMovie?.genres?.length
    ? currentMovie.genres.map(g => g.name)
    : (currentMovie?.genre_ids ?? []).map(id => genres.find(g => g.id === id)?.name).filter((n): n is string => Boolean(n))

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="movie-modal" style={{ maxWidth: 680 }}>
        <button className="modal-close" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        <div className="movie-modal-body" style={{ paddingTop: 28 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
            <div>
              <span className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} /> SURPREENDA-ME</span>
              <h2 style={{ margin: '4px 0 0', fontSize: '1.35rem' }}>Sugestão para {groupName}</h2>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem' }}>
              <SlidersHorizontal size={15} />
              <select
                aria-label="Filtrar por gênero"
                value={selectedGenre}
                onChange={e => setSelectedGenre(e.target.value)}
                disabled={loading}
                style={{ padding: '8px 10px', borderRadius: 9, background: '#0b1a33', color: '#eef2fa', border: '1px solid rgba(244,200,75,.35)' }}
              >
                <option value="">Todos os gêneros</option>
                {genres.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          </div>
          {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
          {loading && !currentMovie ? (
            <div className="center-loading" style={{ minHeight: 260 }}><LoaderCircle className="spin" /> Sorteando um filme...</div>
          ) : currentMovie ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start', opacity: loading ? 0.6 : 1, transition: 'opacity .15s ease' }}>
              <div className="movie-modal-poster" style={{ width: 170, flex: '0 0 170px', margin: 0 }}>
                {poster(currentMovie.poster_path, 'w500') ? <img src={poster(currentMovie.poster_path, 'w500')!} alt={`Pôster de ${currentMovie.title}`} /> : <Film />}
              </div>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: '1.3rem' }}>{currentMovie.title}</h3>
                <div className="movie-modal-meta" style={{ marginBottom: 12 }}>
                  <span>{currentMovie.release_date?.slice(0, 4) || 'Ano desconhecido'}</span>
                  <span><Star size={14} fill="currentColor" /> {currentMovie.vote_average?.toFixed(1) || '—'} TMDB</span>
                </div>
                {movieGenreNames.length > 0 && (
                  <div className="genre-tags" style={{ marginBottom: 12 }}>
                    {movieGenreNames.map(name => <span key={name}>{name}</span>)}
                  </div>
                )}
                <p className="movie-overview" style={{ margin: 0, maxHeight: 190, overflowY: 'auto' }}>
                  {currentMovie.overview || 'Sinopse não disponível em português.'}
                </p>
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 22, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,.08)' }}>
            <button type="button" className="outline-button" onClick={handlePrev} disabled={index <= 0 || loading} aria-label="Recomendação anterior" style={{ minWidth: 46, justifyContent: 'center' }}><ChevronLeft size={20} /></button>
            <button type="button" className={isInGroup ? 'outline-button selected-action' : 'primary-button'} onClick={() => void addCurrentToGroup()} disabled={!currentMovie || adding || loading || isInGroup} style={{ flex: 1, justifyContent: 'center' }}>
              {adding ? <><LoaderCircle className="spin" size={16} /> Adicionando...</> : isInGroup ? <><Check size={16} /> Já está no grupo</> : <><Plus size={16} /> Adicionar ao grupo</>}
            </button>
            <button type="button" className="outline-button" onClick={handleNext} disabled={loading} aria-label="Próxima recomendação" style={{ minWidth: 46, justifyContent: 'center' }}>
              {loading ? <LoaderCircle className="spin" size={18} /> : <ChevronRight size={20} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function GroupRatingEditor({ groupId, movieId, currentUserId, ratings, members, onSaved, notify }: {
  notify: (m: string) => void; groupId: string; movieId: number; currentUserId: string; ratings: GroupRating[]; members: GroupMember[]; onSaved: () => Promise<void>
}) {
  const mine = ratings.find(r => r.user_id === currentUserId)
  const [rating, setRating] = useState<number | null>(mine ? Number(mine.rating) : null)
  const [review, setReview] = useState(mine?.review || '')
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (expanded) return
    setRating(mine ? Number(mine.rating) : null)
    setReview(mine?.review || '')
  }, [mine?.rating, mine?.review, expanded])

  async function save() {
    if (rating == null) return
    setBusy(true)
    try {
      const { error } = await db.from('group_ratings').upsert({ group_id: groupId, tmdb_id: movieId, user_id: currentUserId, rating, review: review.trim() || null }, { onConflict: 'group_id,tmdb_id,user_id' })
      if (error) notify(error.message)
      else { await onSaved(); setExpanded(false) }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="group-rating-editor">
      <button className="rating-editor-toggle" onClick={() => setExpanded(!expanded)}>
        <span>{mine ? <><Star size={11} fill="currentColor" /> Sua nota: {Number(mine.rating).toFixed(1)} / 5</> : 'Sua avaliação: pendente'}</span>
        <span>{expanded ? 'Fechar' : mine ? 'Editar' : 'Avaliar'}</span>
      </button>
      {expanded && (
        <div className="rating-editor-form">
          <StarRatingPicker value={rating} onChange={setRating} disabled={busy} ariaLabel="Sua nota para o grupo" />
          <textarea value={review} onChange={e => setReview(e.target.value)} maxLength={2000} placeholder="Crítica para o grupo (opcional)" />
          <button className="primary-button" disabled={rating == null || busy} onClick={() => void save()}>{busy ? 'Salvando...' : 'Salvar minha nota'}</button>
        </div>
      )}
      {ratings.length > 0 && (
        <div className="group-peer-ratings">
          {ratings.map(r => (
            <div key={r.user_id}>
              <span>{members.find(m => m.user_id === r.user_id)?.profile?.display_name || 'Integrante'}{r.user_id === currentUserId ? ' (você)' : ''}</span>
              <b>{Number(r.rating).toFixed(1)} ★</b>
              {r.review && <p>{r.review}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function GroupStats({ groupMovies, ratings, members, movieDetails }: { groupMovies: GroupMovie[]; ratings: GroupRating[]; members: GroupMember[]; movieDetails: Movie[] }) {
  if (!groupMovies.length) return null
  const summaries = groupMovies.map(gm => {
    const movieRatings = ratings.filter(r => r.tmdb_id === gm.tmdb_id)
    const average = movieRatings.length ? movieRatings.reduce((s, r) => s + Number(r.rating), 0) / movieRatings.length : null
    const spread = movieRatings.length > 1 ? Math.max(...movieRatings.map(r => Number(r.rating))) - Math.min(...movieRatings.map(r => Number(r.rating))) : 0
    return { id: gm.tmdb_id, count: movieRatings.length, average, spread }
  }).filter(s => s.average !== null)
  const best = [...summaries].sort((a, b) => (b.average ?? 0) - (a.average ?? 0))[0]
  const worst = [...summaries].sort((a, b) => (a.average ?? 99) - (b.average ?? 99))[0]
  const divisive = [...summaries].sort((a, b) => b.spread - a.spread)[0]
  const active = members.map(m => ({ ...m, count: ratings.filter(r => r.user_id === m.user_id).length })).sort((a, b) => b.count - a.count)[0]
  const genreCounts = new Map<string, number>()
  movieDetails.forEach(movie => movie.genres?.forEach(g => genreCounts.set(g.name, (genreCounts.get(g.name) || 0) + 1)))
  const topGenre = [...genreCounts.entries()].sort((a, b) => b[1] - a[1])[0]
  const findTitle = (id?: number) => movieDetails.find(m => m.id === id)?.title || '—'

  return (
    <section className="section-block">
      <div className="section-heading"><div><h2>Estatísticas do clube</h2><p>Um retrato das escolhas e opiniões do grupo.</p></div><BarChart3 size={20} className="heading-icon" /></div>
      <div className="stats-grid">
        <div className="insight-card"><span><TrophyIcon /> MELHOR AVALIADO</span><b>{best ? findTitle(best.id) : '—'}</b><strong>{best ? `${(Number(best.average) * 2).toFixed(1)} / 10` : 'Sem notas'}</strong></div>
        <div className="insight-card"><span><ArrowDown size={14} /> MENOR AVALIAÇÃO</span><b>{worst ? findTitle(worst.id) : '—'}</b><strong>{worst ? `${(Number(worst.average) * 2).toFixed(1)} / 10` : 'Sem notas'}</strong></div>
        <div className="insight-card"><span><Users size={14} /> MAIS ATIVO</span><b>{active?.profile?.display_name || '—'}</b><strong>{active ? `${active.count} avaliações` : 'Sem atividade'}</strong></div>
        <div className="insight-card"><span><ArrowUpRight size={14} /> MAIS DIVISIVO</span><b>{divisive ? findTitle(divisive.id) : '—'}</b><strong>{divisive ? `${divisive.spread.toFixed(1)} estrela(s) de diferença` : 'Sem divergência'}</strong></div>
        <div className="insight-card"><span><Film size={14} /> GÊNERO MAIS PRESENTE</span><b>{topGenre?.[0] || '—'}</b><strong>{topGenre ? `${topGenre[1]} filmes na estante` : 'Sem dados'}</strong></div>
      </div>
    </section>
  )
}

function TrophyIcon() {
  return <Star size={14} fill="currentColor" />
}

function ProfilePage({ profile, watched, watchlist, groups, onlineUsers, onSave, onOpenMovie, notify }: {
  profile: Profile; watched: PersonalMovie[]; watchlist: WatchlistMovie[]; groups: CineGroup[]; onlineUsers: Set<string>; onSave: (p: Profile) => void; onOpenMovie: (m: Movie) => void; onRefresh: () => Promise<void>; notify: (m: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(profile.display_name)
  const [username, setUsername] = useState(profile.username)
  const [bio, setBio] = useState(profile.bio || '')
  const [avatar, setAvatar] = useState(profile.avatar_url || '')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<Movie[]>([])
  const [activityMovies, setActivityMovies] = useState<Movie[]>([])
  const [cropFile, setCropFile] = useState<File | null>(null)
  const watchedIdsKey = useMemo(() => watched.slice(0, 20).map(w => w.tmdb_id).join(','), [watched])

  useEffect(() => {
    let alive = true
    if (!watchedIdsKey || !isTmdbConfigured) {
      setRecent([])
      setActivityMovies([])
      return
    }
    const ids = watchedIdsKey.split(',').map(Number)
    Promise.allSettled(ids.map(id => getMovie(id))).then(rows => {
      if (alive) {
        const loaded = rows.filter((r): r is PromiseFulfilledResult<Movie> => r.status === 'fulfilled').map(r => r.value)
        setActivityMovies(loaded)
        setRecent(loaded.slice(0, 8))
      }
    })
    return () => { alive = false }
  }, [watchedIdsKey])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const { data, error } = await db.from('profiles').update({
        username: username.toLowerCase(),
        display_name: name.trim(),
        bio: bio.trim() || null,
        avatar_url: avatar.trim() || null,
      }).eq('id', profile.id).select().single()
      if (error) notify(error.message.includes('profiles_username_lower_unique') ? 'Esse username já está em uso.' : error.message)
      else { onSave(data as Profile); setEditing(false) }
    } finally {
      setBusy(false)
    }
  }

  function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { notify('Escolha uma imagem.'); return }
    if (file.size > 15 * 1024 * 1024) { notify('A imagem precisa ter até 15 MB.'); return }
    setCropFile(file)
  }

  async function saveAvatar(blob: Blob) {
    setCropFile(null)
    setBusy(true)
    try {
      const path = `${profile.id}/${crypto.randomUUID()}.jpg`
      const { error } = await db.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' })
      if (error) { notify(error.message); return }
      const { data } = db.storage.from('avatars').getPublicUrl(path)
      setAvatar(data.publicUrl)
      notify('Foto carregada. Salve o perfil para aplicar.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Falha ao enviar avatar.')
    } finally {
      setBusy(false)
    }
  }

  const rated = watched.filter(m => m.personal_rating !== null)
  const average = rated.length ? rated.reduce((sum, m) => sum + (m.personal_rating ?? 0), 0) / rated.length : null

  return (
    <div className="page-stack">
      <PageTitle eyebrow="SUA IDENTIDADE CINÉFILA" title="Meu perfil" subtitle="Seu histórico, suas opiniões e sua assinatura no universo do cinema." action={<button className="outline-button" onClick={() => setEditing(!editing)}><Settings size={16} /> Editar perfil</button>} />
      <section className="profile-hero">
        <Avatar profile={profile} size="lg" online={onlineUsers.has(profile.id)} />
        <div className="profile-hero-info"><h2>{profile.display_name}</h2><span>@{profile.username}</span><p>{profile.bio || 'Ainda não escreveu uma bio.'}</p></div>
        <div className="profile-total"><b>{watched.length}</b><span>FILMES ASSISTIDOS</span></div>
      </section>
      {cropFile && <AvatarCropper file={cropFile} onDone={blob => void saveAvatar(blob)} onCancel={() => setCropFile(null)} />}
      {editing && (
        <form className="profile-edit-card" onSubmit={e => void save(e)}>
          <div className="inline-form-heading"><h3>Editar perfil</h3><button type="button" className="icon-button" onClick={() => setEditing(false)}><X size={18} /></button></div>
          <div className="edit-avatar-row">
            <Avatar profile={{ ...profile, avatar_url: avatar }} size="md" online={onlineUsers.has(profile.id)} />
            <label className="upload-button"><Camera size={15} /> Enviar foto<input type="file" accept="image/*" onChange={uploadAvatar} hidden /></label>
            <span className="muted">Até 15 MB</span>
          </div>
          <label>Nome de exibição<input value={name} onChange={e => setName(e.target.value)} maxLength={40} required /></label>
          <label>Username<input value={username} onChange={e => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20))} minLength={3} maxLength={20} required /></label>
          <label>Biografia<textarea value={bio} onChange={e => setBio(e.target.value)} maxLength={180} /></label>
          <button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : 'Salvar alterações'}</button>
        </form>
      )}
      <section className="profile-stats-grid">
        <div className="profile-stat"><Film size={18} /><b>{watched.length}</b><span>Assistidos</span></div>
        <div className="profile-stat"><Bookmark size={18} /><b>{watchlist.length}</b><span>Na lista</span></div>
        <div className="profile-stat"><Star size={18} /><b>{average !== null ? average.toFixed(1) : '—'}</b><span>Média pessoal / 5</span></div>
        <div className="profile-stat"><Heart size={18} /><b>{watched.filter(m => m.is_favorite).length}</b><span>Favoritos</span></div>
        <div className="profile-stat"><Users size={18} /><b>{groups.length}</b><span>Grupos</span></div>
      </section>
      <MovieRow title="Assistidos recentemente" subtitle="Os capítulos mais novos do seu diário" movies={recent} onOpenMovie={onOpenMovie} />
      <MovieRow title="Seus favoritos" subtitle="Filmes que você marcou com carinho" movies={activityMovies.filter(movie => watched.find(w => w.tmdb_id === movie.id)?.is_favorite)} onOpenMovie={onOpenMovie} />
      <section className="section-block">
        <div className="section-heading"><div><h2>Suas críticas</h2><p>Opiniões registradas no seu diário pessoal.</p></div><span className="section-count">{watched.filter(m => m.review?.trim()).length} críticas</span></div>
        {watched.some(m => m.review?.trim()) ? (
          <div className="review-list">
            {watched.filter(m => m.review?.trim()).slice(0, 8).map(row => (
              <article className="review-card" key={row.tmdb_id}>
                <div><b>{activityMovies.find(m => m.id === row.tmdb_id)?.title || `Filme #${row.tmdb_id}`}</b><span>{row.watched_at}{row.personal_rating != null ? ` · ${row.personal_rating.toFixed(1)} / 5` : ''}</span></div>
                <p>{row.review}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="muted">Você ainda não escreveu críticas.</div>
        )}
      </section>
      <section className="section-block">
        <div className="section-heading"><div><h2>Seus clubes</h2><p>Grupos dos quais você participa.</p></div></div>
        {groups.length ? (
          <div className="profile-groups">{groups.map(g => <div className="profile-group-chip" key={g.id}><Users size={15} /><span>{g.name}</span><small>{g.role === 'owner' ? 'CRIADOR' : 'MEMBRO'}</small></div>)}</div>
        ) : (
          <div className="muted">Você ainda não participa de grupos.</div>
        )}
      </section>
    </div>
  )
}

function MovieModal({ movie, userId, watched, watchlisted, groups, friends, onlineUsers, onSendToChat, onClose, onRefresh, notify }: {
  movie: Movie; userId: string; watched: boolean; watchlisted: boolean; groups: CineGroup[]; friends: Profile[]; onlineUsers: Set<string>; onSendToChat: (friendId: string, movie: Movie) => void; onClose: () => void; onRefresh: () => Promise<void>; notify: (m: string) => void
}) {
  const [rating, setRating] = useState<number | null>(null)
  const [review, setReview] = useState('')
  const [isFavorite, setIsFavorite] = useState(false)
  const [watchDate, setWatchDate] = useState(today())
  const [busy, setBusy] = useState(false)
  const [groupStatus, setGroupStatus] = useState<GroupMovie['status']>('watchlist')
  const [groupId, setGroupId] = useState('')
  const [chatFriendId, setChatFriendId] = useState('')
  const [groupRatings, setGroupRatings] = useState<GroupRating[]>([])
  const [currentWatched, setCurrentWatched] = useState(watched)
  const [currentWatchlisted, setCurrentWatchlisted] = useState(watchlisted)
  const [personalLoaded, setPersonalLoaded] = useState(false)
  const director = movie.credits?.crew?.find(person => person.job === 'Director')?.name
  const cast = movie.credits?.cast?.slice(0, 6) ?? []
  const groupIdsKey = useMemo(() => groups.map(g => g.id).join(','), [groups])

  useEffect(() => {
    let alive = true
    async function load() {
      const { data } = await db.from('watched_movies').select('*').eq('user_id', userId).eq('tmdb_id', movie.id).maybeSingle()
      if (alive) {
        if (data) {
          setRating(data.personal_rating == null ? null : Number(data.personal_rating))
          setReview(data.review || '')
          setIsFavorite(data.is_favorite)
          setWatchDate(data.watched_at)
        }
        setPersonalLoaded(true)
      }
      const groupIds = groupIdsKey ? groupIdsKey.split(',') : ['00000000-0000-0000-0000-000000000000']
      const { data: w } = await db.from('group_ratings').select('*').eq('tmdb_id', movie.id).in('group_id', groupIds)
      if (alive) setGroupRatings((w ?? []) as GroupRating[])
    }
    void load()
    return () => { alive = false }
  }, [movie.id, userId, groupIdsKey])

  useEffect(() => {
    if (!groupIdsKey) return
    const groupIds = groupIdsKey.split(',')
    const channel = db
      .channel(`realtime:movie-ratings:${movie.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_ratings', filter: `tmdb_id=eq.${movie.id}` }, () => {
        void db.from('group_ratings').select('*').eq('tmdb_id', movie.id).in('group_id', groupIds).then(({ data }) => {
          setGroupRatings((data ?? []) as GroupRating[])
        })
      })
      .subscribe()

    return () => {
      void db.removeChannel(channel)
    }
  }, [movie.id, groupIdsKey])

  async function toggleWatchlist() {
    setBusy(true)
    try {
      const result = currentWatchlisted
        ? await db.from('watchlist_movies').delete().eq('user_id', userId).eq('tmdb_id', movie.id)
        : await db.from('watchlist_movies').insert({ user_id: userId, tmdb_id: movie.id })
      if (result.error) notify(result.error.message)
      else {
        setCurrentWatchlisted(!currentWatchlisted)
        await onRefresh()
        notify(currentWatchlisted ? 'Removido da sua lista.' : 'Adicionado à sua lista.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function toggleWatched() {
    setBusy(true)
    try {
      if (currentWatched) {
        if (!window.confirm('Remover dos assistidos? Sua nota, crítica e favorito serão apagados.')) return
        const { error } = await db.from('watched_movies').delete().eq('user_id', userId).eq('tmdb_id', movie.id)
        if (error) notify(error.message)
        else {
          setCurrentWatched(false)
          setRating(null)
          setReview('')
          setIsFavorite(false)
          setWatchDate(today())
          await onRefresh()
          notify('Removido dos assistidos.')
        }
      } else {
        const { error } = await db.from('watched_movies').upsert({ user_id: userId, tmdb_id: movie.id, watched_at: watchDate, personal_rating: rating, review: review || null, is_favorite: isFavorite })
        if (error) notify(error.message)
        else {
          setCurrentWatched(true)
          await onRefresh()
          notify('Filme marcado como assistido!')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function savePersonal() {
    if (!currentWatched) { notify('Marque o filme como assistido para salvar sua avaliação.'); return }
    setBusy(true)
    try {
      const { error } = await db.from('watched_movies').upsert({ user_id: userId, tmdb_id: movie.id, watched_at: watchDate, personal_rating: rating, review: review.trim() || null, is_favorite: isFavorite })
      if (error) notify(error.message)
      else { await onRefresh(); notify('Sua avaliação pessoal foi salva.') }
    } finally {
      setBusy(false)
    }
  }

  async function addToGroup() {
    if (!groupId) return
    setBusy(true)
    try {
      const { data, error } = await db.from('group_movies').upsert({ group_id: groupId, tmdb_id: movie.id, added_by: userId, status: groupStatus }, { onConflict: 'group_id,tmdb_id', ignoreDuplicates: true }).select()
      if (error) notify(error.message)
      else {
        notify(data?.length ? 'Filme adicionado à estante do grupo.' : 'Esse filme já está no grupo. Mude o status na estante.')
        setGroupId('')
      }
    } finally {
      setBusy(false)
    }
  }

  const avgGroup = groupRatings.length ? (groupRatings.reduce((s, r) => s + Number(r.rating), 0) / groupRatings.length) * 2 : null

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="movie-modal">
        <button className="modal-close" onClick={onClose}><X size={20} /></button>
        <div className="movie-modal-cover" style={{ backgroundImage: `linear-gradient(0deg, #09142a 0%, rgba(9,20,42,.3) 82%), url(${backdrop(movie.backdrop_path)})` }} />
        <div className="movie-modal-body">
          <div className="movie-modal-main">
            <div className="movie-modal-poster">{poster(movie.poster_path, 'w500') ? <img src={poster(movie.poster_path, 'w500')!} alt={`Pôster de ${movie.title}`} /> : <Film />}</div>
            <div className="movie-modal-info">
              <span className="eyebrow">DETALHES DO FILME</span>
              <h2>{movie.title}</h2>
              {movie.original_title && movie.original_title !== movie.title && <p className="original-title">{movie.original_title}</p>}
              <div className="movie-modal-meta">
                <span>{movie.release_date?.slice(0, 4) || 'Ano desconhecido'}</span>
                {movie.runtime && <span><Clock3 size={13} /> {movie.runtime} min</span>}
                <span><Star size={14} fill="currentColor" /> {movie.vote_average?.toFixed(1) || '—'} TMDB</span>
              </div>
              <p className="movie-overview">{movie.overview || 'Sinopse não disponível.'}</p>
              <div className="movie-credits">
                <span><b>Direção</b>{director || 'Não informado'}</span>
                <span><b>Elenco</b>{cast.map(person => person.name).join(', ') || 'Não informado'}</span>
              </div>
              {movie.genres?.length ? <div className="genre-tags">{movie.genres.map(g => <span key={g.id}>{g.name}</span>)}</div> : null}
            </div>
          </div>
          <div className="movie-modal-columns">
            <div className="rating-panel">
              <div className="panel-heading"><div><span className="eyebrow">SEU DIÁRIO</span><h3>Sua avaliação</h3></div><span className={currentWatched ? 'status-chip done' : 'status-chip'}>{currentWatched ? 'ASSISTIDO' : 'NÃO ASSISTIDO'}</span></div>
              <div className="watch-actions">
                <button className={currentWatched ? 'outline-button selected-action' : 'primary-button'} onClick={() => void toggleWatched()} disabled={busy}>{currentWatched ? <><Check size={16} /> Já assisti</> : <><Film size={16} /> Marcar assistido</>}</button>
                <button className={currentWatchlisted ? 'outline-button selected-action' : 'outline-button'} onClick={() => void toggleWatchlist()} disabled={busy}><Bookmark size={16} /> {currentWatchlisted ? 'Na minha lista' : 'Quero assistir'}</button>
              </div>
              {currentWatched && personalLoaded && (
                <>
                  <label>Quando assistiu?<input type="date" value={watchDate} onChange={e => setWatchDate(e.target.value)} /></label>
                  <label>Sua nota <span className="muted">(0 a 5 estrelas)</span><StarRatingPicker value={rating} onChange={setRating} disabled={busy} ariaLabel="Sua nota pessoal" /></label>
                  <label>Crítica pessoal<textarea value={review} onChange={e => setReview(e.target.value)} maxLength={3000} placeholder="O que achou do filme?" /></label>
                  <label className="favorite-check"><input type="checkbox" checked={isFavorite} onChange={e => setIsFavorite(e.target.checked)} /><Heart size={15} fill={isFavorite ? 'currentColor' : 'none'} /> Marcar como favorito</label>
                  <button className="primary-button full-button" onClick={() => void savePersonal()} disabled={busy}>{busy ? 'Salvando...' : 'Salvar minha avaliação'}</button>
                </>
              )}
            </div>
            <div className="group-rating-panel">
              <span className="eyebrow">SEUS CLUBES</span>
              <h3>Avaliações em grupo</h3>
              <div className="group-average-box"><b>{avgGroup != null ? avgGroup.toFixed(1) : '—'}</b><span>/ 10 média dos seus grupos</span></div>
              {groupRatings.length ? (
                <div className="group-rating-list">{groupRatings.map(r => <div key={`${r.group_id}-${r.user_id}`}><span>{groups.find(g => g.id === r.group_id)?.name || 'Grupo'}</span><b>{Number(r.rating).toFixed(1)} / 5</b></div>)}</div>
              ) : (
                <p className="muted small">Ainda não há avaliações dos seus grupos para este filme.</p>
              )}
              {groups.length > 0 && (
                <div className="add-group-movie">
                  <label>Adicionar filme a um grupo<select value={groupId} onChange={e => setGroupId(e.target.value)}><option value="">Escolha um grupo</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
                  <label>Adicionar como<select value={groupStatus} onChange={e => setGroupStatus(e.target.value as GroupMovie['status'])}><option value="watchlist">Quero assistir</option><option value="watched">Assistidos</option></select></label>
                  <button className="outline-button full-button" disabled={!groupId || busy} onClick={() => void addToGroup()}><Plus size={15} /> Adicionar à estante</button>
                </div>
              )}
              {friends.length > 0 && (
                <div className="add-group-movie" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,.08)' }}>
                  <label>Enviar no chat para um amigo<select value={chatFriendId} onChange={e => setChatFriendId(e.target.value)}><option value="">Escolha um amigo</option>{friends.map(f => <option key={f.id} value={f.id}>{f.display_name} (@{f.username}){onlineUsers.has(f.id) ? ' · online' : ''}</option>)}</select></label>
                  <button className="primary-button full-button" disabled={!chatFriendId || busy} onClick={() => onSendToChat(chatFriendId, movie)}><Send size={15} /> Abrir chat com filme</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, description, action }: { icon: typeof Film; title: string; description: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={25} /></div><h3>{title}</h3><p>{description}</p>{action}</div>
}

export default App