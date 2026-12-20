export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Método não permitido" });
  }

  const activityId = String(req.query?.id || "").trim();
  if (!activityId) {
    return res.status(400).json({ error: "Parâmetro id obrigatório" });
  }

  const apiKey = process.env.INTERVALS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "INTERVALS_API_KEY não configurada" });
  }

  try {
    const auth = Buffer.from(`API_KEY:${apiKey}`).toString("base64");
    const types = "time,distance,heartrate,velocity_smooth";
    const url = `https://intervals.icu/api/v1/activity/${encodeURIComponent(activityId)}/streams.json?types=${encodeURIComponent(types)}`;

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

    const streams = await resp.json();
    const timeStream = Array.isArray(streams?.time) ? streams.time : [];
    const hrStream = Array.isArray(streams?.heartrate) ? streams.heartrate : [];
    const velStream = Array.isArray(streams?.velocity_smooth) ? streams.velocity_smooth : [];

    // Amostragem para manter o payload leve no gráfico (até ~80 pontos)
    const total = Math.max(timeStream.length, hrStream.length, velStream.length);
    const passo = total > 80 ? Math.ceil(total / 80) : 1;

    const pontos = [];
    for (let i = 0; i < total; i += passo) {
      const seg = Number(timeStream[i] ?? i);
      const vel = Number(velStream[i] || 0); // m/s
      const paceMinKm = vel > 0.5 ? Number((1000 / vel / 60).toFixed(2)) : null;
      const hr = hrStream[i] > 0 ? Math.round(Number(hrStream[i])) : null;

      pontos.push({
        min: Number((seg / 60).toFixed(1)),
        pace_min_km: paceMinKm,
        fc_bpm: hr
      });
    }

    return res.status(200).json({ id: activityId, pontos });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha ao buscar streams" });
  }
}
