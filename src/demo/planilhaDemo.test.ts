import { describe, expect, it } from 'vitest';
import { MemoriaTabelas } from '../repo/memoria';
import { RepositorioPlanilha } from '../repo/repositorio';
import { planilhaDemo } from './planilhaDemo';
import { gerarDadosDemo } from './demoData';

describe('planilha de demonstração', () => {
  it('é lida sem problemas e preserva os lançamentos fictícios', async () => {
    const hoje = '2026-11-19';
    const base = await new RepositorioPlanilha(new MemoriaTabelas(planilhaDemo(hoje))).carregar(hoje);
    expect(base.problemas).toEqual([]);
    // + 3 parcelas da compra parcelada fictícia + 3 compras na farmácia.
    expect(base.lancamentos).toHaveLength(gerarDadosDemo(hoje).lancamentos.length + 6);
    expect(base.dividas).toHaveLength(1);
    expect(new Set(base.lancamentos.filter((l) => l.parcelamento_id).map((l) => l.fatura_id)).size).toBe(3);
    expect(base.contas.find((c) => c.id === 'cta_demo_azul')?.apelidos).toEqual(['azul', 'pix']);
  });
});
