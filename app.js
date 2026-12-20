const STORAGE_KEY = "meu_treinus_dados_v1";

const semanaInicial = [
  { id: 1, dia: "Terça-feira", tipo: "Intervalado (Tiros)", modalidade: "corrida_rua", desc: "2 km aq + 6x 1000m @ 4:25/km (2 min trote) + 1 km desaq", km: 9.0, concluido: false },
  { id: 2, dia: "Quinta-feira", tipo: "Fartlek", modalidade: "corrida_rua", desc: "8 km variando: 3 min forte (4:35/km) / 2 min leve (5:40/km)", km: 8.0, concluido: false },
  { id: 3, dia: "Sexta-feira", tipo: "Regenerativo", modalidade: "corrida_rua", desc: "5 km bem leve, foco em soltura", km: 5.0, concluido: false },
  { id: 4, dia: "Domingo", tipo: "Longo", modalidade: "corrida_rua", desc: "15 km ritmo confortável e constante (~5:40/km)", km: 15.0, concluido: false }
];

let treinos = JSON.parse(localStorage.getItem(STORAGE_KEY)) || semanaInicial;

function salvar() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(treinos));
  renderizar();
}

function renderizar() {
  const container = document.getElementById("lista-treinos");
  container.innerHTML = "";

  let totalKm = 0;
  let kmConcluido = 0;

  treinos.forEach(t => {
    const mod = t.modalidade || "corrida_rua";
    const kmNum = Number(t.km) || 0;
    totalKm += kmNum;
    if (t.concluido) kmConcluido += kmNum;

    const card = document.createElement("div");
    card.className = `card ${t.concluido ? "concluido" : ""}`;
    card.innerHTML = `
      <div class="card-header">
        <strong>${t.dia}</strong>
        <span class="badge badge-${mod}">${t.tipo} · ${mod.replace("_", " ")}</span>
      </div>
      <p>${t.desc}</p>
      <small style="color: var(--muted)">Previsto: ${kmNum} km</small>
      <div class="card-actions">
        <button class="${t.concluido ? "btn-done" : "btn-secondary"}" onclick="alternarConcluido(${t.id})">
          ${t.concluido ? "Feito ✓" : "Marcar Feito"}
        </button>
        <button class="btn-secondary" onclick="excluirTreino(${t.id})">Excluir</button>
      </div>
    `;
    container.appendChild(card);
  });

  document.getElementById("resumo-semana").textContent =
    `Previsto: ${totalKm.toFixed(1)} km | Concluído: ${kmConcluido.toFixed(1)} km`;
}

window.alternarConcluido = (id) => {
  treinos = treinos.map(t => t.id === id ? { ...t, concluido: !t.concluido } : t);
  salvar();
};

window.excluirTreino = (id) => {
  treinos = treinos.filter(t => t.id !== id);
  salvar();
};

// Modal de treino manual
const modal = document.getElementById("modal-treino");
document.getElementById("btn-novo").onclick = () => modal.classList.remove("hidden");
document.getElementById("btn-fechar-modal").onclick = () => modal.classList.add("hidden");

document.getElementById("form-treino").onsubmit = (e) => {
  e.preventDefault();
  treinos.push({
    id: Date.now(),
    dia: document.getElementById("treino-dia").value,
    tipo: document.getElementById("treino-tipo").value,
    modalidade: "corrida_rua",
    desc: document.getElementById("treino-desc").value,
    km: parseFloat(document.getElementById("treino-km").value),
    concluido: false
  });
  modal.classList.add("hidden");
  e.target.reset();
  salvar();
};

// Parser GPX (Haversine + duração + FC média ignorando 0)
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function parsearGpx(file) {
  const texto = await file.text();
  const xml = new DOMParser().parseFromString(texto, "text/xml");
  const pts = Array.from(xml.querySelectorAll("trkpt"));
  if (!pts.length) return null;

  let distKm = 0;
  const tempos = [];
  const hrs = [];

  for (let i = 0; i < pts.length; i++) {
    const lat = parseFloat(pts[i].getAttribute("lat"));
    const lon = parseFloat(pts[i].getAttribute("lon"));
    if (i > 0 && !Number.isNaN(lat) && !Number.isNaN(lon)) {
      const prevLat = parseFloat(pts[i - 1].getAttribute("lat"));
      const prevLon = parseFloat(pts[i - 1].getAttribute("lon"));
      if (!Number.isNaN(prevLat) && !Number.isNaN(prevLon)) {
        distKm += haversineKm(prevLat, prevLon, lat, lon);
      }
    }
    const timeEl = pts[i].querySelector("time");
    if (timeEl?.textContent) tempos.push(Date.parse(timeEl.textContent));

    const hrEl = pts[i].querySelector("hr, gpxtpx\\:hr");
    const hrVal = Number(hrEl?.textContent);
    if (hrVal > 0) hrs.push(hrVal);
  }

  const duracaoSeg =
    tempos.length >= 2 ? Math.max(0, Math.round((tempos[tempos.length - 1] - tempos[0]) / 1000)) : 0;
  const fcMedia = hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null;
  const nomeTrilha = xml.querySelector("trk > name")?.textContent?.trim();

  return {
    titulo: nomeTrilha || file.name.replace(/\.gpx$/i, ""),
    distanciaKm: Number(distKm.toFixed(2)),
    duracaoSeg,
    fcMedia,
    temGps: pts.length > 1
  };
}

