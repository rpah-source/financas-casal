import { describe, expect, it } from 'vitest';
import { procurarPrevisto, sugerirPrevisto } from '../casamento';
import { criarLancamento } from '../lancamento';
import type { Categoria, Conta, Lancamento, Parametro, RegistroGenerico } from '../types';
import { planejarAceiteAutomatico } from './automatico';
import type { ContextoCaixa } from './caixa';
import { conciliar } from './conciliacao';

/** Conta prevista que chega com outro valor (D107). Dados fictícios. */
const HOJE = '2026-12-10';
const AGORA = '2026-12-10T12:00:00Z';
const contas = [
  { id: 'cta_azul', nome: 'Conta Azul', tipo: 'corrente', apelidos: [], ativa: true, saldo_inicial: 0, data_saldo_inicial: null },
  { id: 'cta_verde', nome: 'Cartão Verde', tipo: 'cartao', conta_pagamento_id: 'cta_azul', apelidos: [], ativa: true, saldo_inicial: 0, data_saldo_inicial: null },
] as unknown as Conta[];
const categorias = [{ categoria: 'Moradia', subcategoria: 'Luz', natureza_padrao: 'fixa', ativa: true }] as unknown as Categoria[];
const parametros: Parametro[] = [];
const EXTRATO = 'https://drive.google.com/file/d/EXTRATO/view';
const importacoes: RegistroGenerico[] = [{ id: 'imp_1', conta_id: 'cta_azul', nome_arquivo: '2026-12 – Extrato – Conta Azul.pdf', doc: EXTRATO, excluido: false }];
const ctx: ContextoCaixa = { contas, categorias, regras: [], pessoas: { pessoa1: 'Alex', pessoa2: 'Sam' }, hoje: HOJE, agoraISO: AGORA, importacoes };

const luz: RegistroGenerico = { id: 'rec_luz', descricao: 'Luz', tipo: 'despesa', valor: 200, conta_id: 'cta_azul', frequencia: 'mensal', dia_mes: '1', padrao_banco: 'ENERGIA EXEMPLO', tolerancia_valor_pct: 15, ativa: true };
const prev = (o: Partial<Lancamento> = {}): Lancamento => ({
  ...criarLancamento({ tipo: 'despesa', valor: 200, descricao: 'Luz', contaId: 'cta_azul', data: '2026-12-01', quem: 'pessoa1', categoria: 'Moradia', subcategoria: 'Luz', origem: 'recorrencia' }, { contas, categorias, hoje: HOJE, agoraISO: AGORA }),
  id: 'lan_luz', recorrencia_id: 'rec_luz', ...o,
});
let n = 0;
const item = (o: RegistroGenerico = {}): RegistroGenerico => ({
  id: `cxe_${++n}`, fonte: 'segundo-cerebro', status: 'novo', conta: 'Conta Azul', texto: 'PIX ENERGIA EXEMPLO SA', valor: 150, data: '2026-12-09', doc: EXTRATO, ...o,
});
const planejar = (itens: RegistroGenerico[], lancamentos: Lancamento[], o: { recorrencias?: RegistroGenerico[]; caixa?: RegistroGenerico[]; confirmados?: Map<string, string> } = {}) =>
  planejarAceiteAutomatico({
    itens, lancamentos, faturas: [], caixaEntrada: [...itens, ...(o.caixa ?? [])], parametros, recorrencias: o.recorrencias ?? [luz], ctx, janelaDias: 5, agoraISO: AGORA, confirmados: o.confirmados,
  });

describe('aceitação: luz prevista 200, entra 150 (−25%), 8 dias depois, com o mesmo padrão', () => {
  it('vira sugestão em Revisar, não lançamento novo', () => {
    const i = item();
    const r = planejar([i], [prev()]);
    expect(r.novos).toEqual([]);
    expect(r.aceitos).toEqual([]);
    expect(r.ficam.map((f) => f.item.id)).toEqual([i.id]);
  });

  it('"É esse": o previsto é atualizado no lugar, sem duplicar e sem perder categoria e pessoa', () => {
    const i = item();
    const r = planejar([i], [prev()], { confirmados: new Map([[String(i.id), 'lan_luz']]) });
    expect(r.novos).toEqual([]);
    expect(r.alterados).toHaveLength(1);
    expect(r.alterados[0]).toMatchObject({
      id: 'lan_luz', valor: 150, data_competencia: '2026-12-09', status: 'realizado', recorrencia_id: 'rec_luz', descricao: 'Luz',
      categoria: 'Moradia', subcategoria: 'Luz', quem: 'pessoa1', descricao_original: 'PIX ENERGIA EXEMPLO SA', docs: EXTRATO,
    });
    expect(r.aceitos[0]).toMatchObject({ id: i.id, status: 'aceito', lancamento_id: 'lan_luz' });
  });

  it('confirmar um previsto que já foi resolvido não grava nada', () => {
    const i = item();
    const r = planejar([i], [prev({ status: 'realizado' })], { confirmados: new Map([[String(i.id), 'lan_luz']]) });
    expect(r).toMatchObject({ novos: [], alterados: [], aceitos: [] });
    expect(r.ficam).toHaveLength(1);
  });

  it('importando o extrato no app: vai para "Para confirmar" apontando o previsto', () => {
    const r = conciliar([{ data: '2026-12-09', descricao: 'PIX ENERGIA EXEMPLO SA', valor: 150, sentido: 'saida' }], {
      contaId: 'cta_azul', contas, lancamentos: [prev()], regras: [], recorrencias: [luz], categorias, caixaEntrada: [], janelaDias: 5, hoje: HOJE, importacaoId: 'imp_x',
    });
    expect(r).toMatchObject({ sugeridos: 1, novos: 0, casados: [] });
    expect(r.caixa[0].lancamento_id).toBe('lan_luz');
  });
});

