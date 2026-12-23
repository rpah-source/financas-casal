import { describe, expect, it } from 'vitest';
import { descricaoParaSegundoCerebro, nomeComprovante, pastaDoComprovante } from './arquivos';
import { montarBase, type Base } from './base';
import { planejarCiclo } from './editarCartao';
import { planejarRenomear, validarCategoria } from './editarCategorias';
import { apelidosAoRenomear, finaisPorPessoa, juntarFinais } from './editarConta';
import { novaRecorrencia, planejarEdicaoRecorrencia, planejarPausa, precisaDeVigencia, validarRecorrencia, type CamposRecorrencia, type PlanoRecorrencia } from './editarRecorrencia';
import { cicloDaCompra, sincronizarFaturas } from './faturas';
import { criarLancamento } from './lancamento';
import { soMudancas } from './linhas';
import { lerParametro } from './parametros';
import { gerarPrevistos } from './recorrencias';
import { semanasDoMes } from './semana';
import type { Categoria, Conta, Lancamento, Parametro, RegistroGenerico } from './types';
import { cortesDosInicios, iniciosDosCortes, linhasNovas, mudancasDepois } from './vigencia';

const HOJE = '2026-11-19';
const AGORA = '2026-11-19T12:00:00.000Z';
const contas = [
  { id: 'cta_azul', nome: 'Conta Azul', tipo: 'corrente', saldo_inicial: 0, data_saldo_inicial: null, apelidos: [], ativa: true },
  { id: 'cta_verde', nome: 'Cartão Verde', tipo: 'cartao', saldo_inicial: 0, data_saldo_inicial: null, apelidos: [], ativa: true },
] as unknown as Conta[];

const campos = (o: Partial<CamposRecorrencia> = {}): CamposRecorrencia => ({
  descricao: 'Aluguel', tipo: 'despesa', valor: 1000, conta_id: 'cta_azul', conta_destino_id: null, categoria: 'Moradia', subcategoria: null,
  natureza: 'fixa', quem: 'casal', frequencia: 'mensal', dia_semana: null, dia_mes: '25', fim: null, padrao_banco: null, tolerancia_valor_pct: 15, ...o,
});
const recorrencia = (o: Partial<CamposRecorrencia> = {}): RegistroGenerico => ({ ...novaRecorrencia(campos(o), '2026-01-01', AGORA), id: 'rec_1' });
const gerar = (recs: RegistroGenerico[], ls: Lancamento[] = [], hoje = HOJE) => gerarPrevistos({ recorrencias: recs, lancamentos: ls, contas, hoje });

/** Aplica o plano e gera de novo, como o app faz. */
function aplicar(recs: RegistroGenerico[], ls: Lancamento[], p: PlanoRecorrencia, hoje = HOJE) {
  const recs2 = [...recs.map((r) => ({ ...r, ...p.alteradas.find((a) => a.id === r.id) })), ...p.novas];
  const ls2 = ls.map((l) => p.previstos.find((x) => x.id === l.id) ?? l);
  const todos = [...ls2, ...gerar(recs2, ls2, hoje)];
  return { recs: recs2, todos, vivos: todos.filter((l) => !l.excluido).sort((a, b) => a.data_competencia.localeCompare(b.data_competencia)) };
}
const resumo = (ls: Lancamento[]) => ls.map((l) => `${l.data_competencia} ${l.valor} ${l.status}`);

