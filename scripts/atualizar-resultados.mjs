// Atualiza data/*.txt com os sorteios novos. Roda no GitHub Actions (Node 20, sem dependências).
import { readFileSync, writeFileSync } from "node:fs";

const JOGOS = {
  lf: { caixa: "lotofacil", alt: "lotofacil", n: 15 },
  ms: { caixa: "megasena", alt: "megasena", n: 6 },
  mm: { caixa: "maismilionaria", alt: "maismilionaria", n: 6 },
  tm: { caixa: "timemania", alt: "timemania", n: 7 },
  lm: { caixa: "lotomania", alt: "lotomania", n: 20 },
  qn: { caixa: "quina", alt: "quina", n: 5 },
  ds: { caixa: "diadesorte", alt: "diadesorte", n: 7 },
};
const MESES = ["JANEIRO", "FEVEREIRO", "MARCO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const normMes = (m) => { const s = String(m || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim(); const n = parseInt(s, 10); if (n >= 1 && n <= 12) return MESES[n - 1]; return MESES.find((x) => s.startsWith(x.slice(0, 3))) || ""; };
const ALIAS = { "BRASIL DE PELOTAS/RS": "BRASIL/RS", "SAORAIMUNDO/RR": "SAO RAIMUNDO/RR", "SAMP CORREA/MA": "SAMPAIO CORREA/MA", "CEILANDIA ESPORTE/DF": "CEILANDIA/DF", "ATLETICO-MG/MG": "ATLETICO/MG", "VIORIA/BA": "VITORIA/BA", "CONFIANCA SAF/SE": "CONFIANCA/SE", "ATLETICO/PR": "ATHLETICO/PR" };
const normTime = (t) => { const s = String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").replace(/ \//g, "/").trim(); return ALIAS[s] || s; };
const pad = (x) => String(x).padStart(2, "0");

async function getJSON(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (lotofacil-lab)", accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  return null;
}
// Converte as respostas da Caixa ou da API alternativa para uma linha de texto do app
function linha(g, d) {
  const cfg = JOGOS[g];
  const conc = +(d.numero ?? d.concurso);
  const data = d.dataApuracao ?? d.data ?? "";
  const dez = (d.listaDezenas ?? d.dezenas ?? []).map(Number).sort((a, b) => a - b);
  if (!conc || dez.length !== cfg.n) return null;
  let l = `${conc};${data};${dez.map(pad).join(",")}`;
  if (g === "mm") {
    const tr = (d.trevosSorteados ?? d.listaTrevos ?? d.trevos ?? []).map(Number).sort((a, b) => a - b);
    if (tr.length !== 2) return null;
    l += `;${tr.join(",")}`;
  }
  if (g === "tm") l += `;${normTime(d.nomeTimeCoracaoMesSorte ?? d.timeCoracao ?? "")}`;
  if (g === "ds") { const m = normMes(d.nomeTimeCoracaoMesSorte ?? d.mesSorte ?? ""); if (!m) return null; l += `;${m}`; }
  return { conc, l };
}
async function sorteio(g, n, altPrimeiro = false) {
  const c = JOGOS[g];
  const urls = [
    `https://servicebus2.caixa.gov.br/portaldeloterias/api/${c.caixa}${n ? "/" + n : ""}`,
    `https://loteriascaixa-api.herokuapp.com/api/${c.alt}/${n || "latest"}`,
  ];
  if (altPrimeiro) urls.reverse();
  for (const u of urls) { const d = await getJSON(u); const x = d && linha(g, d); if (x) return x; }
  return null;
}

let mudou = false;
for (const g of Object.keys(JOGOS)) {
  const arq = `data/${g}.txt`;
  let txt = ""; try { txt = readFileSync(arq, "utf8"); } catch {}
  const linhas = txt.trim() ? txt.trim().split("\n") : [];
  const ultimo = linhas.length ? Math.max(...linhas.map((l) => parseInt(l, 10))) : 0;
  const atual = await sorteio(g, null);
  if (!atual) { console.log(`${g}: sem resposta das fontes`); continue; }
  const novos = [];
  const falta = atual.conc - ultimo;
  if (falta > 30) {
    // carga inicial (histórico inteiro): busca em blocos paralelos, fonte alternativa primeiro
    for (let c = ultimo + 1; c <= atual.conc; c += 10) {
      const lote = [];
      for (let k = c; k < Math.min(c + 10, atual.conc + 1); k++) lote.push(k === atual.conc ? Promise.resolve(atual) : sorteio(g, k, true));
      const res = await Promise.all(lote);
      const furo = res.findIndex((x) => !x);
      if (furo >= 0) { res.slice(0, furo).forEach((x) => novos.push(x.l)); console.log(`${g}: parei no concurso ${c + furo}`); break; }
      res.forEach((x) => novos.push(x.l));
    }
  } else for (let c = ultimo + 1; c <= atual.conc; c++) {
    const x = c === atual.conc ? atual : await sorteio(g, c);
    if (!x) { console.log(`${g}: não consegui o concurso ${c}`); break; }
    novos.push(x.l);
  }
  if (novos.length) {
    writeFileSync(arq, [...novos.reverse(), ...linhas].join("\n") + "\n");
    mudou = true;
  }
  console.log(`${g}: último ${ultimo}, fonte ${atual.conc}, ${novos.length} novos`);
}
console.log(mudou ? "Arquivos atualizados." : "Nada novo.");
