import type { Movie } from '../types'

const API_KEY = import.meta.env.VITE_TMDB_API_KEY as string | undefined
const BASE = 'https://api.themoviedb.org/3'
export const IMG = 'https://image.tmdb.org/t/p'
export const isTmdbConfigured = Boolean(API_KEY && !API_KEY.includes('SUA_CHAVE'))

async function request<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  if (!API_KEY) throw new Error('Adicione VITE_TMDB_API_KEY no arquivo .env.local para carregar o catálogo.')
  const url = new URL(`${BASE}${path}`)
  url.searchParams.set('api_key', API_KEY)
  url.searchParams.set('language', 'pt-BR')
  url.searchParams.set('region', 'BR')
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value))
  })
  const response = await fetch(url)
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`TMDB (${response.status}): ${body.slice(0, 180)}`)
  }
  return response.json() as Promise<T>
}

export async function getTrending(): Promise<Movie[]> {
  const data = await request<{ results: Movie[] }>('/trending/movie/week')
  return data.results ?? []
}

export async function getPopular(): Promise<Movie[]> {
  const data = await request<{ results: Movie[] }>('/movie/popular', { page: 1 })
  return data.results ?? []
}

export async function getTopRated(): Promise<Movie[]> {
  const data = await request<{ results: Movie[] }>('/movie/top_rated', { page: 1 })
  return data.results ?? []
}

export async function searchMovies(query: string): Promise<Movie[]> {
  const data = await request<{ results: Movie[] }>('/search/movie', { query, include_adult: 'false', page: 1 })
  return data.results ?? []
}


export type TmdbPerson = { id: number; name: string; known_for_department?: string }

export async function searchPeople(query: string): Promise<TmdbPerson[]> {
  const data = await request<{ results: TmdbPerson[] }>('/search/person', { query, include_adult: 'false', page: 1 })
  return data.results ?? []
}

export async function getPersonMovies(personId: number): Promise<Movie[]> {
  const data = await request<{ crew: Movie[]; cast: Movie[] }>(`/person/${personId}/movie_credits`)
  const credits = [...(data.crew ?? []), ...(data.cast ?? [])]
  const unique = new Map<number, Movie>()
  credits.forEach(movie => unique.set(movie.id, movie))
  return [...unique.values()]
}

export async function discoverMovies(options: { genre?: number; year?: string; sort?: string; page?: number } = {}): Promise<Movie[]> {
  const data = await request<{ results: Movie[] }>('/discover/movie', {
    with_genres: options.genre,
    primary_release_year: options.year,
    sort_by: options.sort ?? 'popularity.desc',
    'vote_count.gte': options.sort === 'vote_average.desc' ? 200 : undefined,
    'primary_release_date.lte': options.sort === 'primary_release_date.desc' ? today() : undefined,
    page: options.page ?? 1,
    include_adult: 'false',
  })
  return data.results ?? []
}

// Séries usam o ID negativo, para não colidir com filmes nas listas e nos grupos.
export async function getMovie(id: number): Promise<Movie> {
  if (id < 0) {
    const tv = await request<Movie & { name: string; original_name?: string; first_air_date?: string; created_by?: { id: number; name: string }[] }>(`/tv/${-id}`, { append_to_response: 'credits' })
    return { ...tv, id, title: tv.name, original_title: tv.original_name, release_date: tv.first_air_date, credits: { cast: tv.credits?.cast, crew: tv.created_by?.map(p => ({ ...p, job: 'Director' })) } }
  }
  return request<Movie>(`/movie/${id}`, { append_to_response: 'credits' })
}

export async function getGenres(): Promise<{ id: number; name: string }[]> {
  const data = await request<{ genres: { id: number; name: string }[] }>('/genre/movie/list')
  return data.genres ?? []
}

export function poster(path: string | null, size = 'w342'): string | null {
  return path ? `${IMG}/${size}${path}` : null
}

export function backdrop(path: string | null, size = 'w1280'): string | null {
  return path ? `${IMG}/${size}${path}` : null
}

// Carrega muitos filmes em lotes, sem cortar a lista nem estourar o limite da API.
export async function getMovies(ids: number[]): Promise<Movie[]> {
  const movies: Movie[] = []
  for (let i = 0; i < ids.length; i += 10) {
    const rows = await Promise.allSettled(ids.slice(i, i + 10).map(id => getMovie(id)))
    rows.forEach((row, j) => movies.push(row.status === 'fulfilled' ? row.value : { id: ids[i + j], title: `Filme #${ids[i + j]}`, poster_path: null, backdrop_path: null }))
  }
  return movies
}

export function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
