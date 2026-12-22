import { diffDias } from './dates';
import { regraCasa } from './regras';
import { similaridade } from './similaridade';
import type { DataISO, Lancamento, RegistroGenerico } from './types';

/**
 * Comparação entre o que chegou (banco, assistente ou digitado) e o lançamento
 * que parece ser o mesmo (D108): tudo o que ajuda a responder "é esse?".
 */
export interface Chegou {
  texto: string;
  valor: number;
  data: DataISO;
  contaId?: string | null;
}

export interface Comparacao {
  /** Chegou − candidato, em reais e em % do candidato. */
  diferenca: number;
  diferencaPct: number;
  /** Positivo = depois da data do candidato. */
  dias: number;
  outraConta: boolean;
  /** Últimos pagamentos desta conta e outras compras no mesmo lugar (mais recentes primeiro). */
  historico: { lancamento: Lancamento; mesma: boolean }[];
  /** Outras compras no mesmo lugar (que não são esta conta). */
  outras: { quantas: number; menor: number; maior: number } | null;
  /** Leitura dos sinais, em uma frase. Vazia quando não há o que concluir. */
  dica: string;
}

const DIAS_DE_HISTORICO = 180;
const igual = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Compras já feitas no mesmo lugar. `mesma` = é a própria conta (pela
 * recorrência, pelo nome ou pelo mesmo valor); as demais são outras compras
 * na mesma loja (ex.: a farmácia do remédio mensal).
 */
export function historicoDoLugar(p: {
  candidato: Lancamento;
  texto?: string;
  ate: DataISO;
  lancamentos: Lancamento[];
  recorrencia?: RegistroGenerico | null;
}): { lancamento: Lancamento; mesma: boolean }[] {
  const { candidato: c } = p;
  const padrao = String(p.recorrencia?.padrao_banco ?? '').trim();
  return p.lancamentos
    .filter((l) => l.id !== c.id && !l.excluido && (l.status === 'realizado' || l.status === 'agendado') && l.tipo === c.tipo)
    .filter((l) => {
      const d = diffDias(l.data_competencia, p.ate);
      return d >= 0 && d <= DIAS_DE_HISTORICO;
    })
    .flatMap((l) => {
      const textos = [l.descricao, l.descricao_original].map((t) => String(t ?? '')).filter(Boolean);
      const daConta =
        Boolean(c.recorrencia_id && l.recorrencia_id === c.recorrencia_id) || textos.some((t) => similaridade(t, c.descricao ?? '') >= 0.6);
      const noLugar = padrao ? textos.some((t) => regraCasa(padrao, t)) : textos.some((t) => similaridade(t, p.texto ?? '') >= 0.6);
      return daConta || noLugar ? [{ lancamento: l, mesma: daConta || igual(l.valor, c.valor) }] : [];
    })
    .sort((a, b) => b.lancamento.data_competencia.localeCompare(a.lancamento.data_competencia));
}

/**
 * O usuário também compra outras coisas onde esta conta é paga? Então valor
 * "parecido" não basta para casar sozinho: só valor igual (D108).
 */
export function lugarTemOutrasCompras(previsto: Lancamento, lancamentos: Lancamento[], recorrencias: RegistroGenerico[], ate: DataISO): boolean {
  const recorrencia = recorrencias.find((r) => r.id === previsto.recorrencia_id);
  if (!recorrencia?.padrao_banco) return false;
  return historicoDoLugar({ candidato: previsto, lancamentos, recorrencia, ate }).some((h) => !h.mesma);
}

export function comparar(chegou: Chegou, candidato: Lancamento, lancamentos: Lancamento[], recorrencias: RegistroGenerico[]): Comparacao {
  const recorrencia = recorrencias.find((r) => r.id === candidato.recorrencia_id);
  const historico = historicoDoLugar({ candidato, texto: chegou.texto, ate: chegou.data, lancamentos, recorrencia });
  const valores = historico.filter((h) => !h.mesma).map((h) => h.lancamento.valor);
  const outras = valores.length ? { quantas: valores.length, menor: Math.min(...valores), maior: Math.max(...valores) } : null;
  const diferenca = Math.round((chegou.valor - candidato.valor) * 100) / 100;
  const diferencaPct = Math.round((diferenca / Math.max(candidato.valor, 0.01)) * 100);
  const tolerancia = Number(recorrencia?.tolerancia_valor_pct || 15);
  let dica = '';
  if (candidato.status === 'previsto' && candidato.recorrencia_id) {
    if (igual(chegou.valor, candidato.valor)) dica = 'O valor é exatamente o previsto.';
    else if (Math.abs(diferencaPct) <= tolerancia)
      dica = outras ? 'O valor é próximo, mas você também compra outras coisas nesse lugar.' : 'O valor está dentro da variação normal desta conta.';
    else if (outras) dica = 'O valor está bem diferente e você também compra outras coisas nesse lugar: pode ser outra compra.';
    else if (historico.length) dica = 'O valor está bem diferente, mas não achei outras compras nesse lugar.';
    else dica = 'O valor está bem diferente e ainda não há histórico para comparar.';
  }
  return {
    diferenca,
    diferencaPct,
    dias: diffDias(candidato.data_competencia, chegou.data),
    outraConta: Boolean(chegou.contaId) && chegou.contaId !== candidato.conta_id,
    historico,
    outras,
    dica,
  };
}
