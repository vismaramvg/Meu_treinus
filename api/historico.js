import { getSupabaseAdmin } from "./_supabase.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const atletaId = process.env.ATLETA_ID;
  if (!atletaId) {
    return res.status(500).json({ error: "ATLETA_ID não configurado" });
  }

  try {
    const supabase = getSupabaseAdmin();

    const [{ data: semanas, error: errSemanas }, { data: atividades, error: errAtiv }] =
      await Promise.all([
        supabase
          .from("semanas_treino")
          .select(
            "id, numero_semana, foco, km_previsto, km_realizado, created_at, treinos(id, dia, tipo, modalidade, descricao, km_previsto, concluido)"
          )
          .eq("atleta_id", atletaId)
          .order("numero_semana", { ascending: false })
          .limit(6),
        supabase
          .from("atividades_externas")
          .select(
            "id, external_id, data_atividade, titulo, origem, modalidade_canonica, distancia_km, duracao_seg, pace_seg_km, fc_media, fc_max"
          )
          .eq("atleta_id", atletaId)
          .order("data_atividade", { ascending: false })
          .limit(60)
      ]);

    if (errSemanas) return res.status(500).json({ error: errSemanas.message });
    if (errAtiv) return res.status(500).json({ error: errAtiv.message });

    return res.status(200).json({
      semanas: semanas || [],
      atividades: atividades || []
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha ao carregar histórico" });
  }
}
