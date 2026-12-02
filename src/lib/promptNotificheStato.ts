// src/lib/promptNotificheStato.ts
//
// Ricorda, su questo dispositivo, cosa ha scelto l'utente per le notifiche push:
//   "chiesto"     = gli è già stata fatta la domanda al primo avvio;
//   "disattivato" = le ha spente lui dalle Impostazioni: non vanno riattivate da sole.

import AsyncStorage from "@react-native-async-storage/async-storage";

const CHIAVE = "push_prompt_stato_v1";

export type StatoPromptNotifiche = "chiesto" | "disattivato" | null;

export async function leggiStatoPromptNotifiche(): Promise<StatoPromptNotifiche> {
  try {
    const v = await AsyncStorage.getItem(CHIAVE);
    return v === "chiesto" || v === "disattivato" ? v : null;
  } catch {
    return null;
  }
}

export async function salvaStatoPromptNotifiche(stato: Exclude<StatoPromptNotifiche, null>): Promise<void> {
  try { await AsyncStorage.setItem(CHIAVE, stato); } catch { /* preferenza locale: se non si salva, si riprova */ }
}
