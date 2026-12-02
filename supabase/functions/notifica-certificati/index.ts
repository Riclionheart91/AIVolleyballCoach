// Notifica push sui certificati medici scaduti o in scadenza entro 30 giorni.
// Invocata dal database ogni 15 minuti (pg_cron + pg_net, migrazione 0112) con la chiave pubblicabile come bearer.
// Ogni chiamata guarda l'ORA ITALIANA (Europe/Rome, quindi anche con l'ora legale) e manda le notifiche solo a chi
// ha scelto proprio quella fascia di 15 minuti (preferenze_notifiche, tipo 'certificati', orario_minuti; predefinito 09:00).
// - Lunedi'-giovedi': solo certificati gia' scaduti.
// - Venerdi': scaduti + in scadenza entro 30 giorni.
// - Sabato e domenica: nessuna notifica.
// Allenatore e vice ricevono UNA notifica con l'elenco; ogni atleta riceve solo quella sul PROPRIO certificato.
// Chiave privata VAPID: secret VAPID_PRIVATE_JWK se presente, altrimenti Vault (leggi_vapid_privata, solo service role).

import { createClient } from "npm:@supabase/supabase-js@2";
import { buildPushHTTPRequest } from "npm:@pushforge/builder@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Chiave privata VAPID: secret della funzione se impostato, altrimenti il Vault del database (letto con la chiave di servizio).
let VAPID_PRIVATE_JWK_RAW: string | null | undefined = Deno.env.get("VAPID_PRIVATE_JWK");
async function caricaChiaveVapid(admin: ReturnType<typeof createClient>) {
  if (VAPID_PRIVATE_JWK_RAW) return;
  const { data } = await admin.rpc("leggi_vapid_privata");
  VAPID_PRIVATE_JWK_RAW = typeof data === "string" && data.length > 0 ? data : null;
}
const VAPID_ADMIN_CONTACT = "mailto:lil.liu91@gmail.com";
const BASE_URL_WEB = "/AIVolleyballCoach";
const GIORNI_PREAVVISO_CERTIFICATO = 30; // stessa soglia di src/services/notifiche.ts
const FUSO_ORARIO = "Europe/Rome";
const PASSO_MINUTI = 15;
const ORARIO_PREDEFINITO_MINUTI = 9 * 60;

