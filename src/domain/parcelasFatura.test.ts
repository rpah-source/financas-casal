import { describe, expect, it } from 'vitest';
import type { Fatura } from './faturas';
import { extrairParcela } from './importacao/tipos';
import { completarParcelasDaFatura, descricaoSemParcela, resumoParcela } from './parcelasFatura';
import { previstosVencidos } from './casamento';
import { parcelamentosAtivos } from './fotografiaDetalhe';
import type { Conta, Lancamento, Parametro } from './types';

const contas: Conta[] = [
  { id: 'cta_verde', nome: 'Cartão Verde', apelidos: [], tipo: 'cartao', saldo_inicial: 0, data_saldo_inicial: null, cor: null, ativa: true, ordem: 1 },
  { id: 'cta_azul', nome: 'Conta Azul', apelidos: [], tipo: 'corrente', saldo_inicial: 0, data_saldo_inicial: null, cor: null, ativa: true, ordem: 2 },
];
const parametros: Parametro[] = [
  { chave: 'cartao.fechamento_dia', escopo: 'cta_verde', valor: '28', vigente_desde: '2000-01-01' },
  { chave: 'cartao.vencimento_dia', escopo: 'cta_verde', valor: '6', vigente_desde: '2000-01-01' },
];
const fatura = (competencia: string): Fatura =>
  ({ id: `fat_${competencia}`, cartao_id: 'cta_verde', competencia, data_fechamento: `${competencia}-01`, data_vencimento: `${competencia}-06`, status: 'fechada' }) as Fatura;

let n = 0;
const parcela = (num: number, total: number, competencia: string, extra: Partial<Lancamento> = {}): Lancamento => ({
  id: `lan_p${++n}`,
  tipo: 'despesa',
  status: 'agendado',
  descricao: 'Loja Exemplo',
  descricao_original: `LOJA EXEMPLO ${String(num).padStart(2, '0')}/${total}`,
  valor: 100,
  data_competencia: '2026-09-15',
  data_caixa: `${competencia}-06`,
  conta_id: 'cta_verde',
  categoria: 'Compras',
  natureza: 'variavel',
  quem: 'casal',
  fatura_id: `fat_${competencia}`,
  parcela_num: num,
  parcela_total: total,
  origem: 'importacao',
  conciliado: true,
  ...extra,
});

const rodar = (lancamentos: Lancamento[], faturas: Fatura[]) =>
  completarParcelasDaFatura({ lancamentos, parcelamentos: [], faturas, contas, parametros, hoje: '2026-12-04', agoraISO: '2026-12-04T12:00:00Z' });

describe('parcela no texto do banco', () => {
  it('reconhece os formatos comuns', () => {
    expect(extrairParcela('Loja - Parcela 3/12').parcela).toEqual({ num: 3, total: 12 });
    expect(extrairParcela('LOJA PARC 03/12').parcela).toEqual({ num: 3, total: 12 });
    expect(extrairParcela('Loja (03/12)')).toEqual({ descricao: 'Loja', parcela: { num: 3, total: 12 } });
  });

  it('"Loja 3/12" só no cartão (no extrato pode ser uma data)', () => {
    expect(extrairParcela('ABC 3/12', { solta: true })).toEqual({ descricao: 'ABC', parcela: { num: 3, total: 12 } });
    expect(extrairParcela('PIX ENVIADO 3/12').parcela).toBeUndefined();
  });

  it('ignora o que não pode ser parcela', () => {
    expect(extrairParcela('ABC 13/12', { solta: true }).parcela).toBeUndefined();
    expect(extrairParcela('ABC 1/1', { solta: true }).parcela).toBeUndefined();
    expect(extrairParcela('ABC 2/60', { solta: true }).parcela).toBeUndefined();
  });
});

