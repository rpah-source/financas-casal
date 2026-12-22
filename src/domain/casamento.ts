import { diasNoMes, diffDias, montarData, partesData } from './dates';
import { eAvulsaPrevista } from './faturas';
import { regraCasa } from './regras';
import { similaridade } from './similaridade';
import { statusInicial } from './status';
import type { Conta, DataISO, Lancamento, RegistroGenerico } from './types';

/** O que identifica o gasto real: o nome no app e, se veio do banco, o texto original. */
interface Procura {
  novo: Lancamento;
  /** Texto como veio do banco ou do assistente (para o `padrao_banco`). */
  texto?: string | null;
  lancamentos: Lancamento[];
  recorrencias: RegistroGenerico[];
  regras: RegistroGenerico[];
  regraId?: string | null;
  janelaDias: number;
}

/** A descrição, a regra ou o `padrao_banco` dizem que é esta recorrência? */
function criarIdentificador(p: Procura): (l: Lancamento, rec: RegistroGenerico | undefined) => boolean {
  const recDaRegra = p.regraId ? (p.regras.find((r) => r.id === p.regraId)?.recorrencia_id as string | undefined) : undefined;
  const textos = [p.novo.descricao, p.texto].map((t) => String(t ?? '').trim()).filter(Boolean);
  return (l, rec) =>
    Boolean(recDaRegra && l.recorrencia_id === recDaRegra) ||
    textos.some((t) => (rec?.padrao_banco ? regraCasa(String(rec.padrao_banco), t) : false) || similaridade(t, l.descricao ?? '') >= 0.6);
}

/**
 * Casamento ao salvar um lançamento manual (SPEC 8.1 e 6.2): procura um
 * previsto parecido, em qualquer conta, para não ficar previsto + real duplicados.
 */
export function procurarPrevisto(p: Procura): Lancamento | null {
  const { novo } = p;
  const identifica = criarIdentificador(p);
  const candidatos = p.lancamentos.filter((l) => {
    if (l.status !== 'previsto' || l.excluido || l.id === novo.id || l.tipo !== novo.tipo) return false;
    const rec = p.recorrencias.find((r) => r.id === l.recorrencia_id);
    const tol = Number(rec?.tolerancia_valor_pct ?? 15) / 100;
    if (Math.abs(novo.valor - l.valor) > l.valor * tol + 0.005) return false;
    if (Math.abs(diffDias(l.data_competencia, novo.data_competencia)) > p.janelaDias) return false;
    return identifica(l, rec);
  });
  candidatos.sort(
    (a, b) =>
      Math.abs(diffDias(a.data_competencia, novo.data_competencia)) - Math.abs(diffDias(b.data_competencia, novo.data_competencia)) ||
      Math.abs(a.valor - novo.valor) - Math.abs(b.valor - novo.valor),
  );
  return candidatos[0] ?? null;
}

/** Conta mensal paga com atraso já no mês seguinte ainda é a do mês anterior. */
const ATRASO_MAXIMO = 15;

/**
 * Conta prevista que parece ser esta, **mesmo com o valor fora da tolerância**
 * (D107): ex. a conta de luz veio bem mais baixa. Exige que o nome, a regra ou
 * o `padrao_banco` identifique a recorrência, e que o previsto esteja em aberto
 * no mês. É só uma sugestão: quem decide é o usuário.
 */
export function sugerirPrevisto(p: Procura): Lancamento | null {
  const { novo } = p;
  const identifica = criarIdentificador(p);
  const dias = (l: Lancamento) => Math.abs(diffDias(l.data_competencia, novo.data_competencia));
  // De cada recorrência, só o previsto mais próximo da data.
  const porRecorrencia = new Map<string, Lancamento>();
  for (const l of p.lancamentos) {
    if (l.status !== 'previsto' || l.excluido || !l.recorrencia_id || l.id === novo.id || l.tipo !== novo.tipo) continue;
    const rec = p.recorrencias.find((r) => r.id === l.recorrencia_id);
    if (!rec || !emAberto(l, rec, novo.data_competencia, p.janelaDias) || !identifica(l, rec)) continue;
    const outro = porRecorrencia.get(l.recorrencia_id);
    if (!outro || dias(l) < dias(outro)) porRecorrencia.set(l.recorrencia_id, l);
  }
  // Duas contas do mesmo fornecedor (ex.: internet e celular): a de valor mais parecido.
  return [...porRecorrencia.values()].sort((a, b) => diferencaDeValor(a, novo) - diferencaDeValor(b, novo) || dias(a) - dias(b))[0] ?? null;
}

