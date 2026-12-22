import { describe, expect, it } from 'vitest';
import { filtrarLancamentos, totalFiltro } from './filtros';
import { calcularSemanadaSugerida, fotografiaDoMes } from './fotografia';
import { itensDaNatureza, mesesAntes, parcelamentosAtivos, rankingCategorias, tabulacaoDividas } from './fotografiaDetalhe';
import { ordenarCaixa } from './importacao/caixa';
import type { Lancamento, Parametro } from './types';

let n = 0;
const lan = (p: Partial<Lancamento> & { valor: number }): Lancamento => ({
  id: `lan_t${++n}`,
  tipo: 'despesa',
  status: 'realizado',
  descricao: 'Item',
  data_competencia: '2026-11-10',
  data_caixa: '2026-11-10',
  conta_id: 'cta_azul',
  categoria: 'Alimentação',
  natureza: 'variavel',
  quem: 'casal',
  ...p,
});

const params = (extra: Array<[string, string]> = []): Parametro[] =>
  [['margem.pct', '10'], ['semanada.valor', '500'], ...extra].map(([chave, valor]) => ({ chave, escopo: null, valor, vigente_desde: '2000-01-01' }));

describe('semanada sugerida (9.3)', () => {
  it('V = E ÷ (1 + m) − F, por semana, para baixo em múltiplos de 10', () => {
    // E = 11000, m = 10% → 10000; F = 6000 → V = 4000; 4 semanas → 1000.
    expect(calcularSemanadaSugerida(11000, 6000, 10, 4).valor).toBe(1000);
    // V = 3999 → 999,75/semana → 990.
    expect(calcularSemanadaSugerida(11000, 6001, 10, 4).valor).toBe(990);
  });

  it('compromissos acima das entradas: R$ 0', () => {
    const s = calcularSemanadaSugerida(1000, 5000, 15, 4);
    expect(s.valor).toBe(0);
    expect(s.variaveisDoMes).toBeLessThan(0);
  });

  it('na fotografia: F soma fixas, dívidas, sazonais e sonhos; modo sugerida vira a semanada da projeção', () => {
    const ls = [
      lan({ tipo: 'receita', valor: 11000, natureza: 'nenhuma', categoria: 'Salário' }),
      lan({ valor: 4000, natureza: 'fixa' }),
      lan({ valor: 1000, natureza: 'divida' }),
      lan({ valor: 600, natureza: 'sazonal' }),
      lan({ valor: 400, natureza: 'sonho' }),
      lan({ valor: 100, natureza: 'variavel' }),
    ];
    const manual = fotografiaDoMes({ mes: '2026-11', lancamentos: ls, recorrencias: [], parametros: params() });
    // sazonal 600 no mês + provisão 600/12 = 50 → F = 6050 → V = 3950 → 987,50 → 980.
    expect(manual.sugerida.compromissos).toBe(6050);
    expect(manual.sugerida.valor).toBe(980);
    expect(manual.semanada).toBe(500);
    expect(manual.variavel.projecao).toBe(2000);

    const sug = fotografiaDoMes({ mes: '2026-11', lancamentos: ls, recorrencias: [], parametros: params([['semanada.modo', 'sugerida']]) });
    expect(sug.modoSemanada).toBe('sugerida');
    expect(sug.semanada).toBe(980);
    expect(sug.variavel.projecao).toBe(3920);
  });
});

