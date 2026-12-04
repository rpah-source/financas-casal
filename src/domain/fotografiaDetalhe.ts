import { diasNoMes, montarData, partesData } from './dates';
import { entraNaAnalise } from './fotografia';
import type { Lancamento, Natureza, Pessoa, RegistroGenerico } from './types';
import { normalizar } from './valores';

/**
 * Detalhes da tela Fotografia (SPEC 10.5): itens por natureza, ranking de
 * categorias, tabulação das dívidas e compras parceladas. Só contas puras.
 */

const cent = (v: number) => Math.round(Number(v || 0) * 100);

export function mesesAntes(mes: string, n: number): string {
  const { ano, mes: m } = partesData(`${mes}-01`);
  const d = new Date(Date.UTC(ano, m - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function limitesDoMes(mes: string): [string, string] {
  const { ano, mes: m } = partesData(`${mes}-01`);
  return [montarData(ano, m, 1), montarData(ano, m, diasNoMes(ano, m))];
}

function doMes(lancamentos: Lancamento[], mes: string): Lancamento[] {
  const [ini, fim] = limitesDoMes(mes);
  return lancamentos.filter((l) => entraNaAnalise(l) && l.data_competencia >= ini && l.data_competencia <= fim);
}

// ---------- Itens de uma natureza (Fixas por item, Projetos/sonhos) ----------

export interface ItemNatureza {
  nome: string;
  realizado: number;
  falta: number;
  total: number;
  quantidade: number;
}

/**
 * Despesas de uma natureza no mês, agrupadas: pela recorrência (fixas) ou
 * pelo projeto/área (sonhos), senão pela descrição. Maior total primeiro.
 */
export function itensDaNatureza(lancamentos: Lancamento[], mes: string, natureza: Exclude<Natureza, 'nenhuma'>): ItemNatureza[] {
  const grupos = new Map<string, { nome: string; r: number; f: number; n: number }>();
  for (const l of doMes(lancamentos, mes)) {
    if (l.tipo !== 'despesa' || l.natureza !== natureza) continue;
    const nome = (natureza === 'sonho' && l.projeto_area) || l.descricao || l.subcategoria || l.categoria || 'Sem descrição';
    const chave = natureza === 'sonho' && l.projeto_area ? `p:${normalizar(l.projeto_area)}` : l.recorrencia_id ? `r:${l.recorrencia_id}` : `d:${normalizar(nome)}`;
    const g = grupos.get(chave) ?? { nome, r: 0, f: 0, n: 0 };
    if (l.status === 'realizado') g.r += cent(l.valor);
    else g.f += cent(l.valor);
    g.n++;
    grupos.set(chave, g);
  }
  return [...grupos.values()]
    .map((g) => ({ nome: g.nome, realizado: g.r / 100, falta: g.f / 100, total: (g.r + g.f) / 100, quantidade: g.n }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// ---------- Categorias ----------

export interface LinhaCategoria {
  categoria: string;
  total: number;
  porPessoa: Record<Pessoa, number>;
  /** Média dos 3 meses anteriores que têm gastos lançados; `null` sem dados. */
  media3: number | null;
}

export interface RankingCategorias {
  linhas: LinhaCategoria[];
  total: number;
  porPessoa: Record<Pessoa, number>;
  /** Quantos dos 3 meses anteriores tinham gastos (base da média). */
  mesesComparados: number;
}

const zeroPessoas = (): Record<Pessoa, number> => ({ pessoa1: 0, pessoa2: 0, casal: 0 });

/** Ranking de gastos do mês por categoria (SPEC 10.5), com média dos 3 meses anteriores e corte por pessoa. */
export function rankingCategorias(lancamentos: Lancamento[], mes: string, filtroPessoa: Pessoa | '' = ''): RankingCategorias {
  const gastos = (m: string) =>
    doMes(lancamentos, m).filter((l) => l.tipo === 'despesa' && (!filtroPessoa || l.quem === filtroPessoa));
  const nomeCat = (l: Lancamento) => l.categoria || 'Sem categoria';

  const atual = new Map<string, { total: number; porPessoa: Record<Pessoa, number> }>();
  const totalPessoas = zeroPessoas();
  for (const l of gastos(mes)) {
    const c = atual.get(nomeCat(l)) ?? { total: 0, porPessoa: zeroPessoas() };
    c.total += cent(l.valor);
    c.porPessoa[l.quem] += cent(l.valor);
    totalPessoas[l.quem] += cent(l.valor);
    atual.set(nomeCat(l), c);
  }

  // Média: só os meses anteriores que têm algum gasto lançado (senão a média sairia baixa à toa).
  const anteriores = [1, 2, 3].map((n) => gastos(mesesAntes(mes, n))).filter((ls) => ls.length > 0);
  const somaAnterior = new Map<string, number>();
  for (const ls of anteriores) for (const l of ls) somaAnterior.set(nomeCat(l), (somaAnterior.get(nomeCat(l)) ?? 0) + cent(l.valor));

  const nomes = new Set([...atual.keys()]);
  const linhas = [...nomes].map((categoria) => {
    const a = atual.get(categoria)!;
    const porPessoa = { pessoa1: a.porPessoa.pessoa1 / 100, pessoa2: a.porPessoa.pessoa2 / 100, casal: a.porPessoa.casal / 100 };
    const media3 = anteriores.length ? Math.round((somaAnterior.get(categoria) ?? 0) / anteriores.length) / 100 : null;
    return { categoria, total: a.total / 100, porPessoa, media3 };
  });
  linhas.sort((x, y) => y.total - x.total || x.categoria.localeCompare(y.categoria, 'pt-BR'));
  const total = linhas.reduce((s, l) => s + cent(l.total), 0) / 100;
  return {
    linhas,
    total,
    porPessoa: { pessoa1: totalPessoas.pessoa1 / 100, pessoa2: totalPessoas.pessoa2 / 100, casal: totalPessoas.casal / 100 },
    mesesComparados: anteriores.length,
  };
}

// ---------- Dívidas ----------

export interface LinhaDivida {
  id: string;
  credor: string;
  tipo: string;
  jurosMesPct: number | null;
  valorParaQuitar: number | null;
  totalParcelado: number | null;
  parcelasRestantes: number | null;
  valorParcela: number | null;
  controlada: boolean;
  descontadaEmFolha: boolean;
  quitada: boolean;
}

const numOuNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Tabulação das dívidas (SPEC 10.5): só os dados, sem orientar o que quitar.
 * Parcelas mensais = soma das parcelas das dívidas que ainda têm parcelas
 * (inclusive as descontadas em folha, que aparecem aqui mas não geram saída de caixa).
 */
export function tabulacaoDividas(dividas: RegistroGenerico[]): { linhas: LinhaDivida[]; parcelasMensais: number; paraQuitar: number } {
  const linhas = dividas
    .filter((d) => !d.excluido)
    .map((d) => {
      const restantes = numOuNull(d.parcelas_restantes);
      return {
        id: String(d.id ?? ''),
        credor: String(d.credor ?? ''),
        tipo: String(d.tipo ?? 'outro'),
        jurosMesPct: numOuNull(d.juros_mes_pct),
        valorParaQuitar: numOuNull(d.valor_para_quitar),
        totalParcelado: numOuNull(d.total_parcelado),
        parcelasRestantes: restantes,
        valorParcela: numOuNull(d.valor_parcela),
        controlada: d.controlada !== false,
        descontadaEmFolha: d.descontada_em_folha === true,
        quitada: restantes === 0,
      };
    })
    .sort((a, b) => Number(a.quitada) - Number(b.quitada) || a.credor.localeCompare(b.credor, 'pt-BR'));
  const ativas = linhas.filter((l) => !l.quitada);
  return {
    linhas,
    parcelasMensais: ativas.reduce((s, l) => s + cent(l.valorParcela ?? 0), 0) / 100,
    paraQuitar: ativas.reduce((s, l) => s + cent(l.valorParaQuitar ?? 0), 0) / 100,
  };
}

// ---------- Compras parceladas ----------

export interface CompraParcelada {
  id: string;
  descricao: string;
  valorTotal: number;
  parcelas: number;
  pagas: number;
  restantes: number;
  valorRestante: number;
  /** Quanto cai em cada mês futuro (pelo mês do caixa, isto é, da fatura). */
  porMes: number[];
}

/**
 * Compras parceladas ativas (SPEC 10.5): total, parcelas pagas e quanto ainda
 * compromete cada um dos próximos `meses` meses, a partir do mês de `hoje`.
 */
export function parcelamentosAtivos(p: {
  lancamentos: Lancamento[];
  parcelamentos: RegistroGenerico[];
  hoje: string;
  meses?: number;
}): { compras: CompraParcelada[]; meses: string[]; porMes: number[] } {
  const n = p.meses ?? 6;
  const mes0 = p.hoje.slice(0, 7);
  const meses = Array.from({ length: n }, (_, i) => mesesAntes(mes0, -i));
  const grupos = new Map<string, Lancamento[]>();
  for (const l of p.lancamentos) {
    if (!l.parcelamento_id || l.excluido || l.status === 'cancelado') continue;
    grupos.set(l.parcelamento_id, [...(grupos.get(l.parcelamento_id) ?? []), l]);
  }
  const compras: CompraParcelada[] = [];
  for (const [id, ls] of grupos) {
    const reg = p.parcelamentos.find((x) => x.id === id && !x.excluido);
    const parcelas = Math.max(Number(reg?.parcelas ?? 0), ...ls.map((l) => Number(l.parcela_total ?? 0)), ls.length);
    const pagas = ls.filter((l) => l.status === 'realizado').length;
    const abertas = ls.filter((l) => l.status !== 'realizado');
    if (!abertas.length) continue;
    const porMes = meses.map((m) => abertas.filter((l) => l.data_caixa.startsWith(m)).reduce((s, l) => s + cent(l.valor), 0) / 100);
    const valorTotal = numOuNull(reg?.valor_total) ?? ls.reduce((s, l) => s + cent(l.valor), 0) / 100;
    compras.push({
      id,
      descricao: String(reg?.descricao || ls[0].descricao || 'Compra parcelada'),
      valorTotal,
      parcelas,
      pagas,
      restantes: parcelas - pagas,
      valorRestante: abertas.reduce((s, l) => s + cent(l.valor), 0) / 100,
      porMes,
    });
  }
  compras.sort((a, b) => b.valorRestante - a.valorRestante || a.descricao.localeCompare(b.descricao, 'pt-BR'));
  const porMes = meses.map((_, i) => compras.reduce((s, c) => s + cent(c.porMes[i]), 0) / 100);
  return { compras, meses, porMes };
}
