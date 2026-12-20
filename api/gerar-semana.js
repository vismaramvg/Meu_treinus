import { getSupabaseAdmin } from "./_supabase.js";

function formatarPace(segPorKm) {
  if (!segPorKm || Number.isNaN(Number(segPorKm))) return null;
  const total = Math.round(Number(segPorKm));
  const min = Math.floor(total / 60);
  const seg = String(total % 60).padStart(2, "0");
  return `${min}:${seg}/km`;
}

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

function formatarDuracao(seg) {
  const s = Number(seg) || 0;
  if (s <= 0) return "sem duração";
  const min = Math.round(s / 60);
  return `${min} min`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const atletaId = process.env.ATLETA_ID;

  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY não configurada na Vercel" });
  }
  if (!atletaId) {
    return res.status(500).json({ error: "ATLETA_ID não configurado na Vercel" });
  }

  try {
    const supabase = getSupabaseAdmin();
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});

    // 1. Perfil do atleta
    const { data: atleta, error: errAtleta } = await supabase
      .from("atletas")
      .select("id, nome, dias_preferidos, objetivo_atual, semana_ciclo")
      .eq("id", atletaId)
      .single();

    if (errAtleta || !atleta) {
      return res.status(500).json({
        error: "Atleta não encontrado no Supabase: " + (errAtleta?.message || "")
      });
    }

    // 2. Último teste de 3 km
    const { data: ultimoTeste } = await supabase
      .from("testes_3km")
      .select("data_teste, tempo_seg, pace_seg_km, observacao")
      .eq("atleta_id", atletaId)
      .order("data_teste", { ascending: false })
      .limit(1)
      .maybeSingle();

    // 2b. Atividades externas recentes (Zepp / Strava / GPX / manual)
    const { data: atividadesExternas } = await supabase
      .from("atividades_externas")
      .select(
        "data_atividade, titulo, origem, modalidade_raw, modalidade_canonica, distancia_km, duracao_seg, pace_seg_km, fc_media, tem_gps"
      )
      .eq("atleta_id", atletaId)
      .order("data_atividade", { ascending: false })
      .limit(20);

    const normalizadas = (atividadesExternas || []).map((a) => ({
      ...a,
      modalidade:
        a.modalidade_canonica ||
        normalizarModalidade(a.modalidade_raw, a.tem_gps, a.distancia_km)
    }));

    const corridasEfteira = normalizadas.filter(
      (a) => a.modalidade === "corrida_rua" || a.modalidade === "esteira"
    );
    const sessoesForca = normalizadas.filter((a) => a.modalidade === "forca");

    const resumoCorridas = corridasEfteira.length
      ? corridasEfteira
          .slice(0, 10)
          .map((a) => {
            const pace = a.pace_seg_km ? formatarPace(a.pace_seg_km) : "pace n/d";
            const gpsLabel = a.modalidade === "esteira" ? "sem GPS/indoor" : "GPS";
            return `- ${String(a.data_atividade).slice(0, 10)} | ${a.modalidade} (${gpsLabel}) | ${Number(a.distancia_km || 0).toFixed(2)} km | ${formatarDuracao(a.duracao_seg)} | ${pace} | FC méd: ${a.fc_media ?? "-"}`;
          })
          .join("\n")
      : "- Nenhuma corrida de rua ou esteira externa registada.";

    const resumoForca = sessoesForca.length
      ? sessoesForca
          .slice(0, 8)
          .map((a) => `- ${String(a.data_atividade).slice(0, 10)} | ${a.titulo || "Força"} | ${formatarDuracao(a.duracao_seg)} | FC méd: ${a.fc_media ?? "-"}`)
          .join("\n")
      : "- Nenhuma sessão de força externa registada.";

    // 3. Últimas 3 semanas planeadas
    const { data: semanasAntigas } = await supabase
      .from("semanas_treino")
      .select(
        "id, numero_semana, foco, km_previsto, km_realizado, treinos(dia, tipo, modalidade, descricao, km_previsto, km_real, concluido)"
      )
      .eq("atleta_id", atletaId)
      .order("numero_semana", { ascending: false })
      .limit(3);

    const ultimaSemanaNum = semanasAntigas?.[0]?.numero_semana || 0;
    const novaSemanaNum = ultimaSemanaNum + 1;

    let resumoHistorico = "Sem semanas anteriores registadas na base ainda.";
    if (semanasAntigas && semanasAntigas.length > 0) {
      resumoHistorico = semanasAntigas
        .reverse()
        .map((s) => {
          const lista = (s.treinos || [])
            .map(
              (t) =>
                `${t.dia}: [${t.modalidade || "corrida_rua"}] ${t.tipo} ${t.km_previsto}km (${t.concluido ? "FEITO" : "PENDENTE"})`
            )
            .join("; ");
          return `Semana ${s.numero_semana} (${s.foco}) | Previsto: ${s.km_previsto}km | Realizado: ${s.km_realizado}km | Treinos: ${lista}`;
        })
        .join("\n");
    }

    const pace3k = ultimoTeste ? formatarPace(ultimoTeste.pace_seg_km) : null;
    const textoTeste = ultimoTeste
      ? `Data ${ultimoTeste.data_teste}, tempo ${ultimoTeste.tempo_seg}s, pace médio ${pace3k}.`
      : "Nenhum teste de 3 km registado ainda.";

    const objetivo = body.objetivo || atleta.objetivo_atual;
    const diasDisponiveis = body.diasDisponiveis || atleta.dias_preferidos;
    const historicoExtra = body.historico ? `\nObservação extra do atleta: ${body.historico}` : "";

    const prompt = `
É um treinador de corrida de rua. Gere uma planilha semanal coerente e segura em português para a Semana ${novaSemanaNum}.

Perfil do atleta:
- Nome: ${atleta.nome}
- Objetivo atual: ${objetivo}
- Dias disponíveis: ${diasDisponiveis}
- Último teste de 3 km: ${textoTeste}
- Ciclo atual: semana ${atleta.semana_ciclo} (a cada 3 semanas de carga, reduza ~20% do volume na semana seguinte).

Atividades externas recentes (corrida de rua e esteira — calibram volume e ritmos; esteira tem fator de cautela):
${resumoCorridas}

Sessões de força recentes (carga complementar — NUNCA recalibram pace de prova nem contam como km de corrida):
${resumoForca}

Histórico recente salvo na base:
${resumoHistorico}${historicoExtra}

Regras obrigatórias:
- Inclua variedade quando fizer sentido: Intervalado (Tiros), Fartlek, Rampa, Regenerativo, Longo ou Descanso.
- Evite dois treinos intensos em dias consecutivos.
- Calibre os ritmos com base no teste de 3 km (se disponível) e nas corridas/esteira.
- "km" deve ser numérico (ex.: 9.0).
- "modalidade" deve ser exatamente um destes valores: corrida_rua, esteira, forca, outro. Se for forca, use km: 0.
- "dia" deve usar exatamente um destes valores: Segunda-feira, Terça-feira, Quarta-feira, Quinta-feira, Sexta-feira, Sábado, Domingo.
- "tipo" deve usar exatamente um destes valores: Intervalado (Tiros), Fartlek, Longo, Regenerativo, Rampa, Descanso.
`.trim();

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                foco: { type: "STRING" },
                treinos: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      dia: { type: "STRING" },
                      tipo: { type: "STRING" },
                      modalidade: { type: "STRING" },
                      desc: { type: "STRING" },
                      km: { type: "NUMBER" }
                    },
                    required: ["dia", "tipo", "modalidade", "desc", "km"]
                  }
                }
              },
              required: ["foco", "treinos"]
            }
          }
        })
      }
    );

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      return res.status(502).json({ error: "Resposta não-JSON do Gemini", detalhe: rawText.slice(0, 200) });
    }

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || "Erro ao consultar a API do Gemini"
      });
    }

    const textoJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textoJson) {
      return res.status(502).json({ error: "Gemini não retornou conteúdo estruturado" });
    }

    const plano = JSON.parse(textoJson);

    const treinosNormalizados = (plano.treinos || []).map((t) => {
      const modalidade = normalizarModalidade(t.modalidade || t.tipo, false, t.km);
      const km = modalidade === "forca" ? 0 : (Number(t.km) || 0);
      return {
        dia: t.dia,
        tipo: t.tipo,
        modalidade,
        desc: t.desc,
        km
      };
    });

    const kmPrevistoTotal = treinosNormalizados.reduce((acc, t) => acc + t.km, 0);

    // 4. Guarda a nova semana
    const { data: semanaSalva, error: errSemana } = await supabase
      .from("semanas_treino")
      .insert({
        atleta_id: atletaId,
        numero_semana: novaSemanaNum,
        foco: plano.foco,
        origem: "ia",
        km_previsto: kmPrevistoTotal,
        km_realizado: 0
      })
      .select()
      .single();

    if (errSemana || !semanaSalva) {
      return res.status(500).json({
        error: "Erro ao guardar semana no Supabase: " + (errSemana?.message || "")
      });
    }

    // 5. Guarda os treinos da semana
    const treinosParaInserir = treinosNormalizados.map((t) => ({
      semana_id: semanaSalva.id,
      dia: t.dia,
      tipo: t.tipo,
      modalidade: t.modalidade,
      descricao: t.desc,
      km_previsto: t.km,
      concluido: false
    }));

    const { data: treinosSalvos, error: errTreinos } = await supabase
      .from("treinos")
      .insert(treinosParaInserir)
      .select("id, dia, tipo, modalidade, descricao, km_previsto, concluido");

    if (errTreinos) {
      return res.status(500).json({
        error: "Erro ao guardar treinos no Supabase: " + errTreinos.message
      });
    }

    // 6. Avança ciclo
    await supabase
      .from("atletas")
      .update({
        semana_ciclo: (atleta.semana_ciclo % 4) + 1,
        updated_at: new Date().toISOString()
      })
      .eq("id", atletaId);

    return res.status(200).json({
      semanaId: semanaSalva.id,
      numeroSemana: novaSemanaNum,
      foco: plano.foco,
      treinos: (treinosSalvos || []).map((t) => ({
        id: t.id,
        dia: t.dia,
        tipo: t.tipo,
        modalidade: t.modalidade || "corrida_rua",
        desc: t.descricao,
        km: Number(t.km_previsto),
        concluido: t.concluido
      }))
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha interna" });
  }
}
