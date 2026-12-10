import { toast } from "sonner";
import i18n from "@/lib/i18n";

const API_PREFIX = "/api/v2";
const STORAGE_AUTH = "fboard-admin-auth";
const STORAGE_USER = "fboard-admin-user";
const AUTH_STORE_KEY = "fboard-admin-auth-store";

/** 登录失效事件：api 层无法直接引用 zustand store（循环依赖），
 *  改为派发该事件，由 store/auth.ts 监听后同步登出状态，
 *  ProtectedRoute 随即回退到 /login。 */
export const AUTH_EXPIRED_EVENT = "fboard:auth-expired";

export function getSecurePath(): string {
  return window.settings?.secure_path || "";
}

export function getAuth(): string | null {
  return localStorage.getItem(STORAGE_AUTH);
}

export function setAuth(token: string) {
  // 新凭据写入即视为新会话，重置「已提示过期」去重标记
  authExpiredNotified = false;
  localStorage.setItem(STORAGE_AUTH, token);
}

export function clearAuth() {
  localStorage.removeItem(STORAGE_AUTH);
  localStorage.removeItem(STORAGE_USER);
  // zustand persist 的整表状态也一并清掉，避免残留 isAuthenticated=true
  localStorage.removeItem(AUTH_STORE_KEY);
}

export function setAuthUser(user: any) {
  localStorage.setItem(STORAGE_USER, JSON.stringify(user));
}