describe('completar parcelas vistas na fatura', () => {
  it('"Loja 3/12" cria as parcelas 4 a 12 como previstas, uma em cada fatura seguinte', () => {
    const p3 = parcela(3, 12, '2026-12');
    const r = rodar([p3], [fatura('2026-12')]);
    expect(r.parcelamentosNovos).toHaveLength(1);
    const par = r.parcelamentosNovos[0];
    expect(par).toMatchObject({ parcelas: 12, valor_total: 1200, primeira_fatura: '2026-10' });
    expect(r.alterados).toEqual([expect.objectContaining({ id: p3.id, parcelamento_id: par.id })]);
    expect(r.novos.map((l) => l.parcela_num)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(r.novos.every((l) => l.status === 'previsto' && l.parcelamento_id === par.id && l.valor === 100)).toBe(true);
    expect(r.novos[0].data_caixa).toBe('2027-01-06');
    expect(r.novos[8].data_caixa).toBe('2027-09-06');
    expect(r.faturasNovas).toHaveLength(9);
    // A aba Parcelas da Fotografia passa a mostrar a compra.
    const lancs = [...[p3].map((l) => ({ ...l, parcelamento_id: String(par.id) })), ...r.novos];
    const ativos = parcelamentosAtivos({ lancamentos: lancs, parcelamentos: r.parcelamentosNovos, hoje: '2026-12-04' });
    expect(ativos.compras[0]).toMatchObject({ parcelas: 12, restantes: 12, valorRestante: 1000 });
    expect(ativos.porMes).toEqual([100, 100, 100, 100, 100, 100]);
  });

  it('junta com a parcela da fatura anterior (confirmação) e não duplica', () => {
    const p2 = parcela(2, 12, '2026-11', { status: 'realizado' });
    const p3 = parcela(3, 12, '2026-12');
    const r = rodar([p2, p3], [fatura('2026-11'), fatura('2026-12')]);
    expect(r.parcelamentosNovos).toHaveLength(1);
    expect(new Set(r.alterados.map((l) => l.parcelamento_id)).size).toBe(1);
    expect(r.alterados).toHaveLength(2);
    expect(r.novos).toHaveLength(9);
  });

  it('é idempotente: rodar de novo não cria nada', () => {
    const p3 = parcela(3, 12, '2026-12');
    const fats = [fatura('2026-12')];
    const r1 = rodar([p3], fats);
    const tudo = [{ ...p3, parcelamento_id: String(r1.parcelamentosNovos[0].id) }, ...r1.novos];
    const r2 = completarParcelasDaFatura({ lancamentos: tudo, parcelamentos: r1.parcelamentosNovos, faturas: [...fats, ...r1.faturasNovas], contas, parametros, hoje: '2026-12-04' });
    expect(r2).toEqual({ alterados: [], novos: [], parcelamentosNovos: [], faturasNovas: [] });
  });

  it('compras diferentes não se misturam (valor ou descrição diferentes)', () => {
    const a = parcela(3, 12, '2026-12');
    const b = parcela(3, 12, '2026-12', { valor: 250, descricao: 'Outra Loja', descricao_original: 'OUTRA LOJA 03/12' });
    const r = rodar([a, b], [fatura('2026-12')]);
    expect(r.parcelamentosNovos).toHaveLength(2);
    expect(r.novos).toHaveLength(18);
  });

  it('parcela real que chega sem casar cancela a prevista repetida (sem apagar)', () => {
    const p3 = parcela(3, 12, '2026-12', { parcelamento_id: 'par_x' });
    const prev4 = parcela(4, 12, '2027-01', { parcelamento_id: 'par_x', status: 'previsto', origem: 'parcelamento' });
    const real4 = parcela(4, 12, '2027-01', { valor: 100.01 });
    const r = completarParcelasDaFatura({ lancamentos: [p3, prev4, real4], parcelamentos: [], faturas: [fatura('2026-12'), fatura('2027-01')], contas, parametros, hoje: '2027-01-10' });
    expect(r.alterados.find((l) => l.id === prev4.id)?.status).toBe('cancelado');
    expect(r.alterados.find((l) => l.id === real4.id)?.parcelamento_id).toBe('par_x');
  });

  it('lê de novo o texto de parcelas importadas antes (sem parcela_num)', () => {
    const antiga = parcela(3, 12, '2026-12', { parcela_num: null, parcela_total: null, descricao_original: 'ABC 3/12' });
    const r = rodar([antiga], [fatura('2026-12')]);
    expect(r.alterados[0]).toMatchObject({ parcela_num: 3, parcela_total: 12 });
    expect(r.novos).toHaveLength(9);
  });

  it('última parcela sozinha, conta corrente ou sem fatura: nada a fazer', () => {
    expect(rodar([parcela(12, 12, '2026-12')], [fatura('2026-12')]).novos).toEqual([]);
    expect(rodar([parcela(3, 12, '2026-12', { conta_id: 'cta_azul' })], [fatura('2026-12')]).novos).toEqual([]);
    expect(rodar([parcela(3, 12, '2026-12', { fatura_id: null })], []).novos).toEqual([]);
  });
});

describe('fatura seguinte: a parcela real casa com a prevista', () => {
  it('"LOJA EXEMPLO 04/12" na fatura de janeiro vira a prevista 4/12, agendada e sem duplicar', async () => {
    const { conciliar } = await import('./importacao/conciliacao');
    const p3 = parcela(3, 12, '2026-12');
    const r = rodar([p3], [fatura('2026-12')]);
    const prev4 = r.novos.find((l) => l.parcela_num === 4)!;
    const fatJan = r.faturasNovas.find((f) => f.id === prev4.fatura_id)!;
    const res = conciliar(
      [{ data: '2026-09-15', descricao: 'LOJA EXEMPLO 04/12', valor: 100, sentido: 'saida', parcela: { num: 4, total: 12 } }],
      {
        contaId: 'cta_verde', contas, lancamentos: [p3, ...r.novos], regras: [], recorrencias: [], categorias: [],
        caixaEntrada: [], janelaDias: 5, hoje: '2027-01-02', importacaoId: 'imp_jan', fatura: fatJan,
      },
    );
    expect(res.caixa).toEqual([]);
    expect(res.casados).toEqual([expect.objectContaining({ id: prev4.id, status: 'agendado', conciliado: true, fatura_id: fatJan.id })]);
  });
});

describe('validar parcelas projetadas (D98)', () => {
  it('"Isso aconteceu?" só pergunta depois do vencimento da fatura da parcela, não pela data da compra', () => {
    const p3 = parcela(3, 12, '2026-12', { data_competencia: '2026-10-30' });
    const r = rodar([p3], [fatura('2026-12')]);
    // Hoje 05/12: a compra foi em 30/10, mas a 4/12 só vence em 06/01.
    expect(previstosVencidos(r.novos, '2026-12-05', 5)).toEqual([]);
    // Fatura de janeiro venceu e não foi importada: aí sim pergunta, só sobre a 4/12.
    expect(previstosVencidos(r.novos, '2027-01-12', 5).map((l) => l.parcela_num)).toEqual([4]);
  });

  it('resumo mostra qual parcela, de quantas, a fatura e as já confirmadas', () => {
    const p2 = parcela(2, 12, '2026-11', { status: 'realizado', parcelamento_id: 'par_y', descricao: 'Amazon Marketplace - Parcela' });
    const p3 = parcela(3, 12, '2026-12', { parcelamento_id: 'par_y', descricao: 'Amazon Marketplace - Parcela' });
    const fats = [fatura('2026-11'), fatura('2026-12')];
    const r = completarParcelasDaFatura({ lancamentos: [p2, p3], parcelamentos: [], faturas: fats, contas, parametros, hoje: '2026-12-05' });
    const p4 = r.novos[0];
    expect(p4.descricao).toBe('Amazon Marketplace');
    const res = resumoParcela(p4, [p2, p3, ...r.novos], [...fats, ...r.faturasNovas], [])!;
    expect(res).toMatchObject({ num: 4, total: 12, descricao: 'Amazon Marketplace', valorTotal: 1200, confirmadas: [2, 3] });
    expect(res.fatura?.data_vencimento).toBe('2027-01-06');
  });

  it('descrição sem o pedaço de parcela', () => {
    expect(descricaoSemParcela('Abril Comunicacoes S.A - Parcela')).toBe('Abril Comunicacoes S.A');
    expect(descricaoSemParcela('Loja - Parcela 3/12')).toBe('Loja');
    expect(descricaoSemParcela('LOJA 03/12')).toBe('LOJA');
    expect(descricaoSemParcela('Parcela')).toBe('Parcela');
  });
});
