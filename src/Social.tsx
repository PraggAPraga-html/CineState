import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent, type CSSProperties } from 'react'
import { supabase } from './lib/supabase'
import { getMovies, isTmdbConfigured, poster } from './lib/tmdb'
import type { Movie, Profile } from './types'

const db = supabase!
export type Friendship = { requester: string; addressee: string; status: 'pending' | 'accepted' }
const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }

function Pic({ p, size = 'sm' }: { p: Profile; size?: 'sm' | 'lg' }) {
  return <div className={`avatar avatar-${size}`}>{p.avatar_url ? <img src={p.avatar_url} alt="" /> : <span>{(p.display_name || p.username).slice(0, 1).toUpperCase()}</span>}</div>
}

export function SocialPage({ userId, me, onOpen, onBack, onOpenMovie, onChange, notify }: {
  userId: string; me: string; onOpen: (id: string) => void; onBack: () => void; onOpenMovie: (m: Movie) => void; onChange: () => void; notify: (m: string) => void
}) {
  const [links, setLinks] = useState<Friendship[]>([])
  const [people, setPeople] = useState<Profile[]>([])
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Profile[] | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [movies, setMovies] = useState<Movie[] | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await db.from('friendships').select('*')
    if (error) { notify('Não foi possível carregar amizades. O SQL social.sql foi executado?'); return }
    const list = (data ?? []) as Friendship[]
    setLinks(list)
    const ids = list.map(f => f.requester === me ? f.addressee : f.requester)
    const res = ids.length ? await db.from('profiles').select('*').in('id', ids) : { data: [] }
    setPeople((res.data ?? []) as Profile[])
  }, [me, notify])
  useEffect(() => { void load() }, [load])

  useEffect(() => {
    let alive = true
    setProfile(null); setMovies(null)
    if (!userId) return
    async function open() {
      const { data } = await db.from('profiles').select('*').eq('id', userId).maybeSingle()
      if (!alive) return
      if (!data) { notify('Perfil não encontrado.'); return }
      setProfile(data as Profile)
      const res = await db.rpc('get_watched', { p_user: userId })
      if (res.error) notify('Não foi possível carregar os filmes deste perfil.')
      const ids = ((res.data ?? []) as { tmdb_id: number }[]).map(r => r.tmdb_id)
      const found = isTmdbConfigured ? await getMovies(ids) : []
      if (alive) setMovies(found)
    }
    void open()
    return () => { alive = false }
  }, [userId, notify])

  async function search(e: FormEvent) {
    e.preventDefault()
    const term = query.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()
    if (!term) return
    const { data, error } = await db.from('profiles').select('*').ilike('username', `${term.replace(/_/g, '\\_')}%`).limit(20)
    if (error) notify(error.message)
    setResults((data ?? []) as Profile[])
  }

  async function act(kind: 'add' | 'accept' | 'remove', other: string) {
    const link = links.find(f => f.requester === other || f.addressee === other)
    if (kind === 'remove' && link?.status === 'accepted' && !window.confirm('Desfazer a amizade?')) return
    const res = kind === 'add' ? await db.from('friendships').insert({ requester: me, addressee: other }).select()
      : kind === 'accept' ? await db.from('friendships').update({ status: 'accepted' }).eq('requester', other).eq('addressee', me).select()
      : await db.from('friendships').delete().eq('requester', link?.requester ?? me).eq('addressee', link?.addressee ?? other).select()
    if (res.error || !res.data?.length) notify('Não foi possível concluir. Atualize a página.')
    else notify(kind === 'add' ? 'Solicitação enviada!' : kind === 'accept' ? 'Agora vocês são amigos!' : 'Feito.')
    await load(); onChange()
  }

  function actions(id: string) {
    if (id === me) return null
    const link = links.find(f => f.requester === id || f.addressee === id)
    if (!link) return <button className="primary-button" onClick={() => void act('add', id)}>Adicionar amigo</button>
    if (link.status === 'accepted') return <button className="outline-button" onClick={() => void act('remove', id)}>Desfazer amizade</button>
    if (link.requester === me) return <button className="outline-button" onClick={() => void act('remove', id)}>Cancelar solicitação</button>
    return <div style={row}><button className="primary-button" onClick={() => void act('accept', id)}>Aceitar</button><button className="outline-button" onClick={() => void act('remove', id)}>Recusar</button></div>
  }

  const list = (title: string, items: Profile[], empty: string) => <section className="section-block">
    <div className="section-heading"><h2>{title}</h2></div>
    {items.length ? items.map(p => <div key={p.id} style={{ ...row, justifyContent: 'space-between', marginBottom: 10 }}>
      <button className="member-pill" style={{ color: 'inherit', textAlign: 'left' }} onClick={() => onOpen(p.id)}><Pic p={p} /><div><b>{p.display_name}</b><span>@{p.username}</span></div></button>{actions(p.id)}
    </div>) : <p className="muted">{empty}</p>}
  </section>

  const byStatus = (test: (f: Friendship) => boolean) => people.filter(p => links.some(f => (f.requester === p.id || f.addressee === p.id) && test(f)))

  if (userId) return <div className="page-stack">
    <button className="back-link" onClick={onBack}>← Voltar</button>
    {!profile ? <p className="muted">Carregando perfil...</p> : <>
      <section className="profile-hero"><Pic p={profile} size="lg" /><div className="profile-hero-info"><h2>{profile.display_name}</h2><span>@{profile.username}</span><p>{profile.bio || 'Ainda não escreveu uma bio.'}</p></div></section>
      {actions(profile.id)}
      <section className="section-block"><div className="section-heading"><h2>Filmes assistidos{movies ? ` (${movies.length})` : ''}</h2></div>
        {!movies ? <p className="muted">Carregando filmes...</p> : movies.length ? <div className="movie-grid">{movies.map(m => <button key={m.id} className="movie-card" onClick={() => onOpenMovie(m)}><div className="poster-wrap">{poster(m.poster_path) ? <img src={poster(m.poster_path)!} alt="" loading="lazy" /> : <div className="poster-fallback"><span>{m.title}</span></div>}</div><b>{m.title}</b></button>)}</div> : <p className="muted">Nenhum filme ainda.</p>}
      </section></>}
  </div>

  return <div className="page-stack">
    <button className="back-link" onClick={onBack}>← Voltar</button>
    <form className="inline-form-card" onSubmit={e => void search(e)}><label>Buscar pessoa pelo @<input value={query} onChange={e => setQuery(e.target.value)} placeholder="@usuario" autoCapitalize="none" /></label><button className="primary-button">Buscar</button></form>
    {results && list('Resultados', results, 'Ninguém encontrado com esse @.')}
    {list('Solicitações recebidas', byStatus(f => f.status === 'pending' && f.addressee === me), 'Nenhuma solicitação nova.')}
    {list('Amigos', byStatus(f => f.status === 'accepted'), 'Você ainda não adicionou ninguém.')}
    {list('Solicitações enviadas', byStatus(f => f.status === 'pending' && f.requester === me), 'Nenhuma pendente.')}
  </div>
}