describe('parâmetros com vigência (SPEC 5.9)', () => {
  const p: Parametro[] = [{ chave: 'semanada.valor', escopo: null, valor: '500', vigente_desde: '2000-01-01' }];
  it('mudar = linha nova; o passado continua com o valor antigo', () => {
    const novas = linhasNovas(p, [{ chave: 'semanada.valor', valor: '600' }], '2026-12-01');
    expect(novas).toEqual([{ chave: 'semanada.valor', escopo: '', valor: '600', vigente_desde: '2026-12-01' }]);
    const depois = [...p, ...novas];
    expect(lerParametro(depois, 'semanada.valor', '2026-11-30')).toBe('500');
    expect(lerParametro(depois, 'semanada.valor', '2026-12-01')).toBe('600');
  });
  it('salvar sem mudar nada não cria linha; avisa mudanças já marcadas', () => {
    expect(linhasNovas(p, [{ chave: 'semanada.valor', valor: '500' }], HOJE)).toEqual([]);
    const futuro = { ...p[0], valor: '700', vigente_desde: '2027-01-01' };
    expect(mudancasDepois([...p, futuro], ['semanada.valor'], HOJE)).toEqual([futuro]);
  });
  it('cortes a partir dos dias de início', () => {
    expect(iniciosDosCortes('1-8,9-15,16-22,23-fim')).toBe('1, 9, 16, 23');
    expect(cortesDosInicios('1, 9, 16, 23')).toBe('1-8,9-15,16-22,23-fim');
    expect(cortesDosInicios('1')).toBe('1-fim');
    for (const ruim of ['', '2, 9', '1, 9, 9', '1, 16, 9', '1, 29', '1, x']) expect(cortesDosInicios(ruim)).toBeNull();
    expect(semanasDoMes(2027, 2, cortesDosInicios('1, 8, 15, 22, 28')!)).toHaveLength(5);
  });
});

