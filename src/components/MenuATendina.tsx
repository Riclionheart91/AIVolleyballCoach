import { createElement, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { brand } from "@/src/config";

export interface OpzioneMenu {
  valore: string | null;
  etichetta: string;
}

/**
 * Menu a tendina. Sul web usa il selettore nativo del browser (su telefono si apre la ruota/lista di sistema);
 * sull'app nativa apre un elenco a comparsa. `valore` null = voce "vuota" (es. "Nessuna corrispondenza").
 */
export function MenuATendina({
  valore, opzioni, onChange, testID, etichettaAccessibilita,
}: {
  valore: string | null;
  opzioni: OpzioneMenu[];
  onChange: (valore: string | null) => void;
  testID?: string;
  etichettaAccessibilita?: string;
}) {
  const [aperto, setAperto] = useState(false);
  const indiceCorrente = Math.max(0, opzioni.findIndex((o) => o.valore === valore));
  const corrente = opzioni[indiceCorrente];

  if (Platform.OS === "web") {
    return createElement(
      "select",
      {
        value: String(indiceCorrente),
        onChange: (e: { target: { value: string } }) => onChange(opzioni[Number(e.target.value)]?.valore ?? null),
        "aria-label": etichettaAccessibilita,
        "data-testid": testID,
        style: {
          width: "100%", minHeight: 44, padding: "8px 36px 8px 12px", borderRadius: 10, border: "1px solid " + brand.colors.border,
          backgroundColor: brand.colors.surfaceTertiary, color: valore === null ? brand.colors.muted : brand.colors.onSurface,
          fontSize: 15, fontFamily: "inherit", boxSizing: "border-box", cursor: "pointer",
        },
      },
      opzioni.map((o, i) => createElement("option", { key: i, value: String(i) }, o.etichetta)),
    );
  }

  return (
    <>
      <Pressable style={styles.campo} onPress={() => setAperto(true)} accessibilityLabel={etichettaAccessibilita} testID={testID}>
        <Text style={[styles.campoTesto, valore === null && { color: brand.colors.muted }]} numberOfLines={1}>{corrente?.etichetta}</Text>
        <Text style={styles.freccia}>▾</Text>
      </Pressable>
      <Modal transparent animationType="fade" visible={aperto} onRequestClose={() => setAperto(false)}>
        <Pressable style={styles.sfondo} onPress={() => setAperto(false)}>
          <View style={styles.pannello}>
            <ScrollView>
              {opzioni.map((o, i) => (
                <Pressable key={i} style={[styles.voce, i === indiceCorrente && styles.voceAttiva]} onPress={() => { setAperto(false); onChange(o.valore); }}>
                  <Text style={[styles.voceTesto, i === indiceCorrente && styles.voceTestoAttiva]}>{o.etichetta}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  campo: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 44, paddingHorizontal: 12,
    borderRadius: 10, backgroundColor: brand.colors.surfaceTertiary, borderWidth: 1, borderColor: brand.colors.border,
  },
  campoTesto: { color: brand.colors.onSurface, fontSize: 15, flex: 1 },
  freccia: { color: brand.colors.muted, fontSize: 14 },
  sfondo: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 24 },
  pannello: { maxHeight: "70%", backgroundColor: brand.colors.surfaceSecondary, borderRadius: 14, paddingVertical: 6 },
  voce: { paddingVertical: 13, paddingHorizontal: 16 },
  voceAttiva: { backgroundColor: brand.colors.surfaceTertiary },
  voceTesto: { color: brand.colors.onSurface, fontSize: 15 },
  voceTestoAttiva: { color: brand.colors.brand, fontWeight: "700" },
});