export function AvatarCropper({ file, onDone, onCancel }: { file: File; onDone: (b: Blob) => void; onCancel: () => void }) {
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
    image.onerror = () => { window.alert('Não foi possível abrir essa imagem.'); onCancel() }
    image.src = url
    return () => { image.onload = null; image.onerror = null; URL.revokeObjectURL(url) }
  }, [file])
  useEffect(() => {
    const c = canvas.current, ctx = c?.getContext('2d')
    if (!c || !ctx || !img) return
    const rad = angle * Math.PI / 180
    const scale = c.width * (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad))) / Math.min(img.width, img.height) * zoom
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#071225'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.translate(c.width / 2 + pos.x, c.height / 2 + pos.y); ctx.rotate(rad); ctx.scale(scale, scale)
    ctx.drawImage(img, -img.width / 2, -img.height / 2)
  }, [img, zoom, angle, pos])
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return
    const k = e.currentTarget.width / e.currentTarget.clientWidth
    const dx = (e.clientX - drag.current.x) * k, dy = (e.clientY - drag.current.y) * k
    drag.current = { x: e.clientX, y: e.clientY }
    setPos(p => ({ x: p.x + dx, y: p.y + dy }))
  }
  return <div style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(1,7,17,.92)', display: 'grid', placeItems: 'center', padding: 16, overflow: 'auto' }}>
    <div className="inline-form-card" style={{ width: 'min(100%, 340px)' }}>
      <b>Ajuste sua foto (arraste para posicionar)</b>
      <canvas ref={canvas} width={512} height={512} style={{ width: '100%', borderRadius: '50%', touchAction: 'none', cursor: 'grab' }}
        onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} />
      <label>Zoom<input type="range" min="1" max="4" step="0.05" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
      <label>Ângulo ({angle}°)<input type="range" min="-180" max="180" value={angle} onChange={e => setAngle(Number(e.target.value))} /></label>
      <div style={row}><button type="button" className="primary-button" disabled={!img} onClick={() => canvas.current?.toBlob(b => b && onDone(b), 'image/jpeg', 0.9)}>Usar foto</button><button type="button" className="outline-button" onClick={onCancel}>Cancelar</button></div>
    </div>
  </div>
}
