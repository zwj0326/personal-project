"use client"

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react"

interface User {
  id: number
  username: string
  email: string
  role: "user" | "admin" | "auctioneer"
  wallet_address: string | null
  kyc_status?: "none" | "pending" | "approved" | "rejected"
}

interface AuthContextType {
  user: User | null
  isLoggedIn: boolean
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (
    username: string,
    email: string,
    password: string,
    role?: "user" | "admin" | "auctioneer"
  ) => Promise<void>
  logout: () => Promise<void>
  updateWalletAddress: (address: string) => void
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoggedIn: false,
  isLoading: true,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  updateWalletAddress: () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Check session on mount
  useEffect(() => {
    async function checkSession() {
      try {
        const res = await fetch("/api/auth/me")
        const data = await res.json()
        if (data.success && data.user) {
          setUser(data.user)
        }
      } catch {
        // Not logged in
      } finally {
        setIsLoading(false)
      }
    }
    checkSession()
  }, [])

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json()
      if (!data.success) {
        throw new Error(data.error || "登录失败")
      }
      setUser(data.user)
    },
    []
  )

  const register = useCallback(
    async (
      username: string,
      email: string,
      password: string,
      role: "user" | "admin" | "auctioneer" = "user"
    ) => {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, email, password, role }),
      })
      const data = await res.json()
      if (!data.success) {
        throw new Error(data.error || "注册失败")
      }
      setUser(data.user)
    },
    []
  )

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } catch {
      // ignore
    }
    setUser(null)
  }, [])

  const updateWalletAddress = useCallback(
    (address: string) => {
      if (user) {
        setUser({ ...user, wallet_address: address })
      }
    },
    [user]
  )

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoggedIn: !!user,
        isLoading,
        login,
        register,
        logout,
        updateWalletAddress,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
