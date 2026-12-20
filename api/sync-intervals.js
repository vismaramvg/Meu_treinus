import { getSupabaseAdmin } from "./_supabase.js";

function mapearTipoIntervals(act) {
  const type = String(act?.type || "").toLowerCase();
  const isIndoor = Boolean(act?.trainer || act?.indoor);

  if (type.includes("weight") || type.includes("strength") || type.includes("gym")) {
    return { modalidade: "forca", temGps: false };
  }
  if (type.includes("virtualrun") || (type.includes("run") && isIndoor)) {
    return { modalidade: "esteira", temGps: false };
  }
  if (type.includes("run")) {
    return { modalidade: "corrida_rua", temGps: !isIndoor };
  }
  return { modalidade: "outro", temGps: false };
}

function isoDateDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

export default async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const apiKey = process.env.INTERVALS_API_KEY;
  const atletaId = process.env.ATLETA_ID;
  const athleteParam = process.env.INTERVALS_ATHLETE_ID || "0";

  if (!apiKey) return res.status(500).json({ error: "INTERVALS_API_KEY não configurada" });
  if (!atletaId) return res.status(500).json({ error: "ATLETA_ID não configurado" });

  try {
    const oldest = isoDateDaysAgo(14);
    const newest = isoDateDaysAgo(-1);
    const url = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(athleteParam)}/activities?oldest=${oldest}&newest=${newest}`;

    const auth = Buffer.from(`API_KEY:${apiKey}`).toString("base64");
    const resp = await fetch(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        "User-Agent": "Mozilla/5.0 MeuTreinus/1.0"
      }
    });

    if (!resp.ok) {
      const txt = await resp.text();
      return res.status(resp.status).json({ error: `Intervals.icu: ${txt.slice(0, 200)}` });
    }

    const atividades = await resp.json();
    const supabase = getSupabaseAdmin();

    const linhas = (atividades || []).map((act) => {
      const { modalidade, temGps } = mapearTipoIntervals(act);
      const distanciaKm =
        modalidade === "forca" ? 0 : Number(((Number(act.distance) || 0) / 1000).toFixed(2));
      const duracaoSeg = Math.max(0, Math.round(Number(act.moving_time ?? act.elapsed_time) || 0));
      const paceSegKm =
        modalidade !== "forca" && distanciaKm > 0 && duracaoSeg > 0
          ? Number((duracaoSeg / distanciaKm).toFixed(2))
          : null;

      return {
        atleta_id: atletaId,
        external_id: String(act.id),
        data_atividade: act.start_date_local || act.start_date || new Date().toISOString(),
        titulo: act.name || act.type || "Atividade Intervals",
        origem: "intervals_icu",
        modalidade_raw: act.type || "unknown",
        modalidade_canonica: modalidade,
        distancia_km: distanciaKm,
        duracao_seg: duracaoSeg,
        pace_seg_km: paceSegKm,
        fc_media: act.average_hr ? Math.round(act.average_hr) : null,
        fc_max: act.max_hr ? Math.round(act.max_hr) : null,
        tem_gps: temGps,
        observacao: `Sincronizado via Intervals.icu (id ${act.id})`
      };
    });

    if (linhas.length > 0) {
      const { error } = await supabase
        .from("atividades_externas")
        .upsert(linhas, { onConflict: "origem,external_id" });

      if (error) {
        return res.status(500).json({ error: "Erro ao salvar no Supabase: " + error.message });
      }
    }

    return res.status(200).json({ sincronizadas: linhas.length });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha ao sincronizar Intervals.icu" });
  }
}
