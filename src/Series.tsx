import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { backdrop, poster } from './lib/tmdb'
import { StarRating } from './App'
import { PresenceAvatar } from './Social'

const db = supabase!
type Show = { id: number; name: string; poster_path: string | null; overview?: string; backdrop_path?: string | null; first_air_date?: string; vote_average?: number; genres?: { id: number; name: string }[]; seasons?: { season_number: number; name: string }[] }
type Episode = { episode_number: number; name: string }
type Row = { user_id: string; series_id: number; season: number; episode: number; rating: number | null; review: string | null; profiles?: { display_name: string; avatar_url: string | null } | null }

async function tmdb<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const query = new URLSearchParams({ api_key: import.meta.env.VITE_TMDB_API_KEY as string, language: 'pt-BR', ...params })
  const res = await fetch(`https://api.themoviedb.org/3${path}?${query}`)
  if (!res.ok) throw new Error(`TMDB ${res.status}`)
  return res.json() as Promise<T>
}

const field = { width: '100%', padding: 12, borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'inherit', font: 'inherit' }
const chip = (on: boolean) => ({ ...field, width: 'auto', cursor: 'pointer', color: on ? 'var(--yellow)' : 'inherit' })

function Grid({ shows, onOpen }: { shows: Show[]; onOpen: (s: Show) => void }) {
  return <div className="movie-grid">{shows.map(s => <button key={s.id} type="button" onClick={() => onOpen(s)} style={{ border: 0, padding: 0, background: 'none', color: 'inherit', textAlign: 'left' }}>
    {s.poster_path && <img src={poster(s.poster_path)!} alt="" style={{ width: '100%', borderRadius: 10 }} />}
    <span style={{ display: 'block' }}>{s.name}</span>
  </button>)}</div>
}

export default function SeriesPage({ userId }: { userId: string }) {
  const [anime, setAnime] = useState(false)
  const [query, setQuery] = useState('')
  const [shows, setShows] = useState<Show[]>([])
  const [mine, setMine] = useState<Show[]>([])
  const [open, setOpen] = useState<Show | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    const timer = window.setTimeout(async () => {
      try {
        const q = query.trim()
        const data = q
          ? await tmdb<{ results: (Show & { genre_ids?: number[]; original_language?: string })[] }>('/search/tv', { query: q })
          : await tmdb<{ results: (Show & { genre_ids?: number[]; original_language?: string })[] }>('/discover/tv', { sort_by: 'popularity.desc', ...(anime ? { with_genres: '16', with_original_language: 'ja' } : {}) })
        if (!alive) return
        setError('')
        setShows(anime ? data.results.filter(s => s.original_language === 'ja' && s.genre_ids?.includes(16)) : data.results)
      } catch { if (alive) setError('Não foi possível carregar o catálogo.') }
    }, 350)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [query, anime])

  useEffect(() => {
    if (open) return
    let alive = true
    async function load() {
      const { data } = await db.from('series_ratings').select('series_id').eq('user_id', userId).order('updated_at', { ascending: false })
      const ids = [...new Set((data ?? []).map(r => r.series_id as number))]
      const result = await Promise.allSettled(ids.map(id => tmdb<Show>(`/tv/${id}`)))
      if (alive) setMine(result.flatMap(r => r.status === 'fulfilled' ? [r.value] : []))
    }
    void load()
    return () => { alive = false }
  }, [userId, open])

  return <div style={{ display: 'grid', gap: 16 }}>
    <h1>Séries e animes</h1>
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" style={chip(!anime)} onClick={() => setAnime(false)}>Séries</button>
      <button type="button" style={chip(anime)} onClick={() => setAnime(true)}>Animes</button>
    </div>
    <input style={field} placeholder="Buscar pelo nome" value={query} onChange={e => setQuery(e.target.value)} />
    {error && <p className="muted">{error}</p>}
    {!query && mine.length > 0 && <><h2>Suas avaliadas</h2><Grid shows={mine} onOpen={setOpen} /><h2>Populares</h2></>}
    <Grid shows={shows} onOpen={setOpen} />
    {open && <SeriesModal key={open.id} show={open} userId={userId} onClose={() => setOpen(null)} />}
  </div>
}

type Key = { series_id: number; season: number; episode: number }
const where = (k: Key) => k.season ? `T${k.season} · E${k.episode}` : 'Série inteira'
const openProfile = (id: string) => window.dispatchEvent(new CustomEvent('cinestate:profile', { detail: id }))

