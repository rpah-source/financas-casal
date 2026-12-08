import { describe, expect, it } from 'vitest';
import { previstosVencidos } from '../casamento';
import { sincronizarFaturas } from '../faturas';
import { criarLancamento } from '../lancamento';
import type { Categoria, Conta, Parametro, RegistroGenerico } from '../types';
import { feitoPeloClaude, itensAutomaticos, planejarAceiteAutomatico, semTag } from './automatico';
import type { ContextoCaixa } from './caixa';

const HOJE = '2026-12-08';
const AGORA = '2026-12-08T12:00:00Z';
const contas = [
  { id: 'cta_azul', nome: 'Conta Azul', tipo: 'corrente', apelidos: [], ativa: true, saldo_inicial: 0, data_saldo_inicial: null },
  { id: 'cta_verde', nome: 'Cartão Verde', tipo: 'cartao', conta_pagamento_id: 'cta_azul', apelidos: [], ativa: true, saldo_inicial: 0, data_saldo_inicial: null },
] as unknown as Conta[];
const categorias = [{ categoria: 'Mercado', subcategoria: null, natureza_padrao: 'variavel', ativa: true }] as unknown as Categoria[];
const p = (chave: string, valor: string): Parametro => ({ chave, escopo: 'cta_verde', valor, vigente_desde: '2000-01-01' });
const parametros: Parametro[] = [p('cartao.fechamento_dia', '29'), p('cartao.vencimento_dia', '7')];
const DOC_FATURA = 'https://drive.google.com/file/d/FATURA_DEZ/view';
const importacoes: RegistroGenerico[] = [
  { id: 'imp_1', conta_id: 'cta_verde', nome_arquivo: '2026-12 – Fatura – Cartão Verde.pdf', doc: `${DOC_FATURA}?usp=drivesdk`, excluido: false },
];
const ctx: ContextoCaixa = { contas, categorias, regras: [], pessoas: { pessoa1: 'Alex', pessoa2: 'Sam' }, hoje: HOJE, agoraISO: AGORA, importacoes };
const ctxL = { contas, categorias, hoje: HOJE, agoraISO: AGORA };

let n = 0;
const item = (o: RegistroGenerico): RegistroGenerico => ({
  id: `cxe_${++n}`, fonte: 'segundo-cerebro', status: 'novo', conta: 'Cartão Verde', quem: 'casal', categoria: 'Mercado', doc: DOC_FATURA, ...o,
});

function plano(itens: RegistroGenerico[], lancamentos = [] as ReturnType<typeof criarLancamento>[], caixaExtra: RegistroGenerico[] = []) {
  return planejarAceiteAutomatico({
    itens, lancamentos, faturas: [], caixaEntrada: [...itens, ...caixaExtra], parametros, ctx, janelaDias: 5, agoraISO: AGORA,
  });
}

