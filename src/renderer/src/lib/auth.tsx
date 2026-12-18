import { createContext, useContext } from 'react'
import type { User } from '@shared/types'

export interface AuthCtx { user: User; logout: () => void; editProfile: () => void }
export const AuthContext = createContext<AuthCtx | null>(null)
export const useAuth = (): AuthCtx => useContext(AuthContext)!
/** Le rôle « lecture seule » masque les boutons de modification (le serveur les refuse de toute façon). */
export const useCanWrite = (): boolean => useAuth().user.role !== 'lecteur'