describe('linha da Fotografia abre o Extrato com a mesma soma (10.5)', () => {
  const ls = [
    lan({ tipo: 'receita', valor: 3000, natureza: 'nenhuma', categoria: 'Salário' }),
    lan({ tipo: 'receita', valor: 5000, natureza: 'nenhuma', categoria: 'Empréstimo', excluir_da_analise: true }),
    lan({ valor: 200, natureza: 'fixa' }),
    lan({ valor: 80, natureza: 'fixa', status: 'cancelado' }),
    lan({ valor: 900, natureza: 'fixa', excluir_da_analise: true }),
  ];
  const f = fotografiaDoMes({ mes: '2026-11', lancamentos: ls, recorrencias: [], parametros: params() });

  it('Entradas: empréstimo recebido não aparece na lista aberta', () => {
    const lista = filtrarLancamentos(ls, { mes: '2026-11', tipo: 'receita', soAnalise: true });
    expect(totalFiltro(lista)).toEqual({ total: f.entradas.total, itens: 1 });
  });

  it('Fixas: cancelado e fora da análise não aparecem', () => {
    const lista = filtrarLancamentos(ls, { mes: '2026-11', tipo: 'despesa', natureza: 'fixa', soAnalise: true });
    expect(totalFiltro(lista)).toEqual({ total: -f.fixa.total, itens: 1 });
  });

  it('Extrato aberto direto continua mostrando tudo', () => {
    expect(filtrarLancamentos(ls, { mes: '2026-11' })).toHaveLength(5);
  });
});

describe('itens por natureza', () => {
  it('agrupa pela recorrência ou descrição, com realizado e falta', () => {
    const ls = [
      lan({ valor: 2200, natureza: 'fixa', descricao: 'Aluguel', recorrencia_id: 'rec_a', status: 'previsto' }),
      lan({ valor: 39.9, natureza: 'fixa', descricao: 'Streaming' }),
      lan({ valor: 10, natureza: 'fixa', descricao: 'streaming' }),
      lan({ valor: 99, natureza: 'fixa', descricao: 'Fora do mês', data_competencia: '2026-10-31' }),
    ];
    const itens = itensDaNatureza(ls, '2026-11', 'fixa');
    expect(itens.map((i) => i.nome)).toEqual(['Aluguel', 'Streaming']);
    expect(itens[0]).toMatchObject({ realizado: 0, falta: 2200, total: 2200 });
    expect(itens[1]).toMatchObject({ total: 49.9, quantidade: 2 });
  });

  it('sonhos agrupam pelo projeto', () => {
    const ls = [
      lan({ valor: 300, natureza: 'sonho', descricao: 'Tinta', projeto_area: 'Reforma' }),
      lan({ valor: 200, natureza: 'sonho', descricao: 'Pincel', projeto_area: 'Reforma' }),
    ];
    expect(itensDaNatureza(ls, '2026-11', 'sonho')).toEqual([{ nome: 'Reforma', realizado: 500, falta: 0, total: 500, quantidade: 2 }]);
  });
});

describe('ranking de categorias', () => {
  const ls = [
    lan({ valor: 300, categoria: 'Alimentação', quem: 'pessoa1' }),
    lan({ valor: 100, categoria: 'Alimentação', quem: 'pessoa2' }),
    lan({ valor: 50, categoria: 'Lazer' }),
    lan({ valor: 999, tipo: 'transferencia', categoria: 'Transferências', natureza: 'nenhuma' }),
    lan({ valor: 70, categoria: 'Lazer', status: 'cancelado' }),
    // Meses anteriores: outubro tem dados, setembro não, agosto tem.
    lan({ valor: 200, categoria: 'Alimentação', data_competencia: '2026-10-05' }),
    lan({ valor: 100, categoria: 'Lazer', data_competencia: '2026-08-05' }),
  ];

  it('ordena por total, com média só dos meses com dados', () => {
    const r = rankingCategorias(ls, '2026-11');
    expect(r.linhas.map((l) => l.categoria)).toEqual(['Alimentação', 'Lazer']);
    expect(r.total).toBe(450);
    expect(r.mesesComparados).toBe(2);
    expect(r.linhas[0].media3).toBe(100); // 200 ÷ 2 meses
    expect(r.linhas[1].media3).toBe(50);
    expect(r.linhas[0].porPessoa).toEqual({ pessoa1: 300, pessoa2: 100, casal: 0 });
    expect(r.porPessoa).toEqual({ pessoa1: 300, pessoa2: 100, casal: 50 });
  });

  it('corte por pessoa', () => {
    const r = rankingCategorias(ls, '2026-11', 'pessoa2');
    expect(r.linhas).toHaveLength(1);
    expect(r.total).toBe(100);
  });

  it('sem meses anteriores: média nula', () => {
    expect(rankingCategorias([lan({ valor: 10 })], '2026-11').linhas[0].media3).toBeNull();
  });

  it('mesesAntes atravessa o ano', () => {
    expect(mesesAntes('2026-01', 1)).toBe('2025-12');
    expect(mesesAntes('2026-11', -2)).toBe('2027-01');
  });
});

