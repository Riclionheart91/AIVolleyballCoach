// src/lib/orarioCertificati.ts
//
// Orario (ora italiana) a cui l'utente riceve la notifica push sui certificati medici.
// Salvato in preferenze_notifiche (tipo 'certificati', colonna orario_minuti) tramite l'RPC imposta_orario_certificati.
// Se non c'è una scelta, vale l'orario predefinito: 09:00. La notifica non arriva mai di sabato e domenica.

import { supabaseClient } from "@/src/lib/supabase";

/** Minuti dalla mezzanotte: 540 = 09:00. */
export const ORARIO_CERTIFICATI_DEFAULT = 540;
export const ORARIO_CERTIFICATI_MIN = 6 * 60;
export const ORARIO_CERTIFICATI_MAX = 22 * 60;
export const ORARIO_CERTIFICATI_PASSO = 15;

/** 540 -> "09:00". */
export function formattaOrario(minuti: number): string {
  const m = Math.max(0, Math.min(1439, Math.round(minuti)));
  const ore = Math.floor(m / 60);
  const min = m % 60;
  return `${String(ore).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Legge l'orario scelto dall'utente. Non lancia mai: se manca o la lettura fallisce restituisce il predefinito. */
export async function leggiOrarioCertificati(): Promise<number> {
  try {
    const { data, error } = await supabaseClient
      .from("preferenze_notifiche")
      .select("orario_minuti")
      .eq("tipo", "certificati")
      .maybeSingle();
    if (error || !data) return ORARIO_CERTIFICATI_DEFAULT;
    const v = (data as { orario_minuti: number | null }).orario_minuti;
    return typeof v === "number" && v >= 0 && v <= 1439 ? v : ORARIO_CERTIFICATI_DEFAULT;
  } catch {
    return ORARIO_CERTIFICATI_DEFAULT;
  }
}

/** Salva l'orario (multiplo di 15 minuti). Lancia un Error leggibile se non riesce. */
export async function salvaOrarioCertificati(minuti: number): Promise<void> {
  const { error } = await supabaseClient.rpc("imposta_orario_certificati", { p_minuti: Math.round(minuti) });
  if (error) throw new Error("Impossibile salvare l'orario: riprova tra poco.");
}