/** Giorno della settimana (inglese abbreviato, "Mon".."Sun") e minuti dalla mezzanotte, in ora italiana. */
function oraItaliana(adesso: Date): { giorno: string; minutiDelGiorno: number } {
  const parti = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO_ORARIO,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(adesso);
  const valore = (tipo: string) => parti.find((p) => p.type === tipo)?.value ?? "";
  return { giorno: valore("weekday"), minutiDelGiorno: Number(valore("hour")) * 60 + Number(valore("minute")) };
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region, accept",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

interface AthleteRow {
  id: string;
  team_id: string;
  nome: string;
  cognome: string;
  scadenza_certificato_medico: string;
}

interface TeamMemberRow {
  user_id: string;
  team_id: string;
  ruolo: string;
  atleta_id: string | null;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  chiave_p256dh: string;
  chiave_auth: string;
}

function formattaScadenza(iso: string): string {
  const d = new Date(iso);
  const oggi = new Date();
  const testo = d.toLocaleDateString("it-IT");
  return d < oggi ? `scaduto il ${testo}` : `scade il ${testo}`;
}

async function invia(sub: SubscriptionRow, payload: unknown, admin: ReturnType<typeof createClient>): Promise<boolean> {
  if (!VAPID_PRIVATE_JWK_RAW) return false;
  try {
    const { endpoint, headers, body } = await buildPushHTTPRequest({
      privateJWK: JSON.parse(VAPID_PRIVATE_JWK_RAW),
      subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.chiave_p256dh, auth: sub.chiave_auth } },
      message: {
        payload,
        adminContact: VAPID_ADMIN_CONTACT,
        // TTL sotto le 24 ore: la libreria rifiuta valori maggiori.
        options: { ttl: 60 * 60 * 23, urgency: "normal" },
      },
    });
    const risposta = await fetch(endpoint, { method: "POST", headers, body });
    if (risposta.status === 404 || risposta.status === 410) {
      // Abbonamento non più valido (utente ha disinstallato/revocato): lo rimuoviamo.
      await admin.from("push_subscriptions").delete().eq("id", sub.id);
    }
    return risposta.ok;
  } catch (e) {
    console.error("Invio push fallito per abbonamento", sub.id, e);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Quando siamo? Sabato e domenica non si manda nulla; si lavora solo nella fascia di 15 minuti corrente.
  const adesso = new Date();
  const { giorno, minutiDelGiorno } = oraItaliana(adesso);
  if (giorno === "Sat" || giorno === "Sun") {
    return jsonResponse({ errore: false, messaggio: "Weekend: nessuna notifica.", giorno });
  }
  const fascia = Math.floor(minutiDelGiorno / PASSO_MINUTI) * PASSO_MINUTI;
  const soloScaduti = giorno !== "Fri"; // il venerdi' c'e' anche l'elenco di chi sta per scadere

  // Chi ha scelto un orario proprio. Chi non ha scelto nulla riceve alle 09:00.
  const orarioPersonale = new Map<string, number>();
  const { data: preferenze, error: errorePreferenze } = await admin
    .from("preferenze_notifiche")
    .select("user_id, orario_minuti")
    .eq("tipo", "certificati");
  if (errorePreferenze) console.error("Lettura orari non riuscita: si usa l'orario predefinito per tutti.", errorePreferenze.message);
  for (const r of (preferenze ?? []) as { user_id: string; orario_minuti: number | null }[]) {
    if (r.orario_minuti != null) orarioPersonale.set(r.user_id, r.orario_minuti);
  }
  const vuoleOra = (userId: string) => (orarioPersonale.get(userId) ?? ORARIO_PREDEFINITO_MINUTI) === fascia;

  const qualcunoInFascia = fascia === ORARIO_PREDEFINITO_MINUTI || [...orarioPersonale.values()].some((m) => m === fascia);
  if (!qualcunoInFascia) {
    return jsonResponse({ errore: false, messaggio: "Nessuno ha scelto questa fascia oraria.", giorno, fascia });
  }

  await caricaChiaveVapid(admin);
  if (!VAPID_PRIVATE_JWK_RAW) {
    console.warn("Chiave VAPID non disponibile: nessuna notifica verra' inviata.");
  }

  const oggi = adesso;
  const soglia = soloScaduti
    ? oggi
    : new Date(oggi.getTime() + GIORNI_PREAVVISO_CERTIFICATO * 24 * 60 * 60 * 1000);

  const { data: atlete, error: erroreAtlete } = await admin
    .from("athletes")
    .select("id, team_id, nome, cognome, scadenza_certificato_medico")
    .eq("status", "attiva")
    .not("scadenza_certificato_medico", "is", null)
    .lte("scadenza_certificato_medico", soglia.toISOString().slice(0, 10));

  if (erroreAtlete) return jsonResponse({ errore: true, messaggio: erroreAtlete.message }, 500);

  const atleteInteressate = (atlete ?? []) as AthleteRow[];
  if (atleteInteressate.length === 0) {
    return jsonResponse({ errore: false, messaggio: "Nessun certificato in scadenza: nessuna notifica da inviare." });
  }

  const teamIds = [...new Set(atleteInteressate.map((a) => a.team_id))];

  const [{ data: teams }, { data: membri }, { data: abbonamenti }] = await Promise.all([
    admin.from("teams").select("id, nome").in("id", teamIds),
    admin.from("team_members").select("user_id, team_id, ruolo, atleta_id").in("team_id", teamIds),
    admin.from("push_subscriptions").select("id, user_id, endpoint, chiave_p256dh, chiave_auth"),
  ]);

  const nomeTeam = new Map((teams ?? []).map((t: { id: string; nome: string }) => [t.id, t.nome]));
  const membriRighe = (membri ?? []) as TeamMemberRow[];
  const abbonamentiPerUtente = new Map<string, SubscriptionRow[]>();
  for (const s of (abbonamenti ?? []) as SubscriptionRow[]) {
    const lista = abbonamentiPerUtente.get(s.user_id) ?? [];
    lista.push(s);
    abbonamentiPerUtente.set(s.user_id, lista);
  }

  const atletePerTeam = new Map<string, AthleteRow[]>();
  for (const a of atleteInteressate) {
    const lista = atletePerTeam.get(a.team_id) ?? [];
    lista.push(a);
    atletePerTeam.set(a.team_id, lista);
  }

  let inviate = 0;
  let fallite = 0;
  const invii: Promise<void>[] = [];

  function accoda(sub: SubscriptionRow, payload: unknown) {
    invii.push(
      invia(sub, payload, admin).then((ok) => {
        if (ok) inviate++;
        else fallite++;
      }),
    );
  }

  for (const [teamId, atleteSquadra] of atletePerTeam) {
    const nome = nomeTeam.get(teamId) ?? "la tua squadra";

    // Notifica aggregata per allenatore/vice-allenatore.
    const righeElenco = atleteSquadra
      .slice(0, 15)
      .map((a) => `${a.nome} ${a.cognome} — ${formattaScadenza(a.scadenza_certificato_medico)}`);
    const extra = atleteSquadra.length > 15 ? ` e altre ${atleteSquadra.length - 15}` : "";
    const payloadStaff = {
      title: soloScaduti ? `Certificati scaduti — ${nome}` : `Certificati in scadenza — ${nome}`,
      body: righeElenco.join("\n") + extra,
      url: `${BASE_URL_WEB}/(tabs)/atlete`,
    };
    const staffUserIds = membriRighe
      .filter((m) => m.team_id === teamId && (m.ruolo === "allenatore" || m.ruolo === "vice_allenatore"))
      .map((m) => m.user_id);
    for (const uid of new Set(staffUserIds)) {
      if (!vuoleOra(uid)) continue;
      for (const sub of abbonamentiPerUtente.get(uid) ?? []) accoda(sub, payloadStaff);
    }

    // Notifica personale per ciascuna atleta.
    for (const a of atleteSquadra) {
      const membroAtleta = membriRighe.filter((m) => m.team_id === teamId && m.ruolo === "atleta" && m.atleta_id === a.id);
      const payloadAtleta = {
        title: soloScaduti ? "Certificato medico scaduto" : "Certificato medico in scadenza",
        body: `Il tuo certificato medico ${formattaScadenza(a.scadenza_certificato_medico)}.`,
        url: `${BASE_URL_WEB}/atleta/${a.id}`,
      };
      for (const m of membroAtleta) {
        if (!vuoleOra(m.user_id)) continue;
        for (const sub of abbonamentiPerUtente.get(m.user_id) ?? []) accoda(sub, payloadAtleta);
      }
    }
  }

  await Promise.all(invii);

  return jsonResponse({
    errore: false,
    atleteInteressate: atleteInteressate.length,
    squadreCoinvolte: atletePerTeam.size,
    notifichePushInviate: inviate,
    notifichePushFallite: fallite,
    giorno,
    fascia,
    vapidConfigurato: !!VAPID_PRIVATE_JWK_RAW,
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}