function emAberto(previsto: Lancamento, rec: RegistroGenerico, data: DataISO, janelaDias: number): boolean {
  const atraso = diffDias(previsto.data_competencia, data);
  if (Math.abs(atraso) <= janelaDias) return true;
  if (rec.frequencia === 'semanal') return false; // o previsto da outra semana é outro gasto
  return previsto.data_competencia.slice(0, 7) === data.slice(0, 7) || (atraso > 0 && atraso <= ATRASO_MAXIMO);
}

/** Diferença relativa ao valor previsto (0,25 = 25%). */
export const diferencaDeValor = (previsto: Lancamento, novo: Pick<Lancamento, 'valor'>) =>
  Math.abs(novo.valor - previsto.valor) / Math.max(previsto.valor, 0.01);

/** O previsto é atualizado no lugar: mesmo id e recorrência, com os dados reais. */
export function casarComPrevisto(previsto: Lancamento, novo: Lancamento, ctx: { contas: Conta[]; hoje: DataISO; agoraISO?: string }): Lancamento {
  const tipoConta = ctx.contas.find((c) => c.id === novo.conta_id)?.tipo;
  // "Sem categoria" não apaga a categoria que o previsto já tinha.
  const temCategoria = Boolean(novo.categoria) && novo.categoria !== 'Sem categoria';
  return {
    ...previsto,
    valor: novo.valor,
    data_competencia: novo.data_competencia,
    data_caixa: novo.data_caixa,
    conta_id: novo.conta_id,
    conta_destino_id: novo.conta_destino_id ?? previsto.conta_destino_id ?? null,
    quem: novo.quem,
    categoria: temCategoria ? novo.categoria : previsto.categoria || novo.categoria,
    subcategoria: temCategoria && novo.categoria !== previsto.categoria ? novo.subcategoria : novo.subcategoria || previsto.subcategoria,
    projeto_area: novo.projeto_area || previsto.projeto_area,
    projeto_id: novo.projeto_id || previsto.projeto_id,
    observacao: [previsto.observacao, novo.observacao].filter(Boolean).join(' · ') || null,
    status: statusInicial({ tipo: novo.tipo, tipoConta, data: novo.data_caixa, hoje: ctx.hoje }),
    atualizado_em: ctx.agoraISO ?? new Date().toISOString(),
  };
}

/** Previsto vencido (SPEC 6.2): data + janela < hoje e nada casou → "Isso aconteceu?". */
/**
 * Data que decide se um previsto já passou: a da competência, menos para
 * parcela de compra parcelada, que só "acontece" no vencimento da fatura dela
 * (DECISIONS D98) — antes disso, quem confirma é a importação da fatura.
 */
export const dataDoPrevisto = (l: Lancamento): DataISO => {
  if (l.parcelamento_id) return l.data_caixa;
  // Compra avulsa no cartão (D99): espera duas faturas — a dela e a seguinte.
  // Só pergunta "Isso aconteceu?" depois do vencimento da fatura seguinte
  // (ex.: assinatura cancelada que nunca veio).
  if (l.fatura_id && eAvulsaPrevista(l)) return mesSeguinte(l.data_caixa);
  return l.data_competencia;
};

function mesSeguinte(d: DataISO): DataISO {
  const { ano, mes, dia } = partesData(d);
  const a = mes === 12 ? ano + 1 : ano;
  const m = mes === 12 ? 1 : mes + 1;
  return montarData(a, m, Math.min(dia, diasNoMes(a, m)));
}

export function previstosVencidos(lancamentos: Lancamento[], hoje: DataISO, janelaDias: number): Lancamento[] {
  return lancamentos
    .filter((l) => l.status === 'previsto' && !l.excluido && diffDias(dataDoPrevisto(l), hoje) > janelaDias)
    .sort((a, b) => dataDoPrevisto(a).localeCompare(dataDoPrevisto(b)));
}