describe('editar recorrência a partir de uma data (SPEC 5.3 e 10.6)', () => {
  const pago = (ls: Lancamento[]) => ls.map((l) => (l.data_competencia < HOJE ? { ...l, status: 'realizado' as const } : l));

  it('valor novo a partir de hoje: corrige os previstos no lugar e não toca no realizado', () => {
    const rec = recorrencia({ dia_mes: '10' });
    const ls = pago(gerar([rec]));
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ dia_mes: '10', valor: 1200 }), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA });
    const r = aplicar([rec], ls, p);
    expect(resumo(r.vivos)).toEqual(['2026-11-10 1000 realizado', '2026-12-10 1200 previsto', '2027-01-10 1200 previsto']);
    expect(r.todos).toHaveLength(3);
    expect(p.novas).toEqual([]);
  });

  it('valor novo a partir de data futura: divide em duas e mantém o valor antigo até a véspera', () => {
    const rec = recorrencia();
    const ls = gerar([rec]);
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ valor: 1200 }), desde: '2027-01-01', hoje: HOJE, lancamentos: ls, agora: AGORA });
    expect(p.alteradas).toEqual([{ id: 'rec_1', fim: '2026-12-31', atualizado_em: AGORA }]);
    const r = aplicar([rec], ls, p);
    expect(resumo(r.vivos)).toEqual(['2026-11-25 1000 previsto', '2026-12-25 1000 previsto', '2027-01-25 1200 previsto']);
    // Abrir de novo não duplica; e meses depois só a nova gera.
    expect(gerar(r.recs, r.todos)).toEqual([]);
    expect(resumo(gerar(r.recs, r.todos, '2027-02-03')).every((x) => x.includes(' 1200 '))).toBe(true);
  });

  it('data futura no meio do mês, depois do dia antigo: não ficam duas no mesmo mês', () => {
    const rec = recorrencia({ dia_mes: '10' });
    const ls = gerar([rec]);
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ dia_mes: '20' }), desde: '2026-12-15', hoje: HOJE, lancamentos: ls, agora: AGORA });
    expect(resumo(aplicar([rec], ls, p).vivos).map((x) => x.slice(0, 10))).toEqual(['2026-11-10', '2026-12-10', '2027-01-20']);
  });

  it('mudar o dia a partir de hoje: o mês já pago não ganha outro previsto', () => {
    const rec = recorrencia({ dia_mes: '10' });
    const ls = pago(gerar([rec]));
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ dia_mes: '25' }), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA });
    const r = aplicar([rec], ls, p);
    expect(r.vivos.map((l) => l.data_competencia)).toEqual(['2026-11-10', '2026-12-25', '2027-01-25']);
    expect(gerar(r.recs, r.todos)).toEqual([]);
  });

  it('de mensal para semanal: não cria previstos antes da data', () => {
    const rec = recorrencia();
    const ls = gerar([rec]);
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ frequencia: 'semanal', dia_semana: 5, dia_mes: null }), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA });
    const r = aplicar([rec], ls, p);
    expect(r.vivos[0].data_competencia).toBe('2026-11-20');
    expect(gerar(r.recs, r.todos)).toEqual([]);
  });

  it('trocar de conta para o cartão solta da fatura antiga e volta a data de caixa', () => {
    const rec = recorrencia();
    const ls = gerar([rec]).map((l) => ({ ...l, fatura_id: 'fat_velha', data_caixa: '2027-02-07' }));
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ conta_id: 'cta_verde' }), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA });
    expect(p.previstos.every((l) => l.conta_id === 'cta_verde' && l.fatura_id === null && l.data_caixa === l.data_competencia)).toBe(true);
  });

  it('nome e texto do banco não pedem data; sem mudança, nada a gravar; data final corta os previstos', () => {
    const rec = recorrencia();
    const ls = gerar([rec]);
    expect(precisaDeVigencia(rec, campos({ descricao: 'Casa', padrao_banco: 'IMOB' }))).toBe(false);
    expect(planejarEdicaoRecorrencia({ rec, campos: campos(), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA }).alteradas).toEqual([]);
    const p = planejarEdicaoRecorrencia({ rec, campos: campos({ fim: '2026-12-31' }), desde: HOJE, hoje: HOJE, lancamentos: ls, agora: AGORA });
    expect(aplicar([rec], ls, p).vivos.map((l) => l.data_competencia)).toEqual(['2026-11-25', '2026-12-25']);
  });

  it('pausar tira os previstos de hoje em diante; voltar recomeça de hoje', () => {
    const rec = recorrencia({ dia_mes: '10' });
    const ls = gerar([rec]);
    const pausada = aplicar([rec], ls, planejarPausa(rec, false, ls, HOJE, AGORA));
    expect(pausada.vivos.map((l) => l.data_competencia)).toEqual(['2026-11-10']);
    const volta = aplicar(pausada.recs, pausada.todos, planejarPausa(pausada.recs[0], true, pausada.todos, HOJE, AGORA));
    expect(volta.vivos.map((l) => l.data_competencia)).toEqual(['2026-11-10', '2026-12-10', '2027-01-10']);
  });

  it('valida os campos', () => {
    expect(validarRecorrencia(campos())).toBeNull();
    expect(validarRecorrencia(campos({ dia_mes: 'primeiro_util' }))).toBeNull();
    for (const ruim of [{ valor: 0 }, { descricao: ' ' }, { dia_mes: '32' }, { dia_mes: '' }, { frequencia: 'semanal' as const }, { tipo: 'transferencia' as const }]) {
      expect(validarRecorrencia(campos(ruim))).toBeTruthy();
    }
  });
});

