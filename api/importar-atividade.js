import { getSupabaseAdmin } from "./_supabase.js";

function normalizarModalidade(rawTipo = "", temGps = false, distanciaKm = 0) {
  const t = String(rawTipo).toLowerCase();
  if (t.includes("forca") || t.includes("força") || t.includes("strength") || t.includes("muscul")) {
    return "forca";
  }
  if (t.includes("esteira") || t.includes("treadmill") || t.includes("indoor")) {
    return "esteira";
  }
  if (t.includes("run") || t.includes("corrida") || temGps || Number(distanciaKm) > 0) {
    return "corrida_rua";
  }
  return "outro";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const atletaId = process.env.ATLETA_ID;
  if (!atletaId) {
    return res.status(500).json({ error: "ATLETA_ID não configurado na Vercel" });
  }

  try {
    const supabase = getSupabaseAdmin();
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});

    const temGps = Boolean(body.tem_gps);
    const modalidadeCanon = normalizarModalidade(
      body.modalidade_canonica || body.modalidade_raw || "",
      temGps,
      body.distancia_km
    );

    const distanciaKm = modalidadeCanon === "forca" ? 0 : Math.max(0, Number(body.distancia_km) || 0);
    const duracaoSeg = Math.max(0, Math.round(Number(body.duracao_seg) || 0));
    const paceSegKm =
      modalidadeCanon !== "forca" && distanciaKm > 0 && duracaoSeg > 0
        ? Number((duracaoSeg / distanciaKm).toFixed(2))
        : null;

    const { data, error } = await supabase
      .from("atividades_externas")
      .insert({
        atleta_id: atletaId,
        data_atividade: body.data_atividade || new Date().toISOString(),
        titulo: (body.titulo || "Atividade importada").trim(),
        origem: body.origem || "zepp_gpx",
        modalidade_raw: body.modalidade_raw || modalidadeCanon,
        modalidade_canonica: modalidadeCanon,
        distancia_km: distanciaKm,
        duracao_seg: duracaoSeg,
        pace_seg_km: paceSegKm,
        fc_media: body.fc_media ? Number(body.fc_media) : null,
        fc_max: body.fc_max ? Number(body.fc_max) : null,
        tem_gps: modalidadeCanon === "corrida_rua" ? temGps : false,
        observacao: (body.observacao || "").trim() || null
      })
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: "Erro ao salvar atividade: " + error.message });
    }

    return res.status(200).json({ atividade: data });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha interna" });
  }
}
