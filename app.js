const STORAGE_KEY = "meu_treinus_dados_v1";

// Semana exemplo baseada no seu perfil (tiros 4:25/km, longão 15km)
const semanaInicial = [
  { id: 1, dia: "Terça-feira", tipo: "Intervalado (Tiros)", desc: "2 km aq + 6x 1000m @ 4:25/km (2 min trote) + 1 km desaq", km: 9.0, concluido: false },
  { id: 2, dia: "Quinta-feira", tipo: "Fartlek", desc: "8 km variando: 3 min forte (4:35/km) / 2 min leve (5:40/km)", km: 8.0, concluido: false },
  { id: 3, dia: "Sexta-feira", tipo: "Regenerativo", desc: "5 km bem leve, foco em soltura", km: 5.0, concluido: false },
  { id: 4, dia: "Domingo", tipo: "Longo", desc: "15 km ritmo confortável e constante (~5:40/km)", km: 15.0, concluido: false }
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
    totalKm += Number(t.km);
    if (t.concluido) kmConcluido += Number(t.km);

    const card = document.createElement("div");
    card.className = `card ${t.concluido ? "concluido" : ""}`;
    card.innerHTML = `
      <div class="card-header">
        <strong>${t.dia}</strong>
        <span class="badge">${t.tipo}</span>
      </div>
      <p>${t.desc}</p>
      <small style="color: var(--muted)">Previsto: ${t.km} km</small>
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

// Modal
const modal = document.getElementById("modal-treino");
document.getElementById("btn-novo").onclick = () => modal.classList.remove("hidden");
document.getElementById("btn-fechar-modal").onclick = () => modal.classList.add("hidden");

document.getElementById("form-treino").onsubmit = (e) => {
  e.preventDefault();
  treinos.push({
    id: Date.now(),
    dia: document.getElementById("treino-dia").value,
    tipo: document.getElementById("treino-tipo").value,
    desc: document.getElementById("treino-desc").value,
    km: parseFloat(document.getElementById("treino-km").value),
    concluido: false
  });
  modal.classList.add("hidden");
  e.target.reset();
  salvar();
};

// Placeholder da Fase 2 (Integração IA)
document.getElementById("btn-gerar-ia").onclick = () => {
  alert("Na Fase 2 vamos conectar este botão à API do Gemini para substituir ou gerar a semana automaticamente!");
};

renderizar();
