import { useSyncExternalStore } from 'react'
import { chatApi, ChatError, type ChatUser } from '../components/chat/api'

export interface AuthState {
  user: ChatUser | null
  loading: boolean
}

let state: AuthState = { user: null, loading: true }
const listeners = new Set<() => void>()
let booted = false

function emit(next: AuthState) {
  state = next
  listeners.forEach((fn) => fn())
}

export async function refreshAuth(): Promise<ChatUser | null> {
  try {
    const user = await chatApi<ChatUser>('/me')
    emit({ user, loading: false })
    return user
  } catch (e) {
    if (e instanceof ChatError && e.status === 401) {
      emit({ user: null, loading: false })
      return null
    }
    emit({ user: state.user, loading: false })
    return state.user
  }
}

export function useAuthStore(): AuthState {
  if (!booted) {
    booted = true
    void refreshAuth()
  }
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

export const authActions = {
  setUser(user: ChatUser | null) {
    emit({ user, loading: false })
  },
  async login(username: string, password: string): Promise<ChatUser> {
    const user = await chatApi<ChatUser>('/login', { username, password })
    emit({ user, loading: false })
    return user
  },
  async register(username: string, password: string, displayName?: string): Promise<ChatUser> {
    const user = await chatApi<ChatUser>('/register', { username, password, displayName })
    emit({ user, loading: false })
    return user
  },
  async logout(): Promise<void> {
    await chatApi('/logout', {})
    emit({ user: null, loading: false })
  },
  async updateProfile(patch: Partial<ChatUser>): Promise<ChatUser> {
    const user = await chatApi<ChatUser>('/me', patch, 'PATCH')
    emit({ user, loading: false })
    return user
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await chatApi('/me/password', { currentPassword, newPassword })
  },
  async deleteAccount(): Promise<void> {
    await chatApi('/me', undefined, 'DELETE')
    emit({ user: null, loading: false })
  },
}
