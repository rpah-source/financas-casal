import { diasNoMes, montarData, partesData, somarDias } from './dates';
import { cicloDaCompra, sincronizarFaturas, type Fatura } from './faturas';
import { lerParametroNumero, VIGENCIA_INICIAL } from './parametros';
import type { Conta, DataISO, Lancamento, Parametro } from './types';
import { linhasNovas, mudancasDepois } from './vigencia';

const CHAVES = ['cartao.fechamento_dia', 'cartao.vencimento_dia'];

export interface PlanoCartao {
  parametros: Parametro[];
  faturasAlteradas: Fatura[];
  faturasNovas: Fatura[];
  lancamentos: Lancamento[];
}

/**
 * Muda o dia de fechamento e/ou vencimento de um cartão a partir de `desde`
 * (SPEC 5.9 e 6.3). Faturas pagas, fechadas ou importadas não mudam; as abertas
 * que fecham dali em diante ganham as datas novas, com as compras delas.
 */
export function planejarCiclo(p: {
  cartaoId: string;
  fechamento: number;
  vencimento: number;
  desde: DataISO;
  hoje: DataISO;
  contas: Conta[];
  parametros: Parametro[];
  faturas: Fatura[];
  lancamentos: Lancamento[];
  agora: string;
}): PlanoCartao {
  const dia = (n: number) => Number.isInteger(n) && n >= 1 && n <= 31;
  if (!dia(p.fechamento) || !dia(p.vencimento)) throw new Error('Fechamento e vencimento: dias de 1 a 31.');
  if (p.fechamento === p.vencimento) throw new Error('Fechamento e vencimento não podem ser no mesmo dia.');

  const fechAntes = lerParametroNumero(p.parametros, CHAVES[0], p.desde, 0, p.cartaoId);
  const vencAntes = lerParametroNumero(p.parametros, CHAVES[1], p.desde, 0, p.cartaoId);
  const primeiraVez = !fechAntes || !vencAntes;
  // Primeiro cadastro: não há passado a preservar, vale para todas as compras.
  const desde = primeiraVez && !mudancasDepois(p.parametros, CHAVES, p.desde, p.cartaoId).length ? VIGENCIA_INICIAL : p.desde;
  const novas = linhasNovas(p.parametros, [
    { chave: CHAVES[0], escopo: p.cartaoId, valor: String(p.fechamento) },
    { chave: CHAVES[1], escopo: p.cartaoId, valor: String(p.vencimento) },
  ], desde);
  if (!novas.length) return { parametros: [], faturasAlteradas: [], faturasNovas: [], lancamentos: [] };

  const doCartao = p.faturas.filter((f) => !f.excluido && f.cartao_id === p.cartaoId);
  const mesmoMes = p.vencimento > p.fechamento;
  if (!primeiraVez && mesmoMes !== vencAntes > fechAntes && doCartao.some((f) => f.data_vencimento >= desde)) {
    throw new Error(
      'Com esses dias, o vencimento passaria para outro mês e duas faturas ficariam juntas. O app ainda não faz essa troca com segurança: nada foi mudado. Peça ajuda ao Claude.',
    );
  }

  const parametros = [...p.parametros, ...novas];
  // Uma mudança já marcada para depois continua mandando nas faturas dela.
  const limite = mudancasDepois(p.parametros, CHAVES, desde, p.cartaoId)[0]?.vigente_desde ?? '9999-12-31';
  const alteradas = new Map<string, Fatura>();
  if (!primeiraVez) {
    for (const f of doCartao) {
      if (f.status !== 'aberta' || f.valor_importado || f.data_fechamento < desde || f.data_fechamento >= limite) continue;
      const { ano, mes } = partesData(`${f.competencia}-01`);
      const data_vencimento = montarData(ano, mes, Math.min(p.vencimento, diasNoMes(ano, mes)));
      const mesFech = mesmoMes ? { ano, mes } : partesData(somarDias(`${f.competencia}-01`, -1));
      const calculado = montarData(mesFech.ano, mesFech.mes, Math.min(p.fechamento, diasNoMes(mesFech.ano, mesFech.mes)));
      // O novo dia já passou neste ciclo: a fatura fecha quando a mudança começa.
      const data_fechamento = calculado < desde ? desde : calculado;
      if (data_vencimento <= data_fechamento) continue;
      if (data_fechamento === f.data_fechamento && data_vencimento === f.data_vencimento) continue;
      alteradas.set(f.id, { ...f, data_fechamento, data_vencimento, atualizado_em: p.agora });
    }
  }
  const faturas = p.faturas.map((f) => alteradas.get(f.id) ?? f);
  const porId = new Map(faturas.map((f) => [f.id, f]));

  const mudados = new Map<string, Lancamento>();
  for (const l of p.lancamentos) {
    if (l.excluido || l.tipo === 'transferencia' || l.conta_id !== p.cartaoId || !l.fatura_id || l.status === 'realizado') continue;
    const fatura = porId.get(l.fatura_id);
    if (!fatura || fatura.status !== 'aberta') continue;
    // Compra feita depois da mudança: pode cair em outra fatura.
    if (!l.parcelamento_id && !l.conciliado && l.data_competencia >= desde && l.data_competencia < limite) {
      const ciclo = cicloDaCompra(p.cartaoId, l.data_competencia, parametros);
      const destino = ciclo && doCartao.find((f) => f.competencia === ciclo.competencia);
      if (ciclo && ciclo.competencia !== fatura.competencia && (!destino || destino.status === 'aberta')) {
        mudados.set(l.id, { ...l, fatura_id: null, data_caixa: l.data_competencia, atualizado_em: p.agora });
        continue;
      }
    }
    if (alteradas.has(fatura.id) && l.data_caixa !== fatura.data_vencimento) {
      mudados.set(l.id, { ...l, data_caixa: fatura.data_vencimento, atualizado_em: p.agora });
    }
  }

  // Liga o que ficou sem fatura e fecha as que já fecharam.
  const s = sincronizarFaturas({
    contas: p.contas, faturas, lancamentos: p.lancamentos.map((l) => mudados.get(l.id) ?? l), parametros, hoje: p.hoje, agoraISO: p.agora,
  });
  for (const f of s.faturasAlteradas) alteradas.set(f.id, f);
  for (const l of s.lancamentosAlterados) mudados.set(l.id, l);
  return { parametros: novas, faturasAlteradas: [...alteradas.values()], faturasNovas: s.faturasNovas, lancamentos: [...mudados.values()] };
}
