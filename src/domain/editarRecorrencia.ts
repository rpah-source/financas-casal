import { diasNoMes, montarData, partesData, somarDias } from './dates';
import { novoId } from './ids';
import { mesmoCampo } from './linhas';
import { datasDaRecorrencia } from './recorrencias';
import type { DataISO, Lancamento, Natureza, Pessoa, RegistroGenerico, TipoLancamento } from './types';

/**
 * Criar, editar e pausar recorrências (SPEC 5.3 e 10.6). A edição vale "a
 * partir de" uma data e nunca mexe no que já aconteceu.
 */
export interface CamposRecorrencia {
  descricao: string;
  tipo: TipoLancamento;
  valor: number;
  conta_id: string;
  conta_destino_id: string | null;
  categoria: string | null;
  subcategoria: string | null;
  natureza: Natureza;
  quem: Pessoa;
  frequencia: 'semanal' | 'mensal';
  dia_semana: number | null;
  dia_mes: string | null;
  fim: DataISO | null;
  padrao_banco: string | null;
  tolerancia_valor_pct: number;
}

const DIAS_ESPECIAIS = ['ultimo', 'primeiro_util', 'penultimo_util', 'ultimo_util'];

export function validarRecorrencia(c: CamposRecorrencia): string | null {
  if (!c.descricao.trim()) return 'Dê um nome.';
  if (!(c.valor > 0)) return 'Valor inválido.';
  if (!c.conta_id) return 'Escolha a conta.';
  if (c.tipo === 'transferencia' && (!c.conta_destino_id || c.conta_destino_id === c.conta_id)) return 'Escolha a conta de destino.';
  if (c.frequencia === 'semanal' && !(Number(c.dia_semana) >= 1 && Number(c.dia_semana) <= 7)) return 'Escolha o dia da semana.';
  if (c.frequencia === 'mensal' && !DIAS_ESPECIAIS.includes(String(c.dia_mes))) {
    const d = Number(c.dia_mes);
    if (!Number.isInteger(d) || d < 1 || d > 31) return 'Dia do mês: de 1 a 31.';
  }
  if (!(c.tolerancia_valor_pct >= 0 && c.tolerancia_valor_pct <= 100)) return 'Variação do valor: de 0 a 100%.';
  return null;
}

export interface PlanoRecorrencia {
  /** Mudanças em recorrências que já existem (id + só os campos alterados). */
  alteradas: RegistroGenerico[];
  novas: RegistroGenerico[];
  /** Previstos ainda não casados que mudam ou saem (exclusão lógica). */
  previstos: Lancamento[];
  /** Id que passa a valer nas regras ligadas à recorrência, quando ela se divide. */
  sucessora: string | null;
}

/** Quando o valor cai: mudou isso, os previstos precisam ser gerados de novo. */
const AGENDA = ['frequencia', 'dia_semana', 'dia_mes'] as const;
/** Campos copiados da recorrência para cada previsto. */
const NO_PREVISTO = ['descricao', 'valor', 'conta_id', 'conta_destino_id', 'categoria', 'subcategoria', 'natureza', 'quem'] as const;
/** Mudanças que fazem o app perguntar "Vale a partir de quando?". */
const COM_VIGENCIA = [...AGENDA, 'valor', 'conta_id', 'conta_destino_id'] as const;

const mudou = (rec: RegistroGenerico, c: CamposRecorrencia, campo: keyof CamposRecorrencia) => !mesmoCampo(rec[campo], c[campo]);

export const precisaDeVigencia = (rec: RegistroGenerico, c: CamposRecorrencia) => COM_VIGENCIA.some((k) => mudou(rec, c, k));

/** Previstos desta recorrência, ainda não casados, de `desde` em diante. */
export function previstosAbertos(recId: unknown, lancamentos: Lancamento[], desde: DataISO): Lancamento[] {
  return lancamentos.filter((l) => l.recorrencia_id === recId && l.status === 'previsto' && !l.excluido && l.data_competencia >= desde);
}

export function novaRecorrencia(c: CamposRecorrencia, inicio: DataISO, agora: string): RegistroGenerico {
  return { ...c, id: novoId('rec'), descricao: c.descricao.trim(), inicio, ativa: true, excluido: false, criado_em: agora, atualizado_em: agora };
}

/**
 * Edição a partir de `desde`:
 * - até hoje: muda a própria recorrência. Sem mudar o dia, os previstos são
 *   corrigidos no lugar; mudando o dia, saem e são gerados de novo;
 * - data futura: a recorrência atual termina na véspera e nasce outra com os
 *   valores novos, para os previstos de antes continuarem com o valor antigo.
 */
