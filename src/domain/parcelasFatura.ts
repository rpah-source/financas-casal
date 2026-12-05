import { diasNoMes, montarData, partesData } from './dates';
import { obterFatura, type Fatura } from './faturas';
import { novoId } from './ids';
import { extrairParcela } from './importacao/tipos';
import { lerParametroNumero } from './parametros';
import { similaridade } from './similaridade';
import type { Conta, DataISO, Lancamento, Parametro, RegistroGenerico } from './types';

/**
 * Parcelas vistas na fatura (pedido do usuário, 04/12/2026; DECISIONS D97).
 * Uma compra "Loja 3/12" lançada no cartão:
 * 1. junta-se às outras parcelas da mesma compra (mesmo cartão, mesmo total
 *    de parcelas, valor e descrição parecidos e faturas em sequência), que
 *    passam a ter o mesmo `parcelamento_id`;
 * 2. as parcelas seguintes que ainda não existem (4/12 … 12/12) são criadas
 *    como **previstas**, uma em cada fatura futura. Quando a fatura seguinte
 *    for importada, a parcela real casa com a prevista (SPEC 8.4) e vira agendada.
 * Parcelas anteriores que faltam não são criadas (já passaram).
 */

const somarMes = (aaaamm: string, n: number): string => {
  const { ano, mes } = partesData(`${aaaamm}-01`);
  const d = new Date(Date.UTC(ano, mes - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const diaNoMes = (aaaamm: string, dia: number): DataISO => {
  const { ano, mes } = partesData(`${aaaamm}-01`);
  return montarData(ano, mes, Math.min(dia, diasNoMes(ano, mes)));
};
const diferencaMeses = (a: string, b: string) => {
  const x = partesData(`${a}-01`);
  const y = partesData(`${b}-01`);
  return (y.ano - x.ano) * 12 + (y.mes - x.mes);
};

/** Ciclo da fatura de uma competência (mês do vencimento), pelos Parâmetros ou copiando o dia de uma fatura modelo. */
function cicloDaCompetencia(cartaoId: string, competencia: string, parametros: Parametro[], modelo: Fatura) {
  const venc = lerParametroNumero(parametros, 'cartao.vencimento_dia', `${competencia}-01`, 0, cartaoId) || Number(modelo.data_vencimento.slice(8, 10));
  const fech = lerParametroNumero(parametros, 'cartao.fechamento_dia', `${competencia}-01`, 0, cartaoId) || Number(modelo.data_fechamento.slice(8, 10));
  const mesFech = venc > fech ? competencia : somarMes(competencia, -1);
  return { competencia, data_fechamento: diaNoMes(mesFech, fech), data_vencimento: diaNoMes(competencia, venc) };
}

interface Membro {
  l: Lancamento;
  num: number;
  /** Competência (AAAA-MM) da fatura da 1ª parcela, deduzida desta parcela. */
  primeira: string;
}

interface Grupo {
  id: string | null;
  contaId: string;
  total: number;
  primeira: string;
  membros: Membro[];
}

/** Descrição sem o pedaço de parcela ("Loja - Parcela 3/12", "Loja - Parcela", "Loja 03/12" → "Loja"). */
export function descricaoSemParcela(texto: string): string {
  return extrairParcela(texto, { solta: true }).descricao.replace(/\s*-?\s*\bparc(?:ela)?\.?\s*$/i, '').trim() || texto.trim();
}

export interface ResumoParcela {
  num: number;
  total: number;
  descricao: string;
  fatura: Fatura | null;
  valorTotal: number;
  /** Parcelas da compra já confirmadas pela fatura (não previstas). */
  confirmadas: number[];
}

/** O que mostrar para validar uma parcela: qual é, de quantas, em que fatura cai e o que já bateu. */
export function resumoParcela(l: Lancamento, lancamentos: Lancamento[], faturas: Fatura[], parcelamentos: RegistroGenerico[]): ResumoParcela | null {
  const num = Number(l.parcela_num);
  const total = Number(l.parcela_total);
  if (!num || !total) return null;
  const irmas = l.parcelamento_id ? lancamentos.filter((x) => x.parcelamento_id === l.parcelamento_id && !x.excluido && x.status !== 'cancelado') : [l];
  const reg = parcelamentos.find((x) => x.id === l.parcelamento_id);
  return {
    num,
    total,
    descricao: descricaoSemParcela(String(reg?.descricao || l.descricao || l.descricao_original || '')),
    fatura: faturas.find((f) => f.id === l.fatura_id) ?? null,
    valorTotal: Number(reg?.valor_total) || Math.round(l.valor * total * 100) / 100,
    confirmadas: irmas.filter((x) => x.status !== 'previsto').map((x) => Number(x.parcela_num)).filter(Boolean).sort((a, b) => a - b),
  };
}

const textoBase = (l: Lancamento) => extrairParcela(l.descricao_original || l.descricao || '', { solta: true }).descricao;

export function completarParcelasDaFatura(p: {
  lancamentos: Lancamento[];
  parcelamentos: RegistroGenerico[];
  faturas: Fatura[];
  contas: Conta[];
  parametros: Parametro[];
  hoje: DataISO;
  agoraISO?: string;
}): { alterados: Lancamento[]; novos: Lancamento[]; parcelamentosNovos: RegistroGenerico[]; faturasNovas: Fatura[] } {
  const agora = p.agoraISO ?? new Date().toISOString();
  const cartoes = new Set(p.contas.filter((c) => c.tipo === 'cartao').map((c) => c.id));
  const faturaPorId = new Map(p.faturas.map((f) => [f.id, f]));

  const membros: Membro[] = [];
  for (const l of p.lancamentos) {
    if (l.excluido || l.status === 'cancelado' || l.tipo !== 'despesa' || !cartoes.has(l.conta_id)) continue;
    let num = Number(l.parcela_num);
    let total = Number(l.parcela_total);
    let lido = l;
    if (!num && l.origem === 'importacao') {
      // Importado antes de o app reconhecer "Loja 3/12": lê de novo o texto do banco.
      const parc = extrairParcela(l.descricao_original || '', { solta: true }).parcela;
      if (parc) {
        num = parc.num;
        total = parc.total;
        lido = { ...l, parcela_num: num, parcela_total: total };
      }
    }
    if (!(num >= 1 && total >= 2 && total <= 48 && num <= total)) continue;
    const f = l.fatura_id ? faturaPorId.get(l.fatura_id) : undefined;
    if (!f) continue; // sem fatura não dá para saber em que mês cai cada parcela
    membros.push({ l: lido, num, primeira: somarMes(f.competencia, -(num - 1)) });
  }

  // 1) Grupos: primeiro os que já têm parcelamento_id; depois os soltos, pela compra parecida.
  const grupos: Grupo[] = [];
  const porId = new Map<string, Grupo>();
  for (const m of membros.filter((x) => x.l.parcelamento_id)) {
    let g = porId.get(m.l.parcelamento_id!);
    if (!g) {
      g = { id: m.l.parcelamento_id!, contaId: m.l.conta_id, total: Number(m.l.parcela_total), primeira: m.primeira, membros: [] };
      porId.set(g.id!, g);
      grupos.push(g);
    }
    g.membros.push(m);
  }
  const soltos = membros.filter((x) => !x.l.parcelamento_id).sort((a, b) => a.primeira.localeCompare(b.primeira) || a.num - b.num);
  for (const m of soltos) {
    const g = grupos.find(
      (g) =>
        g.contaId === m.l.conta_id &&
        g.total === Number(m.l.parcela_total) &&
        Math.abs(diferencaMeses(g.primeira, m.primeira)) <= 1 &&
        !g.membros.some((x) => x.num === m.num && x.l.status !== 'previsto') &&
        g.membros.some((x) => Math.abs(x.l.valor - m.l.valor) <= Math.max(0.05, m.l.valor * 0.01) && similaridade(textoBase(x.l), textoBase(m.l)) >= 0.6),
    );
    if (g) g.membros.push(m);
    else grupos.push({ id: null, contaId: m.l.conta_id, total: Number(m.l.parcela_total), primeira: m.primeira, membros: [m] });
  }

  // 2) Liga os soltos ao grupo e cria as parcelas seguintes que faltam.
  const alterados: Lancamento[] = [];
  const novos: Lancamento[] = [];
  const parcelamentosNovos: RegistroGenerico[] = [];
  const faturasNovas: Fatura[] = [];
  const faturas = [...p.faturas];
  for (const g of grupos) {
    const ultima = [...g.membros].sort((a, b) => b.num - a.num || Number(a.l.status === 'previsto') - Number(b.l.status === 'previsto'))[0];
    if (!g.id) {
      // Só vale a pena criar o parcelamento se houver algo a completar ou mais de uma parcela para juntar.
      if (ultima.num >= g.total && g.membros.length < 2) continue;
      g.id = novoId('par');
      parcelamentosNovos.push({
        id: g.id,
        descricao: descricaoSemParcela(ultima.l.descricao || textoBase(ultima.l)),
        valor_total: Math.round(ultima.l.valor * g.total * 100) / 100,
        parcelas: g.total,
        valor_parcela: ultima.l.valor,
        data_compra: ultima.l.data_competencia,
        cartao_id: g.contaId,
        primeira_fatura: g.primeira,
        categoria: ultima.l.categoria,
        subcategoria: ultima.l.subcategoria ?? null,
        quem: ultima.l.quem,
        excluido: false,
        criado_em: agora,
        atualizado_em: agora,
      });
    }
    const originais = new Map(p.lancamentos.map((l) => [l.id, l]));
    const reais = new Set(g.membros.filter((m) => m.l.status !== 'previsto').map((m) => m.num));
    for (const m of g.membros) {
      // Prevista que ficou repetida (a real chegou sem casar com ela): cancelada, nunca apagada.
      const repetida = m.l.status === 'previsto' && reais.has(m.num);
      const mudou = m.l.parcelamento_id !== g.id || m.l !== originais.get(m.l.id) || repetida;
      if (mudou) alterados.push({ ...m.l, parcelamento_id: g.id, ...(repetida ? { status: 'cancelado' as const } : {}), atualizado_em: agora });
    }
    const existentes = new Set(
      p.lancamentos.filter((l) => l.parcelamento_id === g.id).map((l) => Number(l.parcela_num)).concat(g.membros.map((m) => m.num)),
    );
    const modelo = faturaPorId.get(ultima.l.fatura_id!)!;
    for (let j = ultima.num + 1; j <= g.total; j++) {
      if (existentes.has(j)) continue;
      const ciclo = cicloDaCompetencia(g.contaId, somarMes(g.primeira, j - 1), p.parametros, modelo);
      const { fatura, nova } = obterFatura(faturas, g.contaId, ciclo, p.hoje, agora);
      if (nova) {
        faturas.push(fatura);
        faturasNovas.push(fatura);
      }
      novos.push({
        ...ultima.l,
        id: novoId('lan'),
        descricao: descricaoSemParcela(ultima.l.descricao || textoBase(ultima.l)),
        status: 'previsto',
        data_caixa: fatura.data_vencimento,
        fatura_id: fatura.id,
        parcelamento_id: g.id,
        parcela_num: j,
        parcela_total: g.total,
        origem: 'parcelamento',
        descricao_original: textoBase(ultima.l),
        chave_dedupe: null,
        importacao_id: null,
        conciliado: false,
        docs: null,
        criado_em: agora,
        atualizado_em: agora,
      });
    }
  }
  return { alterados, novos, parcelamentosNovos, faturasNovas };
}