export function useMySeries(userId: string) {
  const [data, setData] = useState<{ watched: Key[]; ratings: Row[]; shows: Show[] }>({ watched: [], ratings: [], shows: [] })
  const reload = useCallback(async () => {
    const [w, r] = await Promise.all([
      db.from('series_watched').select('*').eq('user_id', userId).order('watched_at', { ascending: false }),
      db.from('series_ratings').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
    ])
    const watched = (w.data ?? []) as Key[]
    const ratings = (r.data ?? []) as Row[]
    const ids = [...new Set([...watched, ...ratings].map(x => x.series_id))]
    const found = await Promise.allSettled(ids.map(id => tmdb<Show>(`/tv/${id}`)))
    setData({ watched, ratings, shows: found.flatMap(x => x.status === 'fulfilled' ? [x.value] : []) })
  }, [userId])
  useEffect(() => { void reload() }, [reload])
  return { ...data, reload }
}

export function SeriesShelf({ data, viewerId, mode }: { data: ReturnType<typeof useMySeries>; viewerId: string; mode: 'watched' | 'reviews' }) {
  const [open, setOpen] = useState<Show | null>(null)
  const items: (Key & Partial<Row>)[] = mode === 'watched' ? data.watched : data.ratings
  return <>
    {items.length === 0 ? <p className="muted">{mode === 'watched' ? 'Nenhuma série ou episódio assistido.' : 'Nenhuma avaliação de série.'}</p>
      : <div className="review-list">{items.map(item => {
        const show = data.shows.find(s => s.id === item.series_id)
        return <article className="review-card" key={`${item.series_id}-${item.season}-${item.episode}`}>
          <div><b>{show?.name ?? 'Série'}</b><span>{where(item)}{item.rating != null ? ` · ★ ${Number(item.rating).toFixed(1)} / 5` : ''}</span></div>
          {item.review && <p>{item.review}</p>}
          {show && <button type="button" className="outline-button" onClick={() => setOpen(show)}>Ver série</button>}
        </article>
      })}</div>}
    {open && <SeriesModal show={open} userId={viewerId} onClose={() => { setOpen(null); void data.reload() }} />}
  </>
}