// Modal de importação GPX / esteira / força
const modalImportar = document.getElementById("modal-importar");
const formImportar = document.getElementById("form-importar");
const inputArquivo = document.getElementById("imp-arquivo");
const btnSubmitImportar = document.getElementById("btn-submit-importar");

document.getElementById("btn-importar").onclick = () => modalImportar.classList.remove("hidden");
document.getElementById("btn-fechar-importar").onclick = () => modalImportar.classList.add("hidden");

inputArquivo.onchange = async () => {
  const file = inputArquivo.files?.[0];
  if (!file) return;
  const info = await parsearGpx(file);
  if (!info) return;
  document.getElementById("imp-titulo").value = info.titulo;
  document.getElementById("imp-km").value = info.distanciaKm;
  if (info.duracaoSeg > 0) {
    document.getElementById("imp-min").value = (info.duracaoSeg / 60).toFixed(1);
  }
  if (info.fcMedia) {
    document.getElementById("imp-fc").value = info.fcMedia;
  }
};

formImportar.onsubmit = async (e) => {
  e.preventDefault();
  const modalidade = document.getElementById("imp-modalidade").value;
  const minutos = Number(document.getElementById("imp-min").value) || 0;
  const temArquivo = Boolean(inputArquivo.files?.[0]);
  const temGps = modalidade === "corrida_rua" && temArquivo;

  const payload = {
    titulo: document.getElementById("imp-titulo").value.trim(),
    origem: temArquivo ? "zepp_gpx" : "manual",
    modalidade_raw: modalidade,
    modalidade_canonica: modalidade,
    distancia_km: modalidade === "forca" ? 0 : Number(document.getElementById("imp-km").value) || 0,
    duracao_seg: Math.round(minutos * 60),
    fc_media: document.getElementById("imp-fc").value ? Number(document.getElementById("imp-fc").value) : null,
    tem_gps: temGps,
    observacao: document.getElementById("imp-obs").value.trim()
  };

  btnSubmitImportar.disabled = true;
  btnSubmitImportar.textContent = "Salvando...";

  try {
    const resp = await fetch("/api/importar-atividade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }

    modalImportar.classList.add("hidden");
    formImportar.reset();
    alert(`Salvo em atividades_externas como "${payload.modalidade_canonica}".`);
    await carregarHistorico();
  } catch (err) {
    alert(`Erro ao importar: ${err.message}`);
  } finally {
    btnSubmitImportar.disabled = false;
    btnSubmitImportar.textContent = "Salvar";
  }
};

// Modal de geração por IA
const modalIa = document.getElementById("modal-ia");
const formIa = document.getElementById("form-ia");
const btnSubmitIa = document.getElementById("btn-submit-ia");

document.getElementById("btn-gerar-ia").onclick = () => modalIa.classList.remove("hidden");
document.getElementById("btn-fechar-ia").onclick = () => modalIa.classList.add("hidden");

formIa.onsubmit = async (e) => {
  e.preventDefault();

  const payload = {
    objetivo: document.getElementById("ia-objetivo").value.trim(),
    historico: document.getElementById("ia-historico").value.trim(),
    diasDisponiveis: document.getElementById("ia-dias").value.trim()
  };

  btnSubmitIa.disabled = true;
  btnSubmitIa.textContent = "Gerando...";

  try {
    const resp = await fetch("/api/gerar-semana", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const rawText = await resp.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error(`HTTP ${resp.status}: ${rawText.slice(0, 180) || "Resposta vazia"}`);
    }

    if (!resp.ok || !Array.isArray(data.treinos)) {
      throw new Error(data.error || `HTTP ${resp.status}: Resposta inválida da IA`);
    }

    treinos = data.treinos.map((t, idx) => ({
      id: Date.now() + idx,
      dia: t.dia,
      tipo: t.tipo,
      modalidade: t.modalidade || "corrida_rua",
      desc: t.desc,
      km: Number(t.km) || 0,
      concluido: false
    }));

    modalIa.classList.add("hidden");
    salvar();
    if (data.foco) {
      document.getElementById("resumo-semana").title = `Foco: ${data.foco}`;
    }
    await carregarHistorico();
  } catch (err) {
    alert(`Erro ao gerar semana: ${err.message}`);
  } finally {
    btnSubmitIa.disabled = false;
    btnSubmitIa.textContent = "Gerar";
  }
};

// Histórico de atividades e semanas
function formatarPaceCurto(segPorKm) {
  if (!segPorKm || Number.isNaN(Number(segPorKm))) return "-";
  const total = Math.round(Number(segPorKm));
  const min = Math.floor(total / 60);
  const seg = String(total % 60).padStart(2, "0");
  return `${min}:${seg}/km`;
}

function formatarDuracaoCurta(seg) {
  const s = Number(seg) || 0;
  if (s <= 0) return "-";
  const min = Math.floor(s / 60);
  const resto = s % 60;
  return `${min}m${String(resto).padStart(2, "0")}s`;
}

function renderizarAtividades(atividades = []) {
  const container = document.getElementById("lista-atividades");
  if (!container) return;

  if (!atividades.length) {
    container.innerHTML = `<p class="vazio">Nenhuma atividade encontrada ainda em atividades_externas.</p>`;
    return;
  }

  container.innerHTML = atividades.map((a) => {
    const mod = a.modalidade_canonica || "outro";
    const data = String(a.data_atividade || "").slice(0, 10);
    const dist = mod === "forca" ? "Sem km" : `${Number(a.distancia_km || 0).toFixed(2)} km`;
    const pace = mod === "forca" ? "" : ` · Pace: ${formatarPaceCurto(a.pace_seg_km)}`;
    const fc = a.fc_media ? ` · FC méd: ${a.fc_media} bpm` : "";

    return `
      <div class="item-atividade">
        <div class="item-topo">
          <strong>${a.titulo || "Atividade"}</strong>
          <span class="badge badge-${mod}">${mod.replace("_", " ")}</span>
        </div>
        <span class="item-meta">${data} · ${dist} · ${formatarDuracaoCurta(a.duracao_seg)}${pace}${fc} · ${a.origem}</span>
      </div>
    `;
  }).join("");
}

function renderizarSemanas(semanas = []) {
  const container = document.getElementById("lista-semanas");
  if (!container) return;

  if (!semanas.length) {
    container.innerHTML = `<p class="vazio">Nenhuma semana salva no Supabase ainda.</p>`;
    return;
  }

  container.innerHTML = semanas.map((s) => {
    const listaTreinos = (s.treinos || []).map((t) => {
      const mod = t.modalidade || "corrida_rua";
      const status = t.concluido ? "✓" : "○";
      return `<li>${status} <strong>${t.dia}:</strong> ${t.tipo} (${mod.replace("_", " ")}) — ${Number(t.km_previsto || 0)} km</li>`;
    }).join("");

    return `
      <div class="card-semana">
        <div class="item-topo">
          <strong>Semana ${s.numero_semana}</strong>
          <span class="badge">${Number(s.km_previsto || 0).toFixed(1)} km previstos</span>
        </div>
        <span class="item-meta">${s.foco || "Sem foco informado"}</span>
        <ul class="semana-treinos">${listaTreinos || "<li>Sem treinos detalhados.</li>"}</ul>
      </div>
    `;
  }).join("");
}

async function carregarHistorico() {
  try {
    const resp = await fetch("/api/historico");
    if (!resp.ok) return;
    const data = await resp.json();
    renderizarAtividades(data.atividades || []);
    renderizarSemanas(data.semanas || []);
  } catch (err) {
    console.warn("Falha ao carregar histórico:", err);
  }
}

async function sincronizarIntervals(mostrarStatus = true) {
  const elStatus = document.getElementById("status-sync");
  if (mostrarStatus && elStatus) elStatus.textContent = "Sync Intervals: sincronizando...";

  try {
    const resp = await fetch("/api/sync-intervals", { method: "POST" });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);

    if (elStatus) {
      elStatus.textContent = `Sync Intervals: OK (${data.sincronizadas} atividade(s) nos últimos 14 dias)`;
    }
  } catch (err) {
    if (elStatus) elStatus.textContent = `Sync Intervals: erro (${err.message})`;
  } finally {
    await carregarHistorico();
  }
}

const btnAtualizarHistorico = document.getElementById("btn-atualizar-historico");
if (btnAtualizarHistorico) {
  btnAtualizarHistorico.onclick = () => sincronizarIntervals(true);
}

renderizar();
sincronizarIntervals(true);
