const LEGACY_CONFIG_KEY = "gamefixpro_config";
let activeConfigUserId: string | null = null;

function configKeyFor(userId: string | null = activeConfigUserId): string | null {
  return userId ? `${LEGACY_CONFIG_KEY}_${userId}` : null;
}

/** Asocia la caché local de configuración al usuario actual para aislar datos entre cuentas. */
export function setConfigUser(userId: string | null) {
  activeConfigUserId = userId;
  try {
    localStorage.removeItem(LEGACY_CONFIG_KEY);
  } catch {
    // ignore
  }
}

/** Datos del negocio que salen en las facturas, los mensajes y la página del cliente. */
export interface Negocio {
  nombre: string;
  direccion: string;
  telefono: string;
  web: string;
  correo: string;
  notaFactura: string;
}

export const negocioPorDefecto: Negocio = {
  nombre: "Super Mobile Tech Repair",
  direccion: "PR-185 Km 5.0, Campo Rico, Canóvanas",
  telefono: "787-500-1324",
  web: "reparaciondecelularespr.com",
  correo: "",
  notaFactura: "Presupuesto de servicio; no acredita pago ni sustituye una factura fiscal.",
};

export interface AppConfig {
  marcas: string[];
  modelosPorMarca: Record<string, string[]>;
  problemas: string[];
  estados: string[];
  coloresPreset: string[];
  accesoriosPreset: string[];
  negocio: Negocio;
}

const defaultConfig: AppConfig = {
  marcas: ["Sony", "Microsoft", "Nintendo"],
  modelosPorMarca: {
    Sony: ["PS5", "PS5 Digital", "PS4 Pro", "PS4 Slim", "PS4", "PS3"],
    Microsoft: ["Xbox Series X", "Xbox Series S", "Xbox One X", "Xbox One S", "Xbox One"],
    Nintendo: ["Nintendo Switch", "Nintendo Switch OLED", "Nintendo Switch Lite", "Wii U", "3DS"],
  },
  problemas: [
    "Solo Diagnóstico",
    "Mantenimiento",
    "No enciende",
    "Daño por líquido",
    "Sufrió caída",
    "Sobrecalentamiento",
    "Subida de luz",
    "Se apaga jugando",
    "Se apaga con juegos pesados",
    "Se congela/Freezes",
    "No lee discos",
    "Problemas de conexión",
  ],
  estados: ["PENDIENTE", "DIAGNÓSTICO", "EN REPARACIÓN", "REPARADO", "ENTREGADO"],
  coloresPreset: ["Negro", "Blanco", "Gris", "Azul", "Rojo", "Neón"],
  accesoriosPreset: ["1 Control", "2 Controles", "Dock", "Joy-Cons", "Cable HDMI", "Fuente de poder", "Ninguno"],
  negocio: negocioPorDefecto,
};

// Une lo guardado con los valores por defecto (también dentro de los datos del negocio).
function completar(guardado: Partial<AppConfig> | null | undefined): AppConfig {
  const g = guardado || {};
  return { ...defaultConfig, ...g, negocio: { ...negocioPorDefecto, ...(g.negocio || {}) } };
}

export function getNegocio(): Negocio {
  return getConfig().negocio;
}

export function getConfig(): AppConfig {
  const key = configKeyFor();
  if (!key) return completar(null);
  const data = localStorage.getItem(key);
  if (!data) return completar(null);
  try {
    return completar(JSON.parse(data));
  } catch {
    return completar(null);
  }
}

export function saveConfig(config: AppConfig) {
  const key = configKeyFor();
  if (!key) return;
  localStorage.setItem(key, JSON.stringify(config));
}

export function resetConfig(): AppConfig {
  const key = configKeyFor();
  if (key) localStorage.removeItem(key);
  return completar(null);
}

// Cloud sync: each registered user owns their own app_settings row.
import { supabase } from "@/integrations/supabase/client";

async function resolveUserId(userId?: string): Promise<string | null> {
  if (userId) {
    setConfigUser(userId);
    return userId;
  }
  if (activeConfigUserId) return activeConfigUserId;
  const { data } = await supabase.auth.getUser();
  const uid = data.user?.id ?? null;
  setConfigUser(uid);
  return uid;
}

export async function fetchRemoteConfig(userId?: string): Promise<AppConfig> {
  const uid = await resolveUserId(userId);
  if (!uid) return completar(null);
  const key = configKeyFor(uid)!;
  const { data, error } = await supabase.from("app_settings").select("config").eq("user_id", uid).maybeSingle();
  if (error || !data?.config) {
    const defaults = completar(null);
    try { localStorage.setItem(key, JSON.stringify(defaults)); } catch { /* ignore */ }
    return defaults;
  }
  const merged = completar(data.config as Partial<AppConfig>);
  try { localStorage.setItem(key, JSON.stringify(merged)); } catch { /* ignore */ }
  return merged;
}

export async function saveRemoteConfig(config: AppConfig, userId?: string): Promise<void> {
  const uid = await resolveUserId(userId);
  if (!uid) throw new Error("Debes iniciar sesión para guardar la configuración.");
  const payload = JSON.parse(JSON.stringify(config));
  const { error } = await supabase
    .from("app_settings")
    .upsert({ user_id: uid, config: payload, updated_by: uid, singleton_key: true }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}