export function getAuthUser(): any | null {
  try {
    const raw = localStorage.getItem(STORAGE_USER);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function tt(key: string, fallback: string): string {
  const value = i18n.t(key);
  return !value || value === key ? fallback : value;
}

function translateErrorMsg(msg: string): string {
  const map: Record<string, string> = {
    Unauthorized: tt("common.http.unauthorized", "未授权，请重新登录"),
    "email or password is incorrect": tt(
      "common.http.invalidCredentials",
      "邮箱或密码错误",
    ),
    "Email or password is incorrect": tt(
      "common.http.invalidCredentials",
      "邮箱或密码错误",
    ),
    "The given data was invalid": tt(
      "common.http.invalidData",
      "提交的数据有误，请检查输入",
    ),
    操作成功: tt("common.http.success", "操作成功"),
  };
  return map[msg] || msg;
}

function loginExpiredMsg(): string {
  return tt("common.http.loginExpiredRelogin", "登录已过期，请重新登录");
}

/** 并发请求同时失效时只提示一次，避免多条 toast 与重复跳转 */
let authExpiredNotified = false;

type HandledError = Error & { __handled?: boolean };

function handledError(msg: string): HandledError {
  const err = new Error(msg) as HandledError;
  err.__handled = true;
  return err;
}

/** 路由为 HashRouter，登录路由在 location.hash（#/login）而非 pathname */
function isOnLoginRoute(): boolean {
  return (
    /^#\/login(\?|$|\/)/.test(location.hash) ||
    location.pathname.includes(`/${getSecurePath()}/login`)
  );
}

function isLoginRequest(url: string): boolean {
  return (
    url.includes("/passport/auth/login") ||
    url.includes("/passport/auth/token2Login")
  );
}

/** 仅「未登录/会话失效」类错误触发回退；真正的权限不足（403 + 业务文案）只提示不跳走 */
function isAuthFailure(status: number, msg: string): boolean {
  if (status === 401) return true;
  if (status !== 403) return false;
  return /unauthorized|未登录|登录已过期|登陆已过期|账号信息已过期|授权失败[，,].*登录/i.test(
    msg,
  );
}

/**
 * 登录失效统一处理：清凭据 → 通知 store 同步登出（ProtectedRoute 跳 /login），
 * 300ms 后若仍未到达登录路由（页面不在 ProtectedRoute 内等场景）再兜底改 hash。
 */
function handleAuthExpired(): void {
  clearAuth();
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  if (isOnLoginRoute()) return;
  if (!authExpiredNotified) {
    authExpiredNotified = true;
    toast.error(loginExpiredMsg());
  }
  setTimeout(() => {
    if (!isOnLoginRoute()) location.hash = "#/login";
  }, 300);
}

/** HTTP 错误统一出口：已在其中 toast/跳转的错误打标 __handled，catch 层不再重复提示 */
function httpError(status: number, msg: string, url: string): HandledError {
  if (isAuthFailure(status, msg) && !isLoginRequest(url) && !isOnLoginRoute()) {
    handleAuthExpired();
  } else if (status !== 404 && status !== 422) {
    toast.error(translateErrorMsg(msg));
  }
  return handledError(msg);
}

function extractMsg(json: any, status: number): string {
  const msg = json?.message || json?.error?.message;
  return typeof msg === "string" && msg ? msg : `HTTP ${status}`;
}

async function unwrapResponse<T>(
  res: Response,
  url: string,
  autoUnwrapDataObject: boolean,
): Promise<T> {
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    if (!res.ok) throw httpError(res.status, `HTTP ${res.status}`, url);
    return text as any;
  }

  if (!res.ok) {
    throw httpError(res.status, extractMsg(json, res.status), url);
  }

  // 请求成功说明会话仍然有效，允许下一次失效再次提示
  authExpiredNotified = false;

  // Compat: passport-style { status: "success", data, message }
  // ApiResponse::fail 以业务码前三位作 HTTP 状态（如 401001→401），
  // 但 2xx 业务码的失败（如登录失败 200201）会以 HTTP 200 返回，需在此拦截；
  // 若失败文案本身是未登录/过期类，同样触发回退登录页。
  if (typeof json === "object" && json !== null && "status" in json && "data" in json) {
    if (json.status !== "success") {
      const msg =
        typeof json.message === "string" && json.message
          ? json.message
          : tt("common.http.requestFailed", "请求失败");
      if (
        isAuthFailure(403, msg) &&
        !isLoginRequest(url) &&
        !isOnLoginRoute()
      ) {
        handleAuthExpired();
      } else {
        toast.error(translateErrorMsg(msg));
      }
      throw handledError(msg);
    }
    return json.data as T;
  }

  // Auto-unwrap { data: X } wrapper
  if (
    autoUnwrapDataObject &&
    typeof json === "object" &&
    json !== null &&
    "data" in json &&
    json.data &&
    typeof json.data === "object" &&
    !Array.isArray(json.data)
  ) {
    return json.data as T;
  }

  return json as T;
}

/** 网络层错误的统一提示出口；已处理过的错误（__handled）直接透传，避免重复 toast */
function rethrowWithToast(err: any): never {
  if (!(err as HandledError)?.__handled) {
    const msg = err?.message || tt("common.http.networkError", "网络错误");
    if (msg !== loginExpiredMsg()) {
      toast.error(translateErrorMsg(msg));
    }
  }
  throw err;
}

async function request<T = any>(method: string, url: string, body?: any, params?: any): Promise<T> {
  const query = params ? "?" + new URLSearchParams(params).toString() : "";
  const auth = getAuth();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers["Authorization"] = auth;

  try {
    const res = await fetch(`${API_PREFIX}${url}${query}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    return await unwrapResponse<T>(res, url, true);
  } catch (err: any) {
    return rethrowWithToast(err);
  }
}

export async function get<T = any>(url: string, params?: any): Promise<T> {
  return request<T>("GET", url, undefined, params);
}

export async function post<T = any>(url: string, data?: any): Promise<T> {
  return request<T>("POST", url, data);
}

/** 上传文件（FormData），不设置 JSON Content-Type */
export async function upload<T = any>(url: string, formData: FormData): Promise<T> {
  const auth = getAuth();
  const headers: Record<string, string> = {};
  if (auth) headers["Authorization"] = auth;

  try {
    const res = await fetch(`${API_PREFIX}${url}`, {
      method: "POST",
      headers,
      body: formData,
    });
    return await unwrapResponse<T>(res, url, false);
  } catch (err: any) {
    return rethrowWithToast(err);
  }
}
