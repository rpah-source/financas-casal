import { describe, expect, it } from 'vitest';
import { comparar, lugarTemOutrasCompras } from './comparacao';
import { planejarAceiteAutomatico } from './importacao/automatico';
import { conciliar } from './importacao/conciliacao';
import { criarLancamento } from './lancamento';
import { gerarPrevistos } from './recorrencias';
import type { Conta, Lancamento, RegistroGenerico } from './types';

const HOJE = '2026-12-22';
const contas = [{ id: 'cta_azul', nome: 'Conta Azul', tipo: 'corrente', apelidos: [], ativa: true, saldo_inicial: 0, data_saldo_inicial: null }] as unknown as Conta[];
const remedio: RegistroGenerico = { id: 'rec_r', descricao: 'Remédio 60 comp', tipo: 'despesa', valor: 150, conta_id: 'cta_azul', frequencia: 'mensal', dia_mes: '22', padrao_banco: 'FARMACIA EXEMPLO', tolerancia_valor_pct: 30, ativa: true };
const lan = (valor: number, data: string, descricao: string, o: Partial<Lancamento> = {}): Lancamento => ({
  ...criarLancamento({ tipo: 'despesa', valor, descricao, contaId: 'cta_azul', data, quem: 'casal', origem: 'importacao' }, { contas, categorias: [], hoje: HOJE }), ...o,
});
const previsto = lan(150, '2026-12-22', 'Remédio 60 comp', { id: 'prev', status: 'previsto', recorrencia_id: 'rec_r' });
const passado = [lan(150, '2026-11-22', 'Farmacia Exemplo'), lan(28, '2026-11-24', 'Farmacia Exemplo'), lan(173, '2026-10-01', 'Farmacia Exemplo'), lan(40, '2026-12-01', 'Mercado Exemplo')];
const chegou = (valor: number, data = HOJE) => ({ texto: 'FARMACIA EXEMPLO', valor, data, contaId: 'cta_azul' });

describe('comparação para decidir "é esse?" (D108)', () => {
  it('traz diferença, histórico do lugar e avisa que pode ser outra compra', () => {
    const r = comparar(chegou(30, '2026-12-24'), previsto, [previsto, ...passado], [remedio]);
    expect(r).toMatchObject({ diferenca: -120, diferencaPct: -80, dias: 2, outraConta: false, outras: { quantas: 2, menor: 28, maior: 173 } });
    expect(r.historico.map((h) => [h.lancamento.valor, h.mesma])).toEqual([[28, false], [150, true], [173, false]]);
    expect(r.dica).toMatch(/pode ser outra compra/);
  });
  it('sem outras compras no lugar, não sugere que é outra', () => {
    const r = comparar(chegou(90), previsto, [previsto, passado[0]], [remedio]);
    expect(r.outras).toBeNull();
    expect(r.dica).toMatch(/não achei outras compras/);
  });
  it('valor igual', () => expect(comparar(chegou(150), previsto, [previsto, ...passado], [remedio]).dica).toMatch(/exatamente/));
});

describe('loja com outras compras: valor parecido não casa sozinho (D108)', () => {
  const planejar = (valor: number, historico: Lancamento[]) => {
    const i = { id: 'cxe_1', fonte: 'segundo-cerebro', status: 'novo', conta: 'Conta Azul', texto: 'FARMACIA EXEMPLO', valor, data: HOJE, doc: 'https://drive.google.com/file/d/X/view' };
    return planejarAceiteAutomatico({
      itens: [i], lancamentos: [previsto, ...historico], faturas: [], caixaEntrada: [i], parametros: [], recorrencias: [remedio], janelaDias: 5,
      ctx: { contas, categorias: [], regras: [], pessoas: { pessoa1: 'Alex', pessoa2: 'Sam' }, hoje: HOJE, importacoes: [{ id: 'imp', doc: i.doc }] },
    });
  };
  it('173 pergunta; 150 casa sozinho; sem outras compras, 173 casa', () => {
    expect(lugarTemOutrasCompras(previsto, passado, [remedio], HOJE)).toBe(true);
    expect(planejar(173, passado)).toMatchObject({ novos: [], alterados: [], ficam: [{}] });
    expect(planejar(150, passado).alterados.map((l) => l.id)).toEqual(['prev']);
    expect(planejar(173, [passado[0]]).alterados.map((l) => l.id)).toEqual(['prev']);
  });
  it('na importação do app vira sugestão', () => {
    const r = conciliar([{ data: HOJE, descricao: 'FARMACIA EXEMPLO', valor: 173, sentido: 'saida' }], {
      contaId: 'cta_azul', contas, lancamentos: [previsto, ...passado.map((l) => ({ ...l, conciliado: true }))], regras: [], recorrencias: [remedio], categorias: [], caixaEntrada: [], janelaDias: 5, hoje: HOJE, importacaoId: 'imp_x',
    });
    expect(r).toMatchObject({ casados: [], sugeridos: 1 });
  });
});

describe('conta paga nos últimos dias do mês anterior (D109)', () => {
  const luz: RegistroGenerico = { id: 'rec_l', descricao: 'Luz', tipo: 'despesa', valor: 200, conta_id: 'cta_azul', frequencia: 'mensal', dia_mes: 'primeiro_util', inicio: '2026-12-01', ativa: true };
  const l = (data: string, status: Lancamento['status'] = 'realizado') => lan(200, data, 'Luz', { recorrencia_id: 'rec_l', status });
  const meses = (ls: Lancamento[], hoje = '2026-12-30', rec = luz) => gerarPrevistos({ recorrencias: [rec], lancamentos: ls, contas, hoje }).map((x) => x.data_competencia.slice(0, 7));
  it('não reaparece como prevista no mês novo', () => {
    expect(meses([l('2026-12-01'), l('2026-12-30')])).toEqual(['2027-02']);
    expect(meses([l('2026-12-01'), l('2026-12-30')], '2027-01-02')).toEqual(['2027-02', '2027-03']);
  });
  it('vale quando a recorrência só começa no mês seguinte', () => {
    expect(meses([l('2026-12-30')], '2026-12-30', { ...luz, inicio: '2027-01-01' })).toEqual(['2027-02']);
  });
  it('conta do próprio mês paga com atraso não apaga a do mês seguinte', () => {
    expect(meses([l('2026-12-30')])).toEqual(['2027-01', '2027-02']);
  });
});
