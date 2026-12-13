import { useState, useEffect, useCallback, type FormEvent } from "react";
import Admin from "./Admin";
import History from "./History";
import Dashboard from "./Dashboard";
import { api, expiry, SessionExpired } from "./api";
const expired = "Your session expired. Please log in again.";
function Brand() {
  return (
    <div className="brand">
      <span aria-hidden="true">✳</span> Encore
    </div>
  );
}
function Auth({
  notice,
  onLogin,
}: {
  notice: string;
  onLogin: (token: string) => void;
}) {
  const [register, setRegister] = useState(location.hash === "#register");
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    function navigate() {
      setRegister(location.hash === "#register");
    }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (register) await api("auth/register", { body });
      const { access_token } = await api<{ access_token: string }>(
        "auth/login",
        { body },
      );
      if (!(expiry(access_token) > Date.now())) throw new Error(expired);
      onLogin(access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <aside className="poster" aria-hidden="true">
        <Brand />
        <div className="sun" />
        <div className="arches" />
        <div className="pitch">
          Find your
          <br />
          next <em>live</em>
          <br />
          moment.
        </div>
        <span className="spark">✦</span>
        <div className="stub">
          ENCORE &nbsp; / &nbsp; ADMIT ONE <i />
        </div>
      </aside>
      <section className="grid place-items-center p-6">
        <div className="w-full max-w-sm">
          <div className="mobile">
            <Brand />
          </div>
          <h1>{register ? "Join Encore" : "Welcome back"}</h1>
          <p className="muted">
            {register
              ? "Create an account to discover live events."
              : "Log in to explore upcoming events."}
          </p>
          <form className="grid gap-5 my-7" onSubmit={submit}>
            <label>
              Email
              <input
                required
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <input
                required
                type="password"
                name="password"
                minLength={register ? 12 : 1}
                maxLength={256}
                autoComplete={register ? "new-password" : "current-password"}
                placeholder={
                  register ? "At least 12 characters" : "Enter your password"
                }
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Log in"}
            </button>
          </form>
          <p className="muted">
            {register ? "Already a member? " : "New to Encore? "}
            <button
              disabled={busy}
              onClick={() => {
                setError("");
                location.hash = register ? "login" : "register";
                setRegister(!register);
              }}
            >
              {register ? "Log in" : "Create account"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
export default function App() {
  const [token, setToken] = useState(() => {
    const stored = sessionStorage.getItem("token") || "";
    return expiry(stored) > Date.now() ? stored : "";
  });
  const [notice, setNotice] = useState(() =>
    !token && sessionStorage.getItem("token") ? expired : "",
  );
  const logout = useCallback((message = "") => {
    sessionStorage.removeItem("token");
    setToken("");
    setNotice(message);
    location.hash = "login";
  }, []);
  useEffect(() => {
    if (!token) {
      sessionStorage.removeItem("token");
      if (location.hash !== "#register") location.hash = "login";
      return;
    }
    const remaining = expiry(token) - Date.now();

    if (!["#bookings", "#admin"].includes(location.hash))
      location.hash = "events";
    const timer = setTimeout(() => logout(expired), remaining);
    return () => clearTimeout(timer);
  }, [token, logout]);
  if (!token)
    return (
      <Auth
        key={notice}
        notice={notice}
        onLogin={(value) => {
          sessionStorage.setItem("token", value);
          setToken(value);
        }}
      />
    );
  return <Member token={token} logout={logout} />;
}
function Member({
  token,
  logout,
}: {
  token: string;
  logout: (message?: string) => void;
}) {
  const [page, setPage] = useState(location.hash.slice(1) || "events");
  const [role, setRole] = useState<"admin" | "member" | "loading" | "error">(
    "loading",
  );
  useEffect(() => {
    const control = new AbortController();
    api<{ is_admin: boolean }>("auth/me", { token, signal: control.signal })
      .then((profile) => {
        if (!control.signal.aborted)
          setRole(profile.is_admin === true ? "admin" : "member");
      })
      .catch((err) => {
        if (control.signal.aborted) return;
        if (err instanceof SessionExpired) logout(expired);
        else setRole("error");
      });
    return () => control.abort();
  }, [token, logout]);
  const revoke = useCallback(() => setRole("member"), []);
  const history = page === "bookings";
  useEffect(() => {
    const sync = () => setPage(location.hash.slice(1));
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function navigate(next: string) {
    location.hash = next;
    setPage(next);
  }
  return (
    <>
      <header>
        <Brand />
        <nav aria-label="Account">
          <button
            aria-current={!history && page !== "admin" ? "page" : undefined}
            onClick={() => navigate("events")}
          >
            Events
          </button>
          <button
            aria-current={history ? "page" : undefined}
            onClick={() => navigate("bookings")}
          >
            My Bookings
          </button>
          {role === "admin" && (
            <button
              aria-current={page === "admin" ? "page" : undefined}
              onClick={() => navigate("admin")}
            >
              Admin
            </button>
          )}
        </nav>
        <button onClick={() => logout()}>Log out</button>
      </header>
      <main>
        {role === "error" && (
          <p role="alert">
            Could not check permissions.{" "}
            <button onClick={() => location.reload()}>Retry</button>
          </p>
        )}
        {page === "admin" ? (
          role === "admin" ? (
            <Admin revoke={revoke} token={token} logout={logout} />
          ) : role === "loading" ? (
            <p role="status">Checking access...</p>
          ) : role === "member" ? (
            <p role="alert">Administrator access required</p>
          ) : null
        ) : history ? (
          <History token={token} logout={logout} />
        ) : (
          <Dashboard token={token} logout={logout} />
        )}
      </main>
    </>
  );
}
