// =====================================================================
// kobo-ediciones · Trae de KoboToolbox las encuestas editadas (sql/88)
// ---------------------------------------------------------------------
// Kobo no reenvía por el servicio REST las encuestas que se editan después
// de enviadas. Esta función lee los datos de cada formulario por la API de
// Kobo, toma las encuestas editadas (meta/rootUuid distinto de _uuid) y las
// aplica en Sigpredial con productores.aplicar_edicion_kobo.
// Solo la puede llamar el administrador desde el tablero.
// Necesita el secreto KOBO_TOKEN (Supabase › Edge Functions › Secrets),
// que es el token de la API de la cuenta de Kobo. El token nunca va en el
// repositorio ni en el portal.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.117.3";

type Json = Record<string, unknown>;
const KOBO = "https://kf.kobotoolbox.org";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// «grupo/subgrupo/pregunta» → «pregunta» (igual que kobo-recibir)
function aplanar(obj: Json): Json {
  const r: Json = {};
  for (const [k, v] of Object.entries(obj)) {
    const corto = k.startsWith("_") ? k : k.split("/").pop()!;
    r[corto] = Array.isArray(v)
      ? v.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? aplanar(x as Json) : x))
      : v;
  }
  return r;
}

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const URL_SB = Deno.env.get("SUPABASE_URL")!;
  const usuario = createClient(URL_SB, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    db: { schema: "productores" },
    auth: { persistSession: false },
  });
  const { data: admin } = await usuario.rpc("es_admin");
  if (admin !== true) return json({ error: "Solo el administrador puede traer las ediciones de Kobo" }, 403);

  const token = Deno.env.get("KOBO_TOKEN");
  if (!token) {
    return json({ error: "Falta configurar el token de la API de Kobo (secreto KOBO_TOKEN en Supabase)." }, 400);
  }

  const sb = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    db: { schema: "productores" },
    auth: { persistSession: false },
  });

  // Formularios de Kobo que ya han enviado encuestas (Visita 1 y reemplazo)
  const { data: filas, error: e1 } = await sb.from("caracterizacion").select("formulario")
    .in("proyecto", ["zap2_visita1", "zap2_reemplazo"]);
  if (e1) return json({ error: e1.message }, 500);
  const formularios = [...new Set((filas ?? []).map((f) => f.formulario as string))]
    .filter((f) => /^a[A-Za-z0-9]{15,}$/.test(f ?? ""));

  const res = { formularios: formularios.length, encuestas: 0, editadas: 0, aplicadas: 0, ya_aplicadas: 0,
                sin_cambios: 0, nuevas: 0, revisar: 0, errores: [] as string[] };
  for (const uid of formularios) {
    let url: string | null = `${KOBO}/api/v2/assets/${uid}/data/?format=json&limit=1000`;
    while (url) {
      const r = await fetch(url, { headers: { Authorization: `Token ${token}` } });
      if (!r.ok) {
        res.errores.push(`Formulario ${uid}: Kobo respondió ${r.status}`);
        break;
      }
      const pagina = await r.json() as { results?: Json[]; next?: string | null };
      for (const s of pagina.results ?? []) {
        res.encuestas++;
        const raiz = String(s["meta/rootUuid"] ?? "").replace("uuid:", "");
        if (!raiz || raiz === s["_uuid"]) continue;
        res.editadas++;
        const { data, error } = await sb.rpc("aplicar_edicion_kobo", { p: aplanar(s), crudo: s });
        if (error) {
          res.errores.push(`${s["_id"]}: ${error.message}`);
          continue;
        }
        const resultado = String((data as Json)?.resultado ?? "");
        if (resultado === "ya_aplicada") res.ya_aplicadas++;
        else if (resultado === "sin_cambios") res.sin_cambios++;
        else if (resultado === "nueva") res.nuevas++;
        else {
          res.aplicadas++;
          if (resultado.includes("revisar")) res.revisar++;
        }
      }
      url = pagina.next ?? null;
    }
  }
  console.log("kobo-ediciones", JSON.stringify(res));
  return json(res);
});