describe('mudar fechamento e vencimento do cartão', () => {
  const params: Parametro[] = [
    { chave: 'cartao.fechamento_dia', escopo: 'cta_verde', valor: '25', vigente_desde: '2000-01-01' },
    { chave: 'cartao.vencimento_dia', escopo: 'cta_verde', valor: '5', vigente_desde: '2000-01-01' },
  ];
  const compra = (data: string) => criarLancamento({ tipo: 'despesa', valor: 10, descricao: 'x', contaId: 'cta_verde', data, quem: 'casal' }, { contas, categorias: [], hoje: HOJE, agoraISO: AGORA });
  function cenario() {
    const ls = ['2026-10-20', '2026-11-10', '2026-11-26'].map(compra);
    const s = sincronizarFaturas({ contas, faturas: [], lancamentos: ls, parametros: params, hoje: HOJE });
    return { faturas: s.faturasNovas, lancamentos: ls.map((l) => s.lancamentosAlterados.find((x) => x.id === l.id) ?? l) };
  }
  const mudar = (fechamento: number, vencimento: number, desde = HOJE, extra: Parametro[] = []) => {
    const c = cenario();
    return { ...c, p: planejarCiclo({ cartaoId: 'cta_verde', fechamento, vencimento, desde, hoje: HOJE, contas, parametros: [...params, ...extra], ...c, agora: AGORA }) };
  };

  it('muda as faturas abertas e deixa a fechada como estava', () => {
    const { p, faturas } = mudar(28, 8);
    expect(faturas.map((f) => [f.competencia, f.status])).toEqual([['2026-11', 'fechada'], ['2026-12', 'aberta'], ['2027-01', 'aberta']]);
    expect(p.faturasAlteradas.map((f) => [f.competencia, f.data_fechamento, f.data_vencimento])).toEqual([
      ['2026-12', '2026-11-28', '2026-12-08'], ['2027-01', '2026-12-28', '2027-01-08'],
    ]);
    // A compra de 26/11 passa para a fatura que agora fecha dia 28.
    const c26 = p.lancamentos.find((l) => l.data_competencia === '2026-11-26')!;
    expect(c26).toMatchObject({ fatura_id: faturas[1].id, data_caixa: '2026-12-08' });
    expect(p.lancamentos.find((l) => l.data_competencia === '2026-10-20')).toBeUndefined();
    expect(cicloDaCompra('cta_verde', '2026-10-26', [...params, ...p.parametros])!.data_vencimento).toBe('2026-12-05');
  });

  it('teste 8: vigência a partir de 01/12 não muda a fatura que fecha em novembro', () => {
    const { p } = mudar(28, 8, '2026-12-01');
    expect(p.faturasAlteradas.map((f) => f.competencia)).toEqual(['2027-01']);
  });

  it('só acrescenta a linha do que mudou, e não mexe em fatura importada', () => {
    const c = cenario();
    const faturas = c.faturas.map((f) => ({ ...f, valor_importado: 10 }));
    const p = planejarCiclo({ cartaoId: 'cta_verde', fechamento: 25, vencimento: 8, desde: HOJE, hoje: HOJE, contas, parametros: params, faturas, lancamentos: c.lancamentos, agora: AGORA });
    expect(p.parametros).toEqual([{ chave: 'cartao.vencimento_dia', escopo: 'cta_verde', valor: '8', vigente_desde: HOJE }]);
    expect(p.faturasAlteradas).toEqual([]);
  });

  it('recusa, sem mudar nada, quando duas faturas ficariam juntas', () => {
    expect(() => mudar(5, 25)).toThrow(/duas faturas/);
    expect(() => mudar(0, 5)).toThrow();
    expect(() => mudar(7, 7)).toThrow();
  });

  it('primeiro cadastro vale para todas as compras e já cria as faturas', () => {
    const p = planejarCiclo({ cartaoId: 'cta_verde', fechamento: 25, vencimento: 5, desde: HOJE, hoje: HOJE, contas, parametros: [], faturas: [], lancamentos: [compra('2026-10-20')], agora: AGORA });
    expect(p.parametros.map((x) => x.vigente_desde)).toEqual(['2000-01-01', '2000-01-01']);
    expect(p.faturasNovas.map((f) => f.competencia)).toEqual(['2026-11']);
    expect(p.lancamentos[0].fatura_id).toBe(p.faturasNovas[0].id);
  });
});

describe('só o que mudou na tela', () => {
  it('ignora vazio × nulo e compara listas', () => {
    const visto = { nome: 'Conta Azul', apelidos: ['azul'], titular: null, ordem: 1 };
    expect(soMudancas(visto, { nome: 'Conta Céu', apelidos: ['azul'], titular: '' })).toEqual({ nome: 'Conta Céu' });
    expect(soMudancas(visto, { apelidos: ['azul', 'pix'] })).toEqual({ apelidos: ['azul', 'pix'] });
  });
});

