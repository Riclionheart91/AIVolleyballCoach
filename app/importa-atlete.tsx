import { useState } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView, ActivityIndicator, Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import { router } from "expo-router";
import { useAuth } from "@/src/context/AuthContext";
import { elencaAtlete } from "@/src/services/athletes";
import {
  CAMPI_IMPORTABILI,
  abbinaColonneAutomaticamente,
  applicaAbbinamentiSalvati,
  analizzaRighe,
  eseguiImportWizard,
  leggiFileExcel,
  trovaColonnaFiltroTipoPersona,
  type CampoImportabile,
  type FileLetto,
  type RigaAnalizzata,
} from "@/src/services/importWizard";
import { brand } from "@/src/config";
import { avvisa } from "@/src/lib/confermaAzione";
import { MenuATendina, type OpzioneMenu } from "@/src/components/MenuATendina";
import { leggiAbbinamentiSalvati, salvaAbbinamenti } from "@/src/lib/memoriaAbbinamenti";

const ETICHETTE_CAMPI = Object.fromEntries(CAMPI_IMPORTABILI.map((c) => [c.campo, c.etichetta])) as Record<CampoImportabile, string>;

type Passo = "scelta_file" | "abbinamento" | "revisione" | "completato";

export default function ImportaAtlete() {
  const { team } = useAuth();
  const [passo, setPasso] = useState<Passo>("scelta_file");
  const [caricamento, setCaricamento] = useState(false);
  const [fileLetto, setFileLetto] = useState<FileLetto | null>(null);
  const [mappatura, setMappatura] = useState<Record<CampoImportabile, string | null> | null>(null);
  const [righeAnalizzate, setRigheAnalizzate] = useState<RigaAnalizzata[]>([]);
  const [esito, setEsito] = useState<{ create: number; aggiornate: number; errori: number } | null>(null);
  // Campi scelti a mano in questa importazione (da ricordare) e campi presi dalla memoria delle importazioni precedenti.
  const [modificati, setModificati] = useState<Set<CampoImportabile>>(new Set());
  const [ricordati, setRicordati] = useState<Set<CampoImportabile>>(new Set());

  async function scegliFile() {
    setCaricamento(true);
    try {
      const risultato = await DocumentPicker.getDocumentAsync({
        type: [
          "text/csv",
          "application/vnd.ms-excel",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ],
        copyToCacheDirectory: true,
      });
      if (risultato.canceled || !risultato.assets?.[0]) { setCaricamento(false); return; }
      const asset = risultato.assets[0];

      let letto: FileLetto;
      if (Platform.OS === "web" && "file" in asset && asset.file) {
        const buffer = await (asset.file as File).arrayBuffer();
        letto = leggiFileExcel(buffer, "array");
      } else {
        const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
        letto = leggiFileExcel(base64, "base64");
      }

      if (letto.intestazioni.length === 0) {
        avvisa("File vuoto", "Non ho trovato intestazioni di colonna nel file selezionato.");
        setCaricamento(false);
        return;
      }

      const automatici = abbinaColonneAutomaticamente(letto.intestazioni);
      const salvati = team ? await leggiAbbinamentiSalvati(team.id) : {};
      const { mappatura: iniziale, ricordati: daMemoria } = applicaAbbinamentiSalvati(automatici, salvati, letto.intestazioni);
      setFileLetto(letto);
      setMappatura(iniziale);
      setRicordati(daMemoria);
      setModificati(new Set());
      setPasso("abbinamento");
    } catch (e) {
      avvisa("Errore nella lettura del file", (e as Error).message);
    } finally {
      setCaricamento(false);
    }
  }

  function scegliColonna(campo: CampoImportabile, colonna: string | null) {
    if (!mappatura) return;
    setMappatura({ ...mappatura, [campo]: colonna });
    setModificati((prev) => new Set(prev).add(campo));
  }

  /** Primo valore non vuoto della colonna, per far vedere cosa contiene. */
  function esempio(colonna: string | null): string | null {
    if (!colonna || !fileLetto) return null;
    const riga = fileLetto.righe.find((r) => (r[colonna] ?? "").trim() !== "");
    return riga ? riga[colonna] : null;
  }

  async function confermaAbbinamento() {
    if (!team || !fileLetto || !mappatura) return;
    setCaricamento(true);
    try {
      // Le scelte fatte a mano si ricordano per le prossime importazioni.
      await salvaAbbinamenti(team.id, mappatura, modificati);
      const atlete = await elencaAtlete(team.id);
      const colonnaFiltro = trovaColonnaFiltroTipoPersona(fileLetto.intestazioni);
      setRigheAnalizzate(analizzaRighe(fileLetto.righe, mappatura, atlete, colonnaFiltro));
      setPasso("revisione");
    } catch (e) {
      avvisa("Errore", (e as Error).message);
    } finally {
      setCaricamento(false);
    }
  }

  function toggleRiga(indice: number) {
    setRigheAnalizzate((prev) => prev.map((r, i) => (i === indice ? { ...r, selezionata: !r.selezionata } : r)));
  }

  async function eseguiImport() {
    if (!team) return;
    setCaricamento(true);
    try {
      const risultato = await eseguiImportWizard(team.id, righeAnalizzate);
      setEsito({ create: risultato.create, aggiornate: risultato.aggiornate, errori: risultato.errori.length });
      if (risultato.errori.length > 0) {
        avvisa("Alcune righe non sono state importate", risultato.errori.map((e) => `${e.riga.datiFile.nome} ${e.riga.datiFile.cognome}: ${e.messaggio}`).join("\n"));
      }
      setPasso("completato");
    } catch (e) {
      avvisa("Errore", (e as Error).message);
    } finally {
      setCaricamento(false);
    }
  }

  const nuove = righeAnalizzate.filter((r) => r.tipo === "nuova");
  const daAggiornare = righeAnalizzate.filter((r) => r.tipo === "aggiornamento");
  const invariate = righeAnalizzate.filter((r) => r.tipo === "invariata");
  const errori = righeAnalizzate.filter((r) => r.tipo === "errore");
  const saltate = righeAnalizzate.filter((r) => r.tipo === "saltata");

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, gap: 16 }}>
      {passo === "scelta_file" && (
        <View style={styles.card}>
          <Text style={styles.titolo}>1. Scegli il file</Text>
          <Text style={styles.nota}>Excel (.xlsx) o CSV con un'atleta per riga e le intestazioni di colonna nella prima riga.</Text>
          <Pressable style={styles.bottone} onPress={scegliFile} disabled={caricamento}>
            {caricamento ? <ActivityIndicator color="#000" /> : <Text style={styles.bottoneTesto}>Scegli file</Text>}
          </Pressable>
        </View>
      )}

      {passo === "abbinamento" && fileLetto && mappatura && (() => {
        const opzioni: OpzioneMenu[] = [
          { valore: null, etichetta: "— Nessuna colonna —" },
          ...fileLetto.intestazioni.map((h) => ({ valore: h, etichetta: h })),
        ];
        const abbinati = CAMPI_IMPORTABILI.filter((c) => mappatura[c.campo] !== null).length;
        const mancaObbligatorio = !mappatura.nome || !mappatura.cognome;
        return (
          <View style={{ gap: 14 }}>
            <View style={styles.card}>
              <Text style={styles.titolo}>2. Abbina le colonne</Text>
              <Text style={styles.nota}>
                Per ogni dato dell'anagrafica scegli la colonna del file che lo contiene. Ho abbinato quello che riconoscevo; se cambi un abbinamento a mano
                lo ricordo per le prossime importazioni.
              </Text>
              <View style={styles.riepilogo}>
                <Text style={styles.riepilogoTesto}>{abbinati} di {CAMPI_IMPORTABILI.length} dati abbinati · {fileLetto.righe.length} righe nel file</Text>
              </View>
            </View>

            <View style={styles.card}>
              {CAMPI_IMPORTABILI.map(({ campo, etichetta, obbligatorio }, i) => {
                const colonna = mappatura[campo];
                const es = esempio(colonna);
                return (
                  <View key={campo} style={[styles.rigaMappatura, i === 0 && styles.rigaMappaturaPrima]}>
                    <View style={styles.rigaMappaturaTesta}>
                      <Text style={styles.rigaMappaturaLabel}>{etichetta}{obbligatorio ? " *" : ""}</Text>
                      {ricordati.has(campo) && !modificati.has(campo) && <Text style={styles.badgeRicordato}>ricordato</Text>}
                    </View>
                    <MenuATendina
                      valore={colonna}
                      opzioni={opzioni}
                      onChange={(v) => scegliColonna(campo, v)}
                      etichettaAccessibilita={`Colonna per ${etichetta}`}
                      testID={`abbina-${campo}`}
                    />
                    {es !== null && <Text style={styles.esempio} numberOfLines={1}>Esempio: {es}</Text>}
                  </View>
                );
              })}
            </View>

            <Pressable style={[styles.bottone, (caricamento || mancaObbligatorio) && { opacity: 0.5 }]} onPress={confermaAbbinamento} disabled={caricamento || mancaObbligatorio}>
              {caricamento ? <ActivityIndicator color="#000" /> : <Text style={styles.bottoneTesto}>Continua</Text>}
            </Pressable>
            {mancaObbligatorio && <Text style={styles.erroreTesto}>Nome e Cognome sono obbligatori.</Text>}
          </View>
        );
      })()}

      {passo === "revisione" && (
        <View style={{ gap: 16 }}>
          <View style={styles.card}>
            <Text style={styles.titolo}>3. Rivedi e conferma</Text>
            <Text style={styles.nota}>
              {nuove.length} nuove · {daAggiornare.length} da aggiornare (deselezionabili) · {invariate.length} già identiche (nessuna azione) · {saltate.length} non giocatrici (saltate) · {errori.length} scartate per errore
            </Text>
          </View>

          {daAggiornare.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sottotitolo}>Rosa con dati diversi da quelli già in anagrafica</Text>
              {daAggiornare.map((riga) => {
                const indice = righeAnalizzate.indexOf(riga);
                return (
                  <Pressable key={indice} style={styles.rigaAtleta} onPress={() => toggleRiga(indice)}>
                    <View style={[styles.checkbox, riga.selezionata && styles.checkboxSelezionato]}>
                      {riga.selezionata && <Text style={styles.checkboxSpunta}>✓</Text>}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rigaAtletaNome}>{riga.datiFile.nome} {riga.datiFile.cognome}</Text>
                      {riga.campiDiversi.map((c) => (
                        <Text key={c.campo} style={styles.rigaAtletaDiff}>
                          {ETICHETTE_CAMPI[c.campo]}: <Text style={styles.diffVecchio}>{c.valoreAttuale || "(vuoto)"}</Text> → <Text style={styles.diffNuovo}>{c.valoreFile}</Text>
                        </Text>
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          {nuove.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sottotitolo}>Nuove atlete da creare</Text>
              {nuove.map((riga) => (
                <Text key={riga.chiave} style={styles.rigaAtletaNome}>+ {riga.datiFile.nome} {riga.datiFile.cognome}</Text>
              ))}
            </View>
          )}

          {saltate.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sottotitolo}>Righe non importate (non sembrano giocatrici)</Text>
              {saltate.map((riga, i) => (
                <Text key={i} style={styles.nota}>{riga.datiFile.nome} {riga.datiFile.cognome} — {riga.errore}</Text>
              ))}
            </View>
          )}

          {errori.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sottotitolo}>Righe scartate</Text>
              {errori.map((riga, i) => (
                <Text key={i} style={styles.erroreTesto}>{riga.errore} ({JSON.stringify(riga.datiFile)})</Text>
              ))}
            </View>
          )}

          <Pressable style={styles.bottone} onPress={eseguiImport} disabled={caricamento}>
            {caricamento ? <ActivityIndicator color="#000" /> : <Text style={styles.bottoneTesto}>Importa le righe selezionate</Text>}
          </Pressable>
        </View>
      )}

      {passo === "completato" && esito && (
        <View style={styles.card}>
          <Text style={styles.titolo}>Importazione completata</Text>
          <Text style={styles.nota}>{esito.create} atlete create, {esito.aggiornate} aggiornate{esito.errori > 0 ? `, ${esito.errori} con errori` : ""}.</Text>
          <Pressable style={styles.bottone} onPress={() => router.back()}>
            <Text style={styles.bottoneTesto}>Torna alla rosa</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: brand.colors.surface },
  card: { backgroundColor: brand.colors.surfaceSecondary, borderRadius: 12, padding: 14, gap: 10 },
  titolo: { color: brand.colors.onSurface, fontSize: 17, fontWeight: "700" },
  sottotitolo: { color: brand.colors.onSurface, fontSize: 14, fontWeight: "700" },
  nota: { color: brand.colors.muted, fontSize: 13 },
  bottone: { backgroundColor: brand.colors.brand, padding: 12, borderRadius: 8, alignItems: "center" },
  bottoneTesto: { color: "#000", fontWeight: "700" },
  erroreTesto: { color: brand.colors.error, fontSize: 12 },
  riepilogo: { alignSelf: "flex-start", backgroundColor: brand.colors.surfaceTertiary, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12 },
  riepilogoTesto: { color: brand.colors.onSurfaceSecondary, fontSize: 12, fontWeight: "600" },
  rigaMappatura: { gap: 6, borderTopWidth: 1, borderTopColor: brand.colors.border, paddingTop: 12, paddingBottom: 4 },
  rigaMappaturaPrima: { borderTopWidth: 0, paddingTop: 0 },
  rigaMappaturaTesta: { flexDirection: "row", alignItems: "center", gap: 8 },
  rigaMappaturaLabel: { color: brand.colors.onSurface, fontWeight: "700", fontSize: 14 },
  badgeRicordato: { color: brand.colors.brand, fontSize: 11, fontWeight: "700", borderWidth: 1, borderColor: brand.colors.brand, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  esempio: { color: brand.colors.muted, fontSize: 12 },
  rigaAtleta: { flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: brand.colors.border },
  rigaAtletaNome: { color: brand.colors.onSurface, fontWeight: "600" },
  rigaAtletaDiff: { color: brand.colors.muted, fontSize: 12 },
  diffVecchio: { color: brand.colors.error, textDecorationLine: "line-through" },
  diffNuovo: { color: brand.colors.success, fontWeight: "700" },
  checkbox: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: brand.colors.brand, alignItems: "center", justifyContent: "center", marginTop: 2 },
  checkboxSelezionato: { backgroundColor: brand.colors.brand },
  checkboxSpunta: { color: "#000", fontWeight: "800", fontSize: 14 },
});