describe('aceite automático da caixa de entrada (D100)', () => {
  it('só considera itens novos vindos de fora do app', () => {
    const caixa = [item({}), item({ fonte: 'importacao' }), item({ status: 'aceito' }), item({ excluido: true })];
    expect(itensAutomaticos(caixa).map((c) => c.id)).toEqual([caixa[0].id]);
  });

  it('linha de fatura vira lançamento agendado na fatura do arquivo, com a tag claude', () => {
    const r = plano([item({ texto: 'Mercado Bom Preço', valor: '52,30', data: '2026-11-10' })]);
    expect(r.ficam).toEqual([]);
    expect(r.novos).toHaveLength(1);
    const l = r.novos[0];
    expect(l).toMatchObject({ status: 'agendado', valor: 52.3, data_caixa: '2026-12-07', categoria: 'Mercado' });
    expect(feitoPeloClaude(l)).toBe(true);
    expect(r.faturasNovas.map((f) => f.competencia)).toEqual(['2026-12']);
    expect(r.aceitos[0]).toMatchObject({ status: 'aceito', lancamento_id: l.id });
  });

  it('comprovante avulso no cartão (sem fatura) entra previsto', () => {
    const r = plano([item({ texto: 'Padaria', valor: '18', data: '2026-12-05', doc: 'https://drive.google.com/file/d/COMPROVANTE/view' })]);
    expect(r.novos[0]).toMatchObject({ status: 'previsto', fatura_id: expect.any(String) });
  });

  it('fatura confirma a compra prevista lançada à mão: vira agendada, sem duplicar e sem a tag', () => {
    const manual = criarLancamento({ tipo: 'despesa', valor: 18, descricao: 'Pão', contaId: 'cta_verde', data: '2026-11-20', quem: 'casal' }, ctxL);
    const s = sincronizarFaturas({ contas, faturas: [], lancamentos: [manual], parametros, hoje: HOJE });
    const prevista = s.lancamentosAlterados[0];
    expect(prevista.status).toBe('previsto');
    const r = planejarAceiteAutomatico({
      itens: [item({ texto: 'PANIFICADORA X', valor: '18', data: '2026-11-21' })], lancamentos: [prevista], faturas: s.faturasNovas,
      caixaEntrada: [], parametros, ctx, janelaDias: 5, agoraISO: AGORA,
    });
    expect(r.novos).toEqual([]);
    expect(r.alterados[0]).toMatchObject({ id: manual.id, status: 'agendado', descricao: 'Pão', descricao_original: 'PANIFICADORA X' });
    expect(feitoPeloClaude(r.alterados[0])).toBe(false);
  });

  it('duas compras iguais no mesmo dia são duas compras (não absorve lançamento já ligado)', () => {
    const ja = { ...criarLancamento({ tipo: 'despesa', valor: 4.7, descricao: 'Metrô', contaId: 'cta_verde', data: '2026-11-10', quem: 'casal', avulso: false }, ctxL), conciliado: true };
    const ligado = item({ status: 'aceito', lancamento_id: ja.id });
    const r = plano([item({ texto: 'Metrô', valor: '4,70', data: '2026-11-10' })], [ja], [ligado]);
    expect(r.novos).toHaveLength(1);
    expect(r.ficam).toEqual([]);
  });

  it('o mesmo gasto visto pelo app e pelo assistente é um só (liga, não duplica)', () => {
    const ja = { ...criarLancamento({ tipo: 'despesa', valor: 4.7, descricao: 'Metrô', contaId: 'cta_verde', data: '2026-11-10', quem: 'casal', avulso: false }, ctxL), conciliado: true };
    const doApp = { id: 'cxe_app', fonte: 'importacao', status: 'aceito', lancamento_id: ja.id, importacao_id: 'imp_app' };
    const r = planejarAceiteAutomatico({
      itens: [item({ texto: 'Metrô', valor: '4,70', data: '2026-11-10' })], lancamentos: [ja], faturas: [], caixaEntrada: [doApp],
      parametros, ctx: { ...ctx, importacoes: [...importacoes, { id: 'imp_app', conta_id: 'cta_verde', doc: 'https://drive.google.com/file/d/OUTRO/view' }] },
      janelaDias: 5, agoraISO: AGORA,
    });
    expect(r.novos).toEqual([]);
    expect(r.aceitos[0]).toMatchObject({ lancamento_id: ja.id });
  });

  it('parecido com algo lançado e sem dono fica para revisar, com o motivo', () => {
    const ja = { ...criarLancamento({ tipo: 'despesa', valor: 30, descricao: 'Loja A', contaId: 'cta_verde', data: '2026-11-10', quem: 'casal', avulso: false }, ctxL), conciliado: true };
    const r = plano([item({ texto: 'Loja B', valor: '30', data: '2026-11-12' })], [ja]);
    expect(r.novos).toEqual([]);
    expect(r.ficam[0].motivo).toMatch(/Parece já lançado/);
  });

  it('sem conta ou empréstimo ficam; transferência vai para o aceite um a um', () => {
    const r = plano([
      item({ texto: 'Algo', valor: '10', conta: '' , doc: '' }),
      item({ texto: 'Empréstimo', valor: '1000', tipo_sugerido: 'emprestimo', conta: 'Conta Azul', doc: '' }),
      item({ texto: 'Pagamento recebido', valor: '500', tipo_sugerido: 'transferencia' }),
    ]);
    expect(r.ficam).toHaveLength(2);
    expect(r.transferencias).toHaveLength(1);
  });

  it('salvar no app tira a marca do Claude', () => {
    expect(semTag('mercado, claude', 'claude')).toBe('mercado');
    expect(semTag('claude', 'claude')).toBeNull();
  });
});

describe('compra avulsa que nunca veio (D99)', () => {
  it('só pergunta "Isso aconteceu?" depois do vencimento da fatura seguinte', () => {
    const l = criarLancamento({ tipo: 'despesa', valor: 25, descricao: 'Assinatura', contaId: 'cta_verde', data: '2026-11-10', quem: 'casal' }, ctxL);
    const s = sincronizarFaturas({ contas, faturas: [], lancamentos: [l], parametros, hoje: HOJE });
    const prevista = s.lancamentosAlterados[0]; // fatura vence 07/12; a seguinte, 07/01
    expect(previstosVencidos([prevista], '2026-12-20', 5)).toEqual([]);
    expect(previstosVencidos([prevista], '2027-01-13', 5)).toHaveLength(1);
  });
});
