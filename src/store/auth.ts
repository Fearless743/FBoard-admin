import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getAuthUser, getAuth, setAuth, setAuthUser, clearAuth, AUTH_EXPIRED_EVENT } from "@/lib/api";

export interface AuthUser {
  id: number;
  email: string;
  is_admin: boolean;
  is_staff: boolean;
  balance: number;
  commission_balance: number;
  transfer_enable: number;
  [k: string]: any;
}

interface AuthState {
  auth: string | null; // 完整 Authorization header 值（Bearer ...）
  user: AuthUser | null;
  isAuthenticated: boolean;
  setAuthData: (auth: string, user: AuthUser) => void;
  updateUser: (user: Partial<AuthUser>) => void;
  logout: () => void;
  hydrate: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      auth: getAuth(),
      user: getAuthUser(),
      isAuthenticated: !!getAuth(),
      setAuthData: (auth, user) => {
        setAuth(auth);
        setAuthUser(user);
        set({ auth, user, isAuthenticated: true });
      },
      updateUser: (patch) =>
        set((s) => {
          if (!s.user) return s;
          const next = { ...s.user, ...patch };
          setAuthUser(next);
          return { user: next };
        }),
      logout: () => {
        clearAuth();
        set({ auth: null, user: null, isAuthenticated: false });
      },
      hydrate: () => {
        const auth = getAuth();
        const user = getAuthUser();
        set({ auth, user, isAuthenticated: !!auth });
      },
    }),
    { name: "fboard-admin-auth-store" }
  )
);

// api 层检测到登录失效（401 / 未登录类 403）时派发该事件；
// 本模块同步登出状态，ProtectedRoute 随即回退登录页。
if (typeof window !== "undefined") {
  window.addEventListener(AUTH_EXPIRED_EVENT, () => {
    useAuthStore.getState().logout();
  });
}
