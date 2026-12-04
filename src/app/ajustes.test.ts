import { describe, expect, it } from 'vitest';
import { aplicarAjustes } from './estado';
import type { Lancamento } from '../domain/types';

const base = {
  id: 'lan_1', tipo: 'despesa', status: 'realizado', descricao: 'Mercado', valor: 50,
  data_competencia: '2026-12-01', data_caixa: '2026-12-01', conta_id: 'cta_1',
  categoria: 'Alimentação', subcategoria: 'Mercado', quem: 'casal', observacao: '',
} as unknown as Lancamento;

describe('aplicarAjustes (Ajustar ao confirmar)', () => {
  it('sem ajustes, nada muda', () => {
    expect(aplicarAjustes(base, {})).toEqual(base);
  });
  it('muda nome, categoria, pessoa e observação', () => {
    const r = aplicarAjustes(base, { descricao: '  Feira de domingo ', categoria: 'Lazer', subcategoria: null, quem: 'pessoa2', observacao: 'com amigos' });
    expect(r).toMatchObject({ descricao: 'Feira de domingo', categoria: 'Lazer', subcategoria: null, quem: 'pessoa2', observacao: 'com amigos', valor: 50 });
  });
  it('descrição vazia não apaga o nome', () => {
    expect(aplicarAjustes(base, { descricao: '   ' }).descricao).toBe('Mercado');
  });
  it('trocar a categoria sem subcategoria limpa a subcategoria antiga', () => {
    expect(aplicarAjustes(base, { categoria: 'Lazer' }).subcategoria).toBeNull();
  });
});
