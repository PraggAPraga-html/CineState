import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { poster } from './lib/tmdb'
import { StarRating } from './App'

const db = supabase!
type Show = { id: number; name: string; poster_path: string | null; overview?: string; seasons?: { season_number: number; name: string }[] }
type Episode = { episode_number: number; name: string }
type Row = { user_id: string; series_id: number; season: number; episode: number; rating: number | null; review: string | null; profiles?: { display_name: string } | null }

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

  if (open) return <Detail key={open.id} show={open} userId={userId} onBack={() => setOpen(null)} />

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
  </div>
}

function Detail({ show, userId, onBack }: { show: Show; userId: string; onBack: () => void }) {
  const [info, setInfo] = useState(show)
  const [season, setSeason] = useState(0)
  const [episode, setEpisode] = useState(0)
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [rows, setRows] = useState<Row[]>([])

  const load = useCallback(async () => {
    const { data } = await db.from('series_ratings').select('*, profiles(display_name)').eq('series_id', show.id).order('updated_at', { ascending: false })
    setRows((data ?? []) as Row[])
  }, [show.id])

  useEffect(() => { void load(); tmdb<Show>(`/tv/${show.id}`).then(setInfo).catch(() => {}) }, [load, show.id])
  useEffect(() => {
    setEpisodes([])
    if (!season) return
    let alive = true
    tmdb<{ episodes: Episode[] }>(`/tv/${show.id}/season/${season}`).then(d => { if (alive) setEpisodes(d.episodes) }).catch(() => {})
    return () => { alive = false }
  }, [season, show.id])

  const ready = season === 0 || episode > 0
  const here = rows.filter(r => r.season === season && r.episode === episode)

  return <div style={{ display: 'grid', gap: 14 }}>
    <button type="button" style={chip(false)} onClick={onBack}>← Voltar</button>
    <h1>{info.name}</h1>
    <p className="muted">{info.overview}</p>
    <select style={{ ...field, background: '#0b1830' }} value={season} onChange={e => { setSeason(Number(e.target.value)); setEpisode(0) }}>
      <option value={0}>Série inteira</option>
      {info.seasons?.filter(s => s.season_number > 0).map(s => <option key={s.season_number} value={s.season_number}>{s.name}</option>)}
    </select>
    {season > 0 && <select style={{ ...field, background: '#0b1830' }} value={episode} onChange={e => setEpisode(Number(e.target.value))}>
      <option value={0}>Escolha o episódio</option>
      {episodes.map(e => <option key={e.episode_number} value={e.episode_number}>{e.episode_number}. {e.name}</option>)}
    </select>}
    {ready && <>
      <Editor key={`${season}-${episode}-${here.find(r => r.user_id === userId) ? 1 : 0}`} base={{ user_id: userId, series_id: show.id, season, episode }} saved={here.find(r => r.user_id === userId)} onSaved={load} />
      <h2>Avaliações</h2>
      {here.length === 0 && <p className="muted">Ninguém avaliou ainda.</p>}
      {here.map(r => <div key={r.user_id}><b>{r.profiles?.display_name ?? 'Usuário'}</b>{r.rating != null && ` · ★ ${Number(r.rating).toFixed(1)}`}<p>{r.review}</p></div>)}
    </>}
  </div>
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