describe('dívidas (tabulação)', () => {
  it('soma parcelas mensais das ativas, inclusive descontadas em folha (teste 16: aparece na tabulação)', () => {
    const t = tabulacaoDividas([
      { id: 'div_a', credor: 'Banco Fictício', valor_parcela: 300, parcelas_restantes: 10, valor_para_quitar: 2800, total_parcelado: 3000, controlada: true },
      { id: 'div_b', credor: 'Consignado Fictício', valor_parcela: 500, parcelas_restantes: 20, descontada_em_folha: true, controlada: false },
      { id: 'div_c', credor: 'Antiga', valor_parcela: 100, parcelas_restantes: 0 },
      { id: 'div_d', credor: 'Excluída', valor_parcela: 100, parcelas_restantes: 3, excluido: true },
    ]);
    expect(t.linhas.map((l) => l.credor)).toEqual(['Banco Fictício', 'Consignado Fictício', 'Antiga']);
    expect(t.parcelasMensais).toBe(800);
    expect(t.paraQuitar).toBe(2800);
    expect(t.linhas[1]).toMatchObject({ descontadaEmFolha: true, controlada: false });
    expect(t.linhas[2].quitada).toBe(true);
  });
});

describe('compras parceladas', () => {
  it('pagas, restantes e comprometimento dos próximos meses', () => {
    const parc = (num: number, caixa: string, status: Lancamento['status']) =>
      lan({ valor: 100, parcelamento_id: 'par_1', parcela_num: num, parcela_total: 3, data_caixa: caixa, status, conta_id: 'cta_verde' });
    const ls = [parc(1, '2026-11-07', 'realizado'), parc(2, '2026-12-07', 'agendado'), parc(3, '2027-01-07', 'agendado')];
    const r = parcelamentosAtivos({ lancamentos: ls, parcelamentos: [{ id: 'par_1', descricao: 'Geladeira', valor_total: 300, parcelas: 3 }], hoje: '2026-11-20' });
    expect(r.meses).toEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']);
    expect(r.compras[0]).toMatchObject({ descricao: 'Geladeira', pagas: 1, restantes: 2, valorRestante: 200, valorTotal: 300 });
    expect(r.porMes).toEqual([0, 100, 100, 0, 0, 0]);
  });

  it('compra toda paga não aparece', () => {
    const ls = [lan({ valor: 50, parcelamento_id: 'par_2', status: 'realizado' })];
    expect(parcelamentosAtivos({ lancamentos: ls, parcelamentos: [], hoje: '2026-11-20' }).compras).toEqual([]);
  });
});

describe('ordenar a caixa de entrada', () => {
  const itens = [
    { id: 'a', texto: 'padaria', data: '2026-11-10', recebido_em: '1' },
    { id: 'b', texto: 'Água', data: '2026-11-12', recebido_em: '2' },
    { id: 'c', texto: 'mercado', data: '2026-11-08', recebido_em: '3' },
    { id: 'd', texto: 'Banca', data: '2026-11-10', recebido_em: '4' },
  ];
  const previa = (i: (typeof itens)[number]) => ({ data: i.data, descricao: i.texto });
  const ids = (xs: typeof itens) => xs.map((x) => x.id).join('');

  it('por data, mais recentes ou mais antigos (empate pela descrição)', () => {
    expect(ids(ordenarCaixa(itens, previa, 'recentes'))).toBe('bdac');
    expect(ids(ordenarCaixa(itens, previa, 'antigos'))).toBe('cdab');
  });

  it('pela descrição, sem diferenciar acentos e maiúsculas', () => {
    expect(ids(ordenarCaixa(itens, previa, 'descricao'))).toBe('bdca');
  });
});
