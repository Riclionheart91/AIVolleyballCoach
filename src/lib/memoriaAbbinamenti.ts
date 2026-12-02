// src/lib/memoriaAbbinamenti.ts
//
// Ricorda, per squadra e su questo dispositivo, gli abbinamenti "campo dell'anagrafica -> colonna del file" che
// l'utente ha scelto a mano nell'importazione, così alla prossima non deve rifarli. Salva solo le scelte cambiate a mano:
// il resto continua a essere proposto in automatico. `null` = "Nessuna corrispondenza" scelto di proposito.

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AbbinamentiSalvati, CampoImportabile } from "@/src/services/importWizard";

const chiave = (teamId: string) => `import_atlete_abbinamenti_v1_${teamId}`;

export async function leggiAbbinamentiSalvati(teamId: string): Promise<AbbinamentiSalvati> {
  try {
    const grezzo = await AsyncStorage.getItem(chiave(teamId));
    if (!grezzo) return {};
    const dati = JSON.parse(grezzo) as unknown;
    if (!dati || typeof dati !== "object") return {};
    const pulito: AbbinamentiSalvati = {};
    for (const [campo, colonna] of Object.entries(dati as Record<string, unknown>)) {
      if (typeof colonna === "string" || colonna === null) pulito[campo as CampoImportabile] = colonna;
    }
    return pulito;
  } catch {
    return {};
  }
}

/** Aggiunge/aggiorna le scelte fatte a mano (campiModificati) senza perdere quelle già ricordate. */
export async function salvaAbbinamenti(
  teamId: string,
  mappatura: Record<CampoImportabile, string | null>,
  campiModificati: Iterable<CampoImportabile>,
): Promise<void> {
  try {
    const esistenti = await leggiAbbinamentiSalvati(teamId);
    for (const campo of campiModificati) esistenti[campo] = mappatura[campo];
    await AsyncStorage.setItem(chiave(teamId), JSON.stringify(esistenti));
  } catch {
    /* preferenza locale: se non si salva, alla prossima si riparte dal riconoscimento automatico */
  }
}