export function planejarEdicaoRecorrencia(p: {
  rec: RegistroGenerico;
  campos: CamposRecorrencia;
  desde: DataISO;
  hoje: DataISO;
  lancamentos: Lancamento[];
  agora: string;
}): PlanoRecorrencia {
  const { rec, agora } = p;
  const campos = { ...p.campos, descricao: p.campos.descricao.trim() };
  const chaves = Object.keys(campos) as Array<keyof CamposRecorrencia>;
  const mudancas = Object.fromEntries(chaves.filter((k) => mudou(rec, campos, k)).map((k) => [k, campos[k]])) as Partial<CamposRecorrencia>;
  const plano: PlanoRecorrencia = { alteradas: [], novas: [], previstos: [], sucessora: null };
  if (!Object.keys(mudancas).length) return plano;

  const inicio = String(rec.inicio || '');
  const desde = precisaDeVigencia(rec, campos) ? p.desde : p.hoje;
  if (rec.fim && desde > String(rec.fim)) throw new Error('Esta recorrência já terminou antes dessa data.');
  if (campos.fim && campos.fim < desde) throw new Error('A data final é antes do início da mudança.');
  const excluir = (l: Lancamento): Lancamento => ({ ...l, excluido: true, atualizado_em: agora });

  if (desde > p.hoje && inicio < desde) {
    // Se a mensal antiga já cai neste mês antes da data, a nova começa no mês seguinte (senão seriam duas no mês).
    const { ano, mes } = partesData(desde);
    const jaCaiuNoMes =
      rec.frequencia === 'mensal' && campos.frequencia === 'mensal' &&
      datasDaRecorrencia(rec, montarData(ano, mes, 1), somarDias(desde, -1)).some((d) => d.slice(0, 7) === desde.slice(0, 7));
    const comeco = jaCaiuNoMes ? somarDias(montarData(ano, mes, diasNoMes(ano, mes)), 1) : desde;
    const nova: RegistroGenerico = { ...novaRecorrencia(campos, comeco, agora), ativa: rec.ativa !== false };
    plano.alteradas.push({ id: rec.id, fim: somarDias(desde, -1), atualizado_em: agora });
    plano.novas.push(nova);
    plano.previstos = previstosAbertos(rec.id, p.lancamentos, desde).map(excluir);
    plano.sucessora = String(nova.id);
    return plano;
  }

  const mudouAgenda = AGENDA.some((k) => k in mudancas);
  plano.alteradas.push({
    id: rec.id,
    ...mudancas,
    // Agenda nova não cria previstos para trás.
    ...(mudouAgenda ? { inicio: inicio > desde ? inicio : desde } : {}),
    atualizado_em: agora,
  } as RegistroGenerico);

  const abertos = previstosAbertos(rec.id, p.lancamentos, desde);
  if (mudouAgenda) {
    plano.previstos = abertos.map(excluir);
    return plano;
  }
  const noPrevisto = Object.fromEntries(NO_PREVISTO.filter((k) => k in mudancas).map((k) => [k, mudancas[k]])) as Partial<Lancamento>;
  for (const l of abertos) {
    if (campos.fim && l.data_competencia > campos.fim) plano.previstos.push(excluir(l));
    else if (Object.keys(noPrevisto).length) {
      // Outra conta: sai da fatura antiga; a sincronização acha a certa.
      const conta = 'conta_id' in noPrevisto ? { fatura_id: null, data_caixa: l.data_competencia } : {};
      plano.previstos.push({ ...l, ...noPrevisto, ...conta, atualizado_em: agora });
    }
  }
  return plano;
}

/** Pausar tira os previstos de hoje em diante; retomar recomeça de hoje, sem criar para trás (SPEC 5.3). */
export function planejarPausa(rec: RegistroGenerico, ativa: boolean, lancamentos: Lancamento[], hoje: DataISO, agora: string): PlanoRecorrencia {
  const base: RegistroGenerico = { id: rec.id, ativa, atualizado_em: agora };
  if (!ativa) {
    return {
      alteradas: [base], novas: [], sucessora: null,
      previstos: previstosAbertos(rec.id, lancamentos, hoje).map((l) => ({ ...l, excluido: true, atualizado_em: agora })),
    };
  }
  const inicio = String(rec.inicio || '') > hoje ? rec.inicio : hoje;
  const fim = rec.fim && String(rec.fim) < hoje ? null : rec.fim;
  return { alteradas: [{ ...base, inicio: inicio ?? hoje, fim: fim ?? null }], novas: [], previstos: [], sucessora: null };
}
