import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, Platform } from "react-native";
import { useAuth } from "@/src/context/AuthContext";
import { brand } from "@/src/config";
import {
  pushCertificatiSupportato,
  statoAbbonamentoPushCertificati,
  attivaNotifichePushCertificati,
} from "@/src/lib/pushCertificati";
import { leggiStatoPromptNotifiche, salvaStatoPromptNotifiche } from "@/src/lib/promptNotificheStato";

/**
 * Al primo avvio chiede se ricevere le notifiche push (certificati medici, alle 9:00 dal lunedì al venerdì).
 * Il permesso si chiede solo dopo un tocco su "Attiva" (su iPhone è obbligatorio un gesto dell'utente).
 * Se il permesso c'è già ma questo dispositivo non è iscritto, lo iscrive in silenzio, a meno che l'utente
 * non le abbia spente lui dalle Impostazioni.
 */
export function PromptNotifiche() {
  const { session, ruolo } = useAuth();
  const [visibile, setVisibile] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);
  const controllatoPer = useRef<string | null>(null);

  const idUtente = session?.user.id ?? null;
  const anonimo = !!(session?.user as { is_anonymous?: boolean } | undefined)?.is_anonymous;
  const ruoloAmmesso = ruolo === "allenatore" || ruolo === "vice_allenatore" || ruolo === "atleta";

  useEffect(() => {
    if (Platform.OS !== "web" || !idUtente || anonimo || !ruoloAmmesso) return;
    if (!pushCertificatiSupportato()) return;
    // Una sola verifica per utente e per sessione dell'app.
    if (controllatoPer.current === idUtente) return;
    controllatoPer.current = idUtente;

    let annullato = false;
    (async () => {
      const stato = await leggiStatoPromptNotifiche();
      const permesso = Notification.permission;
      if (permesso === "denied") return;
      if (permesso === "default") {
        if (stato === null && !annullato) setVisibile(true);
        return;
      }
      // permesso già concesso: iscrizione silenziosa se mancante e non spenta dall'utente
      if (stato === "disattivato") return;
      const iscritto = await statoAbbonamentoPushCertificati().catch(() => false);
      if (!iscritto) await attivaNotifichePushCertificati().catch(() => undefined);
    })();
    return () => { annullato = true; };
  }, [idUtente, anonimo, ruoloAmmesso]);

  async function attiva() {
    setInCorso(true);
    setErrore(null);
    try {
      await attivaNotifichePushCertificati();
      await salvaStatoPromptNotifiche("chiesto");
      setVisibile(false);
    } catch (e) {
      setErrore((e as Error).message);
      await salvaStatoPromptNotifiche("chiesto");
    } finally {
      setInCorso(false);
    }
  }

  async function nonOra() {
    await salvaStatoPromptNotifiche("chiesto");
    setVisibile(false);
  }

  if (!visibile) return null;
  return (
    <View style={styles.contenitore} pointerEvents="box-none">
      <View style={styles.scheda} accessibilityRole="alert" testID="prompt-notifiche">
        <Text style={styles.titolo}>Vuoi ricevere le notifiche?</Text>
        <Text style={styles.testo}>
          Ti avvisiamo sui certificati medici scaduti o in scadenza, dal lunedì al venerdì alle 9:00, anche ad app chiusa.
          L'orario si cambia in Impostazioni.
        </Text>
        {errore && <Text style={styles.errore}>{errore}</Text>}
        <View style={styles.riga}>
          <Pressable onPress={nonOra} style={styles.secondario} disabled={inCorso}>
            <Text style={styles.secondarioTesto}>{errore ? "Chiudi" : "Non ora"}</Text>
          </Pressable>
          {!errore && (
            <Pressable onPress={attiva} style={styles.primario} disabled={inCorso} testID="prompt-notifiche-attiva">
              <Text style={styles.primarioTesto}>{inCorso ? "Attivo…" : "Attiva"}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  contenitore: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 9998, padding: 12, alignItems: "center" },
  scheda: {
    width: "100%", maxWidth: 480, backgroundColor: brand.colors.surfaceSecondary, borderRadius: 16, padding: 16, gap: 10,
    borderWidth: 1, borderColor: brand.colors.brand,
  },
  titolo: { color: brand.colors.onSurface, fontSize: 17, fontWeight: "700" },
  testo: { color: brand.colors.muted, fontSize: 14, lineHeight: 20 },
  errore: { color: "#FF6B6B", fontSize: 13, lineHeight: 18 },
  riga: { flexDirection: "row", justifyContent: "flex-end", gap: 10 },
  primario: { backgroundColor: brand.colors.brand, minHeight: 42, paddingHorizontal: 20, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  primarioTesto: { color: "#000", fontWeight: "700", fontSize: 15 },
  secondario: { minHeight: 42, paddingHorizontal: 16, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  secondarioTesto: { color: brand.colors.onSurface, fontWeight: "600", fontSize: 15 },
});
