import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/use-auth";

// Clave del correo recordado en este dispositivo.
const REMEMBER_KEY = "gfp_remembered_email";
type PasswordCredentialCtor = new (data: { id: string; password: string }) => Credential;

// El correo se guarda en este dispositivo y la contraseña en el gestor de contraseñas del navegador
// (Chrome/Google, Safari/iCloud), nunca dentro de la app.
async function savePasswordInBrowser(email: string, password: string) {
  try {
    const P = (window as unknown as { PasswordCredential?: PasswordCredentialCtor }).PasswordCredential;
    if (P && navigator.credentials) await navigator.credentials.store(new P({ id: email, password }));
  } catch {
    // El navegador no permite guardar la contraseña desde la app.
  }
}

async function readPasswordFromBrowser(): Promise<{ id: string; password: string } | null> {
  try {
    if (!("PasswordCredential" in window) || !navigator.credentials) return null;
    const c = (await navigator.credentials.get({
      password: true,
      mediation: "optional",
    } as CredentialRequestOptions)) as (Credential & { password?: string }) | null;
    return c && c.password ? { id: c.id, password: c.password } : null;
  } catch {
    return null;
  }
}

function traducirErrorAuth(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Correo o contraseña incorrectos.";
  if (m.includes("email not confirmed")) return "Debes confirmar tu correo electrónico antes de iniciar sesión.";
  if (m.includes("already registered") || m.includes("already exists")) return "Ya existe una cuenta con ese correo. Inicia sesión para entrar.";
  if (m.includes("password should be at least")) return "La contraseña debe tener al menos 6 caracteres.";
  if (m.includes("weak") || m.includes("easy to guess")) return "Esa contraseña es muy común o fácil de adivinar. Elige una más segura.";
  if (m.includes("invalid email") || m.includes("unable to validate email")) return "Escribe un correo electrónico válido.";
  if (m.includes("rate limit") || m.includes("too many requests")) return "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
  return message;
}

const Auth = () => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState(() => localStorage.getItem(REMEMBER_KEY) || "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(() => !!localStorage.getItem(REMEMBER_KEY));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  useEffect(() => {
    if (!authLoading && user) {
      navigate("/", { replace: true });
    }
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (mode !== "login") return;
    const saved = localStorage.getItem(REMEMBER_KEY);
    if (!saved) return;
    let active = true;
    void readPasswordFromBrowser().then((c) => {
      if (!active || !c) return;
      setEmail(c.id || saved);
      setPassword(c.password);
    });
    return () => {
      active = false;
    };
  }, [mode]);

  const switchMode = (nextMode: "login" | "register") => {
    setMode(nextMode);
    setError("");
    setNotice("");
    setPassword("");
    setConfirmPassword("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Escribe tu correo electrónico.");
      return;
    }
    if (password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (mode === "register") {
      if (password !== confirmPassword) {
        setError("Las contraseñas no coinciden.");
        return;
      }
      setLoading(true);
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      if (signUpError) {
        setError(traducirErrorAuth(signUpError.message));
      } else if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setError("Ya existe una cuenta con ese correo. Inicia sesión para entrar.");
      } else if (data.session) {
        navigate("/", { replace: true });
      } else {
        setNotice("Cuenta creada. Revisa tu correo electrónico para confirmar tu cuenta y luego inicia sesión.");
        setPassword("");
        setConfirmPassword("");
        setMode("login");
      }
      setLoading(false);
      return;
    }

    setLoading(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (signInError) {
      setError(traducirErrorAuth(signInError.message));
    } else {
      if (rememberMe) {
        localStorage.setItem(REMEMBER_KEY, cleanEmail);
        await savePasswordInBrowser(cleanEmail, password);
      } else {
        localStorage.removeItem(REMEMBER_KEY);
      }
      navigate("/");
    }
    setLoading(false);
  };

  const inputClass =
    "w-full bg-input border border-border rounded-lg px-4 py-3 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary text-base";

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="bg-primary px-6 py-5 text-center">
          <h1 className="text-2xl font-bold text-primary-foreground">Gaming Fix</h1>
          <p className="text-primary-foreground/80 text-sm mt-1">
            {mode === "register" ? "Crea tu cuenta con espacio independiente" : "Inicia sesión para continuar"}
          </p>
        </div>

        <div role="tablist" aria-label="Modo de acceso" className="grid grid-cols-2 gap-1 p-1.5 bg-muted/40 border-b border-border">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchMode("login")}
            className={`py-2 rounded-lg text-sm font-semibold transition-colors ${mode === "login" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchMode("register")}
            className={`py-2 rounded-lg text-sm font-semibold transition-colors ${mode === "register" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            Crear cuenta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {notice && (
            <div role="status" className="bg-primary/15 border border-primary/40 text-foreground rounded-lg px-4 py-2.5 text-sm">
              {notice}
            </div>
          )}
          {error && (
            <div role="alert" className="bg-destructive/20 border border-destructive/50 text-destructive-foreground rounded-lg px-4 py-2 text-sm">
              {error}
            </div>
          )}
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Correo electrónico</label>
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              placeholder="tu@correo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Contraseña</label>
            <input
              type="password"
              name="password"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              minLength={6}
            />
          </div>

          {mode === "register" ? (
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Confirmar contraseña</label>
              <input
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                required
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
                minLength={6}
              />
            </div>
          ) : (
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => {
                  setRememberMe(e.target.checked);
                  if (!e.target.checked) localStorage.removeItem(REMEMBER_KEY);
                }}
                className="accent-primary w-4 h-4"
              />
              <span className="text-sm text-muted-foreground">Recordar correo y contraseña</span>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {loading ? "Cargando..." : mode === "register" ? "Crear Cuenta" : "Iniciar Sesión"}
          </button>

          <p className="text-center text-xs text-muted-foreground">
            {mode === "register"
              ? "Cada cuenta guarda sus propias órdenes, clientes, pagos y configuración."
              : "¿No tienes cuenta? Cambia a «Crear cuenta» para registrarte."}
          </p>
        </form>
      </div>
    </div>
  );
};

export default Auth;
