import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Fatura } from '../domain/faturas';
import type { Lancamento, RegistroGenerico } from '../domain/types';

/** O app inteiro no modo demonstração, com faturas e itens fictícios (D118, D119). */
beforeAll(() => {
  vi.stubGlobal('location', { search: '?demo=1' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
});

async function abrir() {
  const { App } = await import('./estado');
  const app = new App();
  await app.iniciar();
  const base = app.estado.base!;
  const cartao = base.contas.find((c) => c.tipo === 'cartao')!;
  const conta = base.contas.find((c) => c.tipo === 'corrente')!;
  // Põe linhas na tela e na planilha de mentira, como se já estivessem lá.
  const semear = async (aba: 'Importacoes' | 'CaixaEntrada' | 'Lancamentos', chave: 'importacoes' | 'caixaEntrada' | 'lancamentos', linhas: object[]) => {
    await (app as unknown as { repo: { inserir(a: string, l: object[]): Promise<void> } }).repo.inserir(aba, linhas);
    app.estado = { ...app.estado, base: { ...app.estado.base!, [chave]: [...app.estado.base![chave], ...linhas] } };
  };
  return { app, base, cartao, conta, semear };
}

describe('itens de fatura aceitos à mão em Revisar', () => {
  const preparar = async () => {
    const t = await abrir();
    const { cicloDaCompra } = await import('../domain/faturas');
    // Compra feita no próprio dia do fechamento: pela data cairia na fatura seguinte.
    const dia = cicloDaCompra(t.cartao.id, '2026-03-10', t.base.parametros)!;
    const imp = { id: 'imp_teste', conta_id: t.cartao.id, nome_arquivo: `${dia.competencia} – Fatura – Cartão Verde.pdf`, doc: 'https://exemplo/f' };
    const itens: RegistroGenerico[] = [1, 2].map((n) => ({
      id: `cxe_teste_${n}`, fonte: 'segundo-cerebro', status: 'novo', texto: `Loja ${n}`, valor: 10 * n, data: dia.data_fechamento,
      conta: t.cartao.nome, conta_id: t.cartao.id, quem: 'casal', doc: 'https://exemplo/f',
    }));
    await t.semear('Importacoes', 'importacoes', [imp]);
    await t.semear('CaixaEntrada', 'caixaEntrada', itens);
    const competencia = (l: Lancamento) => t.app.estado.base!.faturas.find((f: Fatura) => f.id === l.fatura_id)?.competencia;
    return { ...t, itens, dia, competencia };
  };

  it('"Aceitar" usa a fatura do arquivo e, depois, o pagamento solto é ligado e quita', async () => {
    const { app, itens, dia, competencia, conta, cartao, semear } = await preparar();
    const pg = { ...app.prepararLancamento({
      tipo: 'transferencia', valor: 10, descricao: 'Pagamento', contaId: conta.id, contaDestinoId: cartao.id, data: dia.data_vencimento, quem: 'casal',
    }).lancamento, status: 'realizado' as const };
    await semear('Lancamentos', 'lancamentos', [pg]);
    const l = await app.aceitarCaixa(itens[0]);
    expect(competencia(l)).toBe(dia.competencia);
    const b = app.estado.base!;
    expect(b.lancamentos.find((x) => x.id === pg.id)?.fatura_id).toBe(l.fatura_id);
    expect(b.faturas.find((f) => f.id === l.fatura_id)?.status).toBe('paga');
    expect(b.lancamentos.find((x) => x.id === l.id)?.status).toBe('realizado');
  });

  it('"Aceitar todos" também usa a fatura do arquivo', async () => {
    const { app, itens, dia, competencia } = await preparar();
    expect(await app.aceitarVarios(itens)).toBe(2);
    const b = app.estado.base!;
    const novos = itens.map((i) => b.lancamentos.find((l) => l.id === b.caixaEntrada.find((c) => c.id === i.id)!.lancamento_id)!);
    expect(novos.map(competencia)).toEqual([dia.competencia, dia.competencia]);
  });
});
