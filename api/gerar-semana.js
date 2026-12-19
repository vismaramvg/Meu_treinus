module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY não configurada na Vercel" });
  }

  try {
    const { objetivo, historico, diasDisponiveis = "Terça, Quinta, Sexta, Domingo" } = req.body || {};

    const prompt = `
Você é um treinador de corrida de rua. Gere uma planilha semanal coerente e segura em português.
Perfil e contexto do atleta:
- Histórico recente: ${historico || "Treinos de 10k a 15k, tiros de 1 km em torno de 4:25/km."}
- Objetivo atual: ${objetivo || "Manter base aeróbia e melhorar consistência nos 10 km e 15 km."}
- Dias disponíveis: ${diasDisponiveis}

Regras:
- Inclua variedade quando fizer sentido: Intervalado (Tiros), Fartlek, Rampa, Regenerativo, Longo ou Descanso.
- Evite dois treinos intensos em dias consecutivos.
- "km" deve ser numérico (ex.: 9.0).
- "dia" deve usar exatamente um destes valores: Segunda-feira, Terça-feira, Quarta-feira, Quinta-feira, Sexta-feira, Sábado, Domingo.
- "tipo" deve usar exatamente um destes valores: Intervalado (Tiros), Fartlek, Longo, Regenerativo, Rampa, Descanso.
`.trim();

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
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

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || "Erro ao consultar a API do Gemini"
      });
    }

    const textoJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const plano = JSON.parse(textoJson);

    return res.status(200).json(plano);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Falha interna" });
  }
}
,
