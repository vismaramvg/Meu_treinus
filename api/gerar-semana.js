import { getSupabaseAdmin } from "./_supabase.js";

function formatarPace(segPorKm) {
  if (!segPorKm || Number.isNaN(Number(segPorKm))) return null;
  const total = Math.round(Number(segPorKm));
  const min = Math.floor(total / 60);
  const seg = String(total % 60).padStart(2, "0");
  return `${min}:${seg}/km`;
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

    // 1. Busca o perfil do atleta
    const { data: atleta, error: errAtleta } = await supabase
      .from("atletas")
      .select("id, nome, dias_preferidos, objetivo_atual, semana_ciclo")
      .eq("id", atletaId)
      .single();

    if (errAtleta || !atleta) {
      return res.status(500).json({ error: "Atleta não encontrado no Supabase: " + (errAtleta?.message || "") });
    }

    // 2. Busca o último teste de 3 km
    const { data: ultimoTeste } = await supabase
      .from("testes_3km")
      .select("data_teste, tempo_seg, pace_seg_km, observacao")
      .eq("atleta_id", atletaId)
      .order("data_teste", { ascending: false })
      .limit(1)
      .maybeSingle();

    // 3. Busca as últimas 3 semanas para dar contexto real à IA
    const { data: semanasAntigas } = await supabase
      .from("semanas_treino")
      .select("id, numero_semana, foco, km_previsto, km_realizado, treinos(dia, tipo, descricao, km_previsto, km_real, concluido)")
      .eq("atleta_id", atletaId)
      .order("numero_semana", { ascending: false })
      .limit(3);

    const ultimaSemanaNum = semanasAntigas?.[0]?.numero_semana || 0;
    const novaSemanaNum = ultimaSemanaNum + 1;

    // Monta resumo compacto do histórico
    let resumoHistorico = "Sem semanas anteriores registradas no banco ainda.";
    if (semanasAntigas && semanasAntigas.length > 0) {
      resumoHistorico = semanasAntigas
        .reverse()
        .map((s) => {
          const lista = (s.treinos || [])
            .map((t) => `${t.dia}: ${t.tipo} ${t.km_previsto}km (${t.concluido ? "FEITO" : "PENDENTE"})`)
            .join("; ");
          return `Semana ${s.numero_semana} (${s.foco}) | Previsto: ${s.km_previsto}km | Realizado: ${s.km_realizado}km | Treinos: ${lista}`;
        })
        .join("\n");
    }

    const pace3k = ultimoTeste ? formatarPace(ultimoTeste.pace_seg_km) : null;
    const textoTeste = ultimoTeste
      ? `Data ${ultimoTeste.data_teste}, tempo ${ultimoTeste.tempo_seg}s, pace médio ${pace3k}.`
      : "Nenhum teste de 3 km registrado ainda.";

    // Permite override manual caso você preencha o modal no app
    const objetivo = body.objetivo || atleta.objetivo_atual;
    const diasDisponiveis = body.diasDisponiveis || atleta.dias_preferidos;
    const historicoExtra = body.historico ? `\nObservação extra do atleta: ${body.historico}` : "";

    const prompt = `
Você é um treinador de corrida de rua. Gere uma planilha semanal coerente e segura em português para a Semana ${novaSemanaNum}.

Perfil do atleta:
- Nome: ${atleta.nome}
- Objetivo atual: ${objetivo}
- Dias disponíveis: ${diasDisponiveis}
- Último teste de 3 km: ${textoTeste}
- Ciclo atual: semana ${atleta.semana_ciclo} (a cada 3 semanas de carga, reduza ~20% do volume na semana seguinte).

Histórico recente salvo no banco:
${resumoHistorico}${historicoExtra}

Regras obrigatórias:
- Inclua variedade quando fizer sentido: Intervalado (Tiros), Fartlek, Rampa, Regenerativo, Longo ou Descanso.
- Evite dois treinos intensos em dias consecutivos.
- Calibre os ritmos com base no teste de 3 km (se disponível) e no histórico.
- "km" deve ser numérico (ex.: 9.0).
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
                      desc: { type: "STRING" },
                      km: { type: "NUMBER" }
                    },
                    required: ["dia", "tipo", "desc", "km"]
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
    const kmPrevistoTotal = plano.treinos.reduce((acc, t) => acc + (Number(t.km) || 0), 0);

    // 4. Salva a nova semana no Supabase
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
      return res.status(500).json({ error: "Erro ao salvar semana no Supabase: " + (errSemana?.message || "") });
    }

    // 5. Salva os treinos da semana no Supabase
    const treinosParaInserir = plano.treinos.map((t, idx) => ({
      semana_id: semanaSalva.id,
      dia: t.dia,
      tipo: t.tipo,
      descricao: t.desc,
      km_previsto: Number(t.km) || 0,
      concluido: false,
      ordem: idx
    }));

    const { data: treinosSalvos, error: errTreinos } = await supabase
      .from("treinos")
      .insert(treinosParaInserir)
      .select("id, dia, tipo, descricao, km_previsto, concluido")
      .order("ordem", { ascending: true });

    if (errTreinos) {
      return res.status(500).json({ error: "Erro ao salvar treinos no Supabase: " + errTreinos.message });
    }

    // 6. Avança o contador de semana_ciclo do atleta
    await supabase
      .from("atletas")
      .update({
        semana_ciclo: (atleta.semana_ciclo % 4) + 1,
        updated_at: new Date().toISOString()
      })
      .eq("id", atletaId);

    // Mantém o formato que o app.js já espera
    return res.status(200).json({
      semanaId: semanaSalva.id,
      numeroSemana: novaSemanaNum,
      foco: plano.foco,
      treinos: (treinosSalvos || []).map((t) => ({
        id: t.id,
        dia: t.dia,
        tipo: t.tipo,
        desc: t.descricao,
        km: Number(t.km_previsto),
        concluido: t.concluido
      }))
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha interna" });
  }
}