describe('aceite automático com previstos', () => {
  it('dentro da tolerância e da janela, o padrao_banco casa sozinho (SPEC 8.4)', () => {
    const r = planejar([item({ valor: 190, data: '2026-12-03' })], [prev()]);
    expect(r.ficam).toEqual([]);
    expect(r.alterados[0]).toMatchObject({ id: 'lan_luz', valor: 190 });
  });

  it('comprovante avulso (sem extrato) pergunta, em vez de duplicar o previsto', () => {
    const r = planejar([item({ valor: 200, data: '2026-12-01', doc: '' })], [prev()]);
    expect(r.novos).toEqual([]);
    expect(r.ficam).toHaveLength(1);
  });

  it('comprovante e linha do extrato na mesma leva: um lançamento só, em qualquer ordem', () => {
    const comprovante = item({ valor: 190, data: '2026-12-03', doc: 'https://drive.google.com/file/d/COMPROVANTE/view' });
    const banco = item({ valor: 190, data: '2026-12-03' });
    for (const itens of [[comprovante, banco], [banco, comprovante]]) {
      const r = planejar(itens, [prev()]);
      expect(r.novos).toEqual([]);
      expect(r.aceitos.map((a) => a.lancamento_id)).toEqual(['lan_luz', 'lan_luz']);
      expect(r.alterados).toHaveLength(1);
    }
  });

  it('cada previsto segura só um item (o de valor mais parecido); os outros entram', () => {
    const itens = [item({ valor: 20 }), item({ valor: 150 }), item({ valor: 900 })];
    const r = planejar(itens, [prev()]);
    expect(r.ficam.map((f) => f.item.valor)).toEqual([150]);
    expect(r.novos.map((l) => l.valor).sort((a, b) => a - b)).toEqual([20, 900]);
  });

  it('quem casa dentro da tolerância fica com o previsto, mesmo vindo depois', () => {
    const r = planejar([item({ valor: 90, data: '2026-12-03' }), item({ valor: 198, data: '2026-12-02' })], [prev()]);
    expect(r.alterados[0]).toMatchObject({ id: 'lan_luz', valor: 198 });
    expect(r.novos.map((l) => l.valor)).toEqual([90]);
    expect(r.ficam).toEqual([]);
  });

  it('previsto que já espera confirmação de uma importação não é sugerido de novo', () => {
    const r = planejar([item()], [prev()], { caixa: [{ id: 'cxe_app', fonte: 'importacao', status: 'novo', lancamento_id: 'lan_luz' }] });
    expect(r.novos).toHaveLength(1);
  });
});

describe('sugerirPrevisto: o que não pode virar sugestão', () => {
  const novo = (valor: number, data: string, descricao = 'PIX ENERGIA EXEMPLO SA') =>
    criarLancamento({ tipo: 'despesa', valor, descricao, contaId: 'cta_azul', data, quem: 'casal' }, { contas, categorias, hoje: HOJE });
  const sugerir = (l: Lancamento, lancamentos: Lancamento[], recorrencias = [luz]) => sugerirPrevisto({ novo: l, lancamentos, recorrencias, regras: [], janelaDias: 5 })?.id ?? null;

  it('outro nome, outro mês, outro tipo ou previsto já resolvido', () => {
    expect(sugerir(novo(150, '2026-12-09', 'Mercado Exemplo'), [prev()])).toBeNull();
    expect(sugerir(novo(150, '2026-12-09'), [prev({ data_competencia: '2027-01-01' })])).toBeNull();
    expect(sugerir(novo(150, '2026-12-09'), [prev({ data_competencia: '2026-11-01' })])).toBeNull();
    expect(sugerir({ ...novo(150, '2026-12-09'), tipo: 'receita' }, [prev()])).toBeNull();
    for (const o of [{ status: 'realizado' }, { status: 'cancelado' }, { excluido: true }] as Partial<Lancamento>[]) {
      expect(sugerir(novo(150, '2026-12-09'), [prev(o)])).toBeNull();
    }
  });

  it('conta do fim do mês paga no começo do seguinte é a do mês anterior', () => {
    const nov = prev({ id: 'nov', data_competencia: '2026-11-28' });
    const dez = prev({ id: 'dez', data_competencia: '2026-12-28' });
    expect(sugerir(novo(150, '2026-12-06'), [dez, nov])).toBe('nov');
  });

  it('semanal: só dentro da janela', () => {
    const semanal = { ...luz, frequencia: 'semanal' };
    expect(sugerir(novo(150, '2026-12-09'), [prev()], [semanal])).toBeNull();
    expect(sugerir(novo(150, '2026-12-04'), [prev()], [semanal])).toBe('lan_luz');
  });

  it('duas contas do mesmo fornecedor: a de valor mais parecido', () => {
    const outra = { ...luz, id: 'rec_2' };
    const pequena = prev({ id: 'pequena', recorrencia_id: 'rec_2', valor: 60, data_competencia: '2026-12-09' });
    expect(sugerir(novo(150, '2026-12-09'), [pequena, prev()], [luz, outra])).toBe('lan_luz');
  });

  it('lançamento manual: fora da tolerância o casamento direto não acha, a sugestão acha', () => {
    const l = novo(150, '2026-12-09', 'luz');
    expect(procurarPrevisto({ novo: l, lancamentos: [prev()], recorrencias: [luz], regras: [], janelaDias: 5 })).toBeNull();
    expect(sugerir(l, [prev()])).toBe('lan_luz');
  });
});