function SeriesModal({ show, userId, onClose }: { show: Show; userId: string; onClose: () => void }) {
  const [info, setInfo] = useState(show)
  const [panel, setPanel] = useState<'show' | 'episode'>('show')
  const [season, setSeason] = useState(0)
  const [episode, setEpisode] = useState(0)
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [watched, setWatched] = useState<Key[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [r, w] = await Promise.all([
      db.from('series_ratings').select('*, profiles(display_name,avatar_url)').eq('series_id', show.id).order('updated_at', { ascending: false }),
      db.from('series_watched').select('*').eq('series_id', show.id).eq('user_id', userId),
    ])
    if (r.error || w.error) setError((r.error ?? w.error)!.message)
    setRows((r.data ?? []) as Row[])
    setWatched((w.data ?? []) as Key[])
  }, [show.id, userId])

  useEffect(() => { void load(); tmdb<Show>(`/tv/${show.id}`).then(setInfo).catch(() => {}) }, [load, show.id])
  useEffect(() => {
    setEpisodes([])
    if (!season) return
    let alive = true
    tmdb<{ episodes: Episode[] }>(`/tv/${show.id}/season/${season}`).then(d => { if (alive) setEpisodes(d.episodes) }).catch(() => {})
    return () => { alive = false }
  }, [season, show.id])

  const key: Key = panel === 'show' ? { series_id: show.id, season: 0, episode: 0 } : { series_id: show.id, season, episode }
  const ready = panel === 'show' || episode > 0
  const here = ready ? rows.filter(r => r.season === key.season && r.episode === key.episode) : []
  const mine = here.find(r => r.user_id === userId)
  const done = watched.some(w => w.season === key.season && w.episode === key.episode)

  async function toggleWatched() {
    const res = done
      ? await db.from('series_watched').delete().match({ ...key, user_id: userId })
      : await db.from('series_watched').insert({ ...key, user_id: userId })
    setError(res.error?.message ?? '')
    await load()
  }

  const select = { ...field, background: '#0b1830' }
  const image = poster(info.poster_path, 'w500')

  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}><div className="movie-modal">
    <button type="button" className="modal-close" onClick={onClose}>✕</button>
    <div className="movie-modal-cover" style={{ backgroundImage: `linear-gradient(0deg, #09142a 0%, rgba(9,20,42,.3) 82%), url(${backdrop(info.backdrop_path ?? null)})` }} />
    <div className="movie-modal-body">
      <div className="movie-modal-main">
        <div className="movie-modal-poster">{image && <img src={image} alt={info.name} />}</div>
        <div className="movie-modal-info">
          <span className="eyebrow">DETALHES DA SÉRIE</span><h2>{info.name}</h2>
          <div className="movie-modal-meta"><span>{info.first_air_date?.slice(0, 4)}</span><span>★ {info.vote_average?.toFixed(1) ?? '—'} TMDB</span></div>
          <p className="movie-overview">{info.overview || 'Sinopse não disponível.'}</p>
          {info.genres && <div className="genre-tags">{info.genres.map(g => <span key={g.id}>{g.name}</span>)}</div>}
        </div>
      </div>
      <div style={{ display: 'grid', gap: 12, marginTop: 20 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={chip(panel === 'show')} onClick={() => setPanel('show')}>Avaliar série inteira</button>
          <button type="button" style={chip(panel === 'episode')} onClick={() => setPanel('episode')}>Avaliar episódio</button>
        </div>
        {panel === 'episode' && <>
          <select style={select} value={season} onChange={e => { setSeason(Number(e.target.value)); setEpisode(0) }}>
            <option value={0}>Escolha a temporada</option>
            {info.seasons?.filter(s => s.season_number > 0).map(s => <option key={s.season_number} value={s.season_number}>{s.name}</option>)}
          </select>
          {season > 0 && <select style={select} value={episode} onChange={e => setEpisode(Number(e.target.value))}>
            <option value={0}>Escolha o episódio</option>
            {episodes.map(e => <option key={e.episode_number} value={e.episode_number}>{watched.some(w => w.season === season && w.episode === e.episode_number) ? '✓ ' : ''}{e.episode_number}. {e.name}</option>)}
          </select>}
        </>}
        {error && <p className="muted">{error}</p>}
        {ready && <>
          <button type="button" className={done ? 'outline-button selected-action' : 'primary-button'} onClick={toggleWatched}>{done ? '✓ Assistido' : 'Marcar como assistido'}</button>
          <Editor key={`${key.season}-${key.episode}-${mine ? 1 : 0}`} base={{ ...key, user_id: userId }} saved={mine} onSaved={load} />
          <h3>Avaliações · {where(key)}</h3>
          {here.length === 0 && <p className="muted">Ninguém avaliou ainda.</p>}
          {here.map(r => <div key={r.user_id}>
            <button type="button" onClick={() => { onClose(); openProfile(r.user_id) }} style={{ display: 'flex', alignItems: 'center', gap: 10, border: 0, padding: 0, background: 'none', color: 'inherit', cursor: 'pointer' }}>
              <PresenceAvatar userId={r.user_id}>{r.profiles?.avatar_url
                ? <img src={r.profiles.avatar_url} alt="" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
                : <span style={{ width: 40, height: 40, borderRadius: '50%', background: '#1b2c4d', display: 'grid', placeItems: 'center' }}>{r.profiles?.display_name?.[0] ?? '?'}</span>}</PresenceAvatar>
              <b>{r.profiles?.display_name ?? 'Usuário'}</b>{r.rating != null && <span>★ {Number(r.rating).toFixed(1)}</span>}
            </button>
            <p style={{ whiteSpace: 'pre-wrap' }}>{r.review}</p>
          </div>)}
        </>}
      </div>
    </div>
  </div></div>
}

function Editor({ base, saved, onSaved }: { base: Pick<Row, 'user_id' | 'series_id' | 'season' | 'episode'>; saved?: Row; onSaved: () => Promise<void> }) {
  const [rating, setRating] = useState(saved?.rating != null ? Number(saved.rating).toFixed(1) : '')
  const [review, setReview] = useState(saved?.review ?? '')
  const [message, setMessage] = useState('')

  async function save() {
    const { error } = await db.from('series_ratings').upsert({ ...base, rating: rating ? Number(rating) : null, review: review.trim() || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,series_id,season,episode' })
    setMessage(error ? `Erro: ${error.message}` : 'Salvo.')
    if (!error) await onSaved()
  }
  async function remove() {
    const { error } = await db.from('series_ratings').delete().match(base)
    if (error) { setMessage(`Erro: ${error.message}`); return }
    setRating(''); setReview(''); await onSaved()
  }

  return <div style={{ display: 'grid', gap: 10 }}>
    <StarRating label="Sua nota" value={rating} onChange={setRating} />
    <textarea style={field} rows={3} maxLength={2000} placeholder="Seu comentário" value={review} onChange={e => setReview(e.target.value)} />
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" style={chip(true)} disabled={!rating && !review.trim()} onClick={save}>Salvar</button>
      {saved && <button type="button" style={chip(false)} onClick={remove}>Apagar</button>}
    </div>
    {message && <p className="muted">{message}</p>}
  </div>
}
