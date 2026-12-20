export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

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
    const headers = {
      Authorization: `Basic ${auth}`,
      "User-Agent": "Mozilla/5.0 MeuTreinus/1.0"
    };

    const listasDeTipos = [
      "time,distance,heartrate,velocity_smooth,cadence",
      "time,distance,heartrate,velocity_smooth",
      "time,distance,velocity_smooth"
    ];

    let streams = null;
    let ultimoErro = "";

    for (const types of listasDeTipos) {
      const url = `https://intervals.icu/api/v1/activity/${encodeURIComponent(activityId)}/streams.json?types=${encodeURIComponent(types)}`;
      const resp = await fetch(url, { headers });

      if (resp.ok) {
        const raw = await resp.text();
        try {
          streams = JSON.parse(raw);
          break;
        } catch {
          ultimoErro = `Resposta não-JSON para (${types})`;
        }
      } else {
        ultimoErro = `HTTP ${resp.status} para (${types}): ${(await resp.text()).slice(0, 180)}`;
      }
    }

    if (!streams) {
      return res.status(502).json({ error: `Intervals.icu: ${ultimoErro || "sem streams"}` });
    }

    // Normaliza array [{ type, data }] OU objeto { time: [...] }
    const mapa = {};
    if (Array.isArray(streams)) {
      for (const item of streams) {
        if (item?.type && Array.isArray(item.data)) {
          mapa[item.type] = item.data;
        }
      }
    } else if (streams && typeof streams === "object") {
      Object.assign(mapa, streams);
    }

    const timeStream = Array.isArray(mapa.time) ? mapa.time : [];
    const distStream = Array.isArray(mapa.distance) ? mapa.distance : [];
    const hrStream = Array.isArray(mapa.heartrate) ? mapa.heartrate : [];
    const velStream = Array.isArray(mapa.velocity_smooth) ? mapa.velocity_smooth : [];
    const cadStream = Array.isArray(mapa.cadence) ? mapa.cadence : [];

    const total = Math.max(
      timeStream.length,
      distStream.length,
      hrStream.length,
      velStream.length,
      cadStream.length
    );

    if (!total) {
      return res.status(200).json({ id: activityId, porTempo: [], porKm: [] });
    }

    // 1) Série POR TEMPO (até ~70 pontos)
    const passo = total > 70 ? Math.ceil(total / 70) : 1;
    const porTempo = [];
    for (let i = 0; i < total; i += passo) {
      const seg = Number(timeStream[i] ?? i);
      const min = Math.floor(seg / 60);
      const resto = String(Math.floor(seg % 60)).padStart(2, "0");
      const vel = Number(velStream[i] || 0);
      const paceMinKm = vel > 0.5 ? Number((1000 / vel / 60).toFixed(2)) : null;
      const hr = hrStream[i] > 0 ? Math.round(Number(hrStream[i])) : null;
      const cad = cadStream[i] > 0 ? Math.round(Number(cadStream[i])) : null;

      porTempo.push({
        label: `${min}:${resto}`,
        pace_min_km: paceMinKm,
        fc_bpm: hr,
        cadencia: cad
      });
    }

    // 2) Série POR KM (splits a cada 1000 m)
    const porKm = [];
    if (distStream.length > 0) {
      let kmAtual = 1;
      let somaVel = 0;
      let qtdVel = 0;
      let somaHr = 0;
      let qtdHr = 0;
      let somaCad = 0;
      let qtdCad = 0;

      for (let i = 0; i < total; i++) {
        const dist = Number(distStream[i] || 0);
        const vel = Number(velStream[i] || 0);
        const hr = Number(hrStream[i] || 0);
        const cad = Number(cadStream[i] || 0);

        if (vel > 0.5) { somaVel += vel; qtdVel += 1; }
        if (hr > 0) { somaHr += hr; qtdHr += 1; }
        if (cad > 0) { somaCad += cad; qtdCad += 1; }

        if (dist >= kmAtual * 1000) {
          const velMedia = qtdVel > 0 ? somaVel / qtdVel : 0;
          porKm.push({
            label: `${kmAtual} km`,
            pace_min_km: velMedia > 0.5 ? Number((1000 / velMedia / 60).toFixed(2)) : null,
            fc_bpm: qtdHr > 0 ? Math.round(somaHr / qtdHr) : null,
            cadencia: qtdCad > 0 ? Math.round(somaCad / qtdCad) : null
          });
          kmAtual += 1;
          somaVel = 0;
          qtdVel = 0;
          somaHr = 0;
          qtdHr = 0;
          somaCad = 0;
          qtdCad = 0;
        }
      }

      // Trecho final parcial (> 150 m)
      const distFinal = Number(distStream[distStream.length - 1] || 0);
      if ((qtdVel > 0 || qtdHr > 0) && distFinal > (kmAtual - 1) * 1000 + 150) {
        const velMedia = qtdVel > 0 ? somaVel / qtdVel : 0;
        porKm.push({
          label: `${(distFinal / 1000).toFixed(2)} km`,
          pace_min_km: velMedia > 0.5 ? Number((1000 / velMedia / 60).toFixed(2)) : null,
          fc_bpm: qtdHr > 0 ? Math.round(somaHr / qtdHr) : null,
          cadencia: qtdCad > 0 ? Math.round(somaCad / qtdCad) : null
        });
      }
    }

    return res.status(200).json({ id: activityId, porTempo, porKm });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Falha ao buscar streams" });
  }
}
