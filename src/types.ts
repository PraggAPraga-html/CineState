export type Profile = {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  bio: string | null
  onboarded: boolean
  created_at?: string
}

export type Movie = {
  id: number
  title: string
  original_title?: string
  overview?: string
  poster_path: string | null
  backdrop_path: string | null
  release_date?: string
  vote_average?: number
  vote_count?: number
  popularity?: number
  genre_ids?: number[]
  genres?: { id: number; name: string }[]
  runtime?: number
  credits?: {
    cast?: { id: number; name: string; character: string; profile_path: string | null }[]
    crew?: { id: number; name: string; job: string }[]
  }
}

export type PersonalMovie = {
  tmdb_id: number
  watched_at: string
  personal_rating: number | null
  review: string | null
  is_favorite: boolean
}

export type WatchlistMovie = { tmdb_id: number; added_at: string }

export type CineGroup = {
  id: string
  name: string
  description: string | null
  image_url: string | null
  invite_code: string
  owner_id: string
  created_at: string
  role?: string
  member_count?: number
}

export type GroupMember = {
  group_id: string
  user_id: string
  role: string
  joined_at: string
  profile?: Profile
}

export type GroupMovie = {
  group_id: string
  tmdb_id: number
  added_by: string
  status: 'watchlist' | 'watched'
  created_at: string
}

export type GroupRating = {
  group_id: string
  tmdb_id: number
  user_id: string
  rating: number
  review: string | null
  rated_at: string
  profile?: Profile
}

export type Tab = 'home' | 'explore' | 'series' | 'lists' | 'groups' | 'profile'