describe('categorias e contas', () => {
  const cat = (categoria: string, subcategoria: string | null = null) => ({ categoria, subcategoria, natureza_padrao: null, area_padrao: null, orcamento_mensal: null, ativa: true, ordem: 1 }) as Categoria;
  const base = {
    ...montarBase({}, HOJE).base,
    categorias: [cat('Pets'), cat('Pets', 'Ração'), cat('Lazer'), cat('Dívidas')],
    lancamentos: [{ id: 'a', categoria: 'Pets', subcategoria: 'Ração' }, { id: 'b', categoria: 'Lazer' }, { id: 'c', categoria: 'pets', subcategoria: null }],
    regras: [{ id: 'r', categoria: 'Pets', subcategoria: 'Ração' }],
    caixaEntrada: [{ id: 'x', categoria: 'Pets', status: 'aceito' }, { id: 'y', categoria: 'Pets', status: 'novo' }],
  } as unknown as Base;

  it('renomear leva junto o que aponta pelo nome', () => {
    const p = planejarRenomear(base, base.categorias[0], cat('Bichos'), AGORA);
    expect(p.lancamentos.map((l) => [l.id, l.categoria, l.subcategoria])).toEqual([['a', 'Bichos', 'Ração'], ['c', 'Bichos', null]]);
    expect(p.regras).toHaveLength(1);
    expect(p.caixaEntrada.map((c) => c.id)).toEqual(['y']);
    const s = planejarRenomear(base, base.categorias[1], cat('Pets', 'Comida'), AGORA);
    expect(s.lancamentos.map((l) => [l.id, l.categoria, l.subcategoria])).toEqual([['a', 'Pets', 'Comida']]);
  });

  it('não deixa repetir nome nem renomear as que o app usa', () => {
    expect(validarCategoria(cat('lazer'), base.categorias)).toMatch(/Já existe/);
    expect(validarCategoria(cat('Débitos'), base.categorias, base.categorias[3])).toMatch(/renomeada/);
    expect(validarCategoria(cat('Bichos'), base.categorias, base.categorias[0])).toBeNull();
  });

  it('finais do cartão: vai e volta, e recusa número comprido', () => {
    const f = finaisPorPessoa('1111:pessoa1,2222:pessoa1,3333:pessoa2');
    expect(f).toEqual({ pessoa1: '1111, 2222', pessoa2: '3333', casal: '' });
    expect(juntarFinais(f)).toBe('1111:pessoa1,2222:pessoa1,3333:pessoa2');
    expect(() => juntarFinais({ ...f, casal: '12345678' })).toThrow();
  });

  it('nome antigo da conta vira apelido', () => {
    expect(apelidosAoRenomear(['azul'], 'Conta Azul', 'Conta Céu')).toEqual(['azul', 'Conta Azul']);
    expect(apelidosAoRenomear(['azul'], 'Azul', 'Céu')).toEqual(['azul']);
  });
});

describe('teste 17: destino, nome padrão e bloco do comprovante', () => {
  it('outra área vai para a Entrada; sem área ou na de finanças, para Comprovantes (D70)', () => {
    const ids = { pasta_financas: 'p_fin', pasta_faturas: 'p_comp', pasta_entrada: 'p_ent' };
    expect(pastaDoComprovante({ pastaId: 'p_saude' }, ids)).toEqual({ pasta: 'p_ent', outraArea: true });
    expect(pastaDoComprovante(undefined, ids)).toEqual({ pasta: 'p_comp', outraArea: false });
    expect(pastaDoComprovante({ pastaId: 'p_fin' }, ids)).toEqual({ pasta: 'p_comp', outraArea: false });
  });

  it('com outra área, a descrição leva destino e lançamento', () => {
    expect(nomeComprovante({ data: HOJE, descricao: 'Consulta', valor: 1250.5, ext: 'pdf' })).toBe('2026-11-19 – Comprovante – Consulta – R$ 1.250,50.pdf');
    expect(descricaoParaSegundoCerebro({ destino: 'Saúde (exemplo)', pastaId: 'pasta_x', lancamentoId: 'lan_1', tipo: 'comprovante' }))
      .toBe('[financas] destino: Saúde (exemplo) | pasta_id: pasta_x | lancamento: lan_1 | tipo: comprovante');
  });
});
