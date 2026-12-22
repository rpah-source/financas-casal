import { categoriasPadrao } from '../domain/categoriasPadrao';
import { montarLinha } from '../domain/linhas';
import { cabecalhos, type NomeAba } from '../domain/schema';
import type { Celula } from '../domain/valores';
import { gerarDadosDemo } from './demoData';
import { somarDias } from '../domain/dates';
import { criarParcelamento } from '../domain/faturas';
import type { Parametro } from '../domain/types';

/**
 * Monta uma planilha fictícia em memória (mesmo formato da real) para o
 * modo demonstração. Assim a demonstração passa pelo mesmo caminho de
 * leitura que os dados de verdade.
 */
export function planilhaDemo(hoje: string): Partial<Record<NomeAba, Celula[][]>> {
  const d = gerarDadosDemo(hoje);
  const parametros: Array<Record<string, any>> = [
    { chave: 'pessoa1.nome', valor: d.pessoas.pessoa1, vigente_desde: '2000-01-01' },
    { chave: 'pessoa2.nome', valor: d.pessoas.pessoa2, vigente_desde: '2000-01-01' },
    { chave: 'semanada.valor', valor: String(d.semanada), vigente_desde: '2000-01-01' },
    { chave: 'semana.cortes', valor: d.cortes, vigente_desde: '2000-01-01' },
    { chave: 'cartao.fechamento_dia', escopo: 'cta_demo_verde', valor: '28', vigente_desde: '2000-01-01' },
    { chave: 'cartao.vencimento_dia', escopo: 'cta_demo_verde', valor: '6', vigente_desde: '2000-01-01' },
  ];
  // Compra parcelada fictícia (3×), gerada como o app faz: uma parcela em cada fatura.
  const parc = criarParcelamento({
    base: {
      id: 'lan_demo_parc', tipo: 'despesa', status: 'agendado', descricao: 'Cadeira (exemplo)', valor: 450,
      data_competencia: somarDias(hoje, -10), data_caixa: somarDias(hoje, -10), conta_id: 'cta_demo_verde',
      categoria: 'Compras', natureza: 'sonho', quem: 'casal', origem: 'parcelamento',
    },
    parcelas: 3,
    parametros: parametros.map((p) => ({ escopo: null, ...p }) as Parametro),
    faturas: [],
    hoje,
    agoraISO: `${hoje}T12:00:00.000Z`,
  });
  // Farmácia onde se compra o remédio do mês e também outras coisas (D108).
  const farmacia = [[33, 149.9], [18, 27.5], [9, 64.2]].map(([dias, valor], i) => ({
    id: `lan_demo_farmacia_${i + 1}`, tipo: 'despesa', status: 'realizado', descricao: 'Farmacia Exemplo Loja 12', valor, data_competencia: somarDias(hoje, -dias),
    data_caixa: somarDias(hoje, -dias), conta_id: 'cta_demo_azul', categoria: 'Saúde', subcategoria: 'Farmácia', natureza: 'variavel', quem: 'casal', origem: 'importacao', conciliado: true,
  }));
  const tab = (aba: NomeAba, regs: Array<Record<string, any>>) => [
    cabecalhos(aba),
    ...regs.map((r) => montarLinha(cabecalhos(aba), { ...r })),
  ];
  return {
    Contas: tab('Contas', d.contas.map((c) => ({ ...c, apelidos: c.apelidos.join(', ') }))),
    Lancamentos: tab('Lancamentos', [...d.lancamentos, ...parc.lancamentos, ...farmacia]),
    Categorias: tab('Categorias', categoriasPadrao()),
    ProjetosAreas: tab('ProjetosAreas', [
      { nome: 'Reforma da varanda (exemplo)', tipo: 'projeto', id_indice: 'P-0001', ativo: true },
      { nome: 'Pets (exemplo)', tipo: 'area', ativo: true },
      { nome: 'Saúde (exemplo)', tipo: 'area', ativo: true },
    ]),
    Regras: tab('Regras', [
      { id: 'reg_demo_1', padrao: 'ifood', descricao: 'iFood', categoria: 'Alimentação', subcategoria: 'Delivery', prioridade: 0, vezes_usada: 3, ativa: true },
      { id: 'reg_demo_2', padrao: 'uber', descricao: 'Uber', categoria: 'Transporte', subcategoria: 'Aplicativo/Táxi', prioridade: 0, vezes_usada: 2, ativa: true },
    ]),
    Recorrencias: tab('Recorrencias', [
      { id: 'rec_demo_faxina', descricao: 'Faxina', tipo: 'despesa', valor: 180, conta_id: 'cta_demo_azul', categoria: 'Serviços', subcategoria: 'Faxina', natureza: 'fixa', quem: 'casal', frequencia: 'semanal', dia_semana: 5, inicio: '2026-01-01', ativa: true },
      { id: 'rec_demo_salario', descricao: 'Salário', tipo: 'receita', valor: 6000, conta_id: 'cta_demo_azul', categoria: 'Salário', natureza: 'nenhuma', quem: 'pessoa1', frequencia: 'mensal', dia_mes: 'primeiro_util', inicio: '2026-01-01', ativa: true },
      { id: 'rec_demo_vale', descricao: 'Crédito do vale', tipo: 'receita', valor: 900, conta_id: 'cta_demo_vale', categoria: 'Benefício', natureza: 'nenhuma', quem: 'pessoa1', frequencia: 'mensal', dia_mes: 'ultimo_util', inicio: '2026-01-01', ativa: true },
      { id: 'rec_demo_streaming', descricao: 'Streaming de vídeo', tipo: 'despesa', valor: 39.9, conta_id: 'cta_demo_verde', categoria: 'Assinaturas', subcategoria: 'Streaming de vídeo', natureza: 'fixa', quem: 'casal', frequencia: 'mensal', dia_mes: '12', inicio: '2026-01-01', ativa: true },
      { id: 'rec_demo_aluguel', descricao: 'Aluguel', tipo: 'despesa', valor: 2200, conta_id: 'cta_demo_azul', categoria: 'Moradia', subcategoria: 'Aluguel', natureza: 'fixa', quem: 'casal', frequencia: 'mensal', dia_mes: '5', inicio: '2026-01-01', ativa: true },
      { id: 'rec_demo_remedio', descricao: 'Remédio contínuo 60 comp. (Farmácia Exemplo)', tipo: 'despesa', valor: 149.9, conta_id: 'cta_demo_azul', categoria: 'Saúde', subcategoria: 'Farmácia', natureza: 'fixa', quem: 'casal', frequencia: 'mensal', dia_mes: String(Number(hoje.slice(8))), inicio: hoje, padrao_banco: 'FARMACIA EXEMPLO', tolerancia_valor_pct: 30, ativa: true },
      { id: 'rec_demo_luz', descricao: 'Conta de luz', tipo: 'despesa', valor: 160, conta_id: 'cta_demo_azul', categoria: 'Moradia', natureza: 'fixa', quem: 'casal', frequencia: 'mensal', dia_mes: String(Number(hoje.slice(8))), inicio: '2026-01-01', padrao_banco: 'ENERGIA EXEMPLO', ativa: true },
    ]),
    Dividas: tab('Dividas', [
      { id: 'div_demo_1', credor: 'Banco Exemplo', tipo: 'emprestimo_pessoal', controlada: true, juros_mes_pct: 1.9, valor_para_quitar: 2700, total_parcelado: 3000, parcelas_restantes: 10, valor_parcela: 300, dia_vencimento: 15, conta_pagamento_id: 'cta_demo_azul', descontada_em_folha: false },
    ]),
    Parcelamentos: tab('Parcelamentos', [parc.parcelamento]),
    Faturas: tab('Faturas', parc.faturasNovas),
    // Itens vindos de fora (ex.: segundo cérebro) esperando revisão.
    CaixaEntrada: tab('CaixaEntrada', [
      { id: 'cxe_demo_1', recebido_em: `${hoje}T09:00:00.000Z`, fonte: 'segundo_cerebro', texto: 'Farmácia (exemplo) 42,90 no verde', valor: 42.9, data: hoje, conta: 'Cartão Verde', categoria: 'Saúde', quem: 'casal', status: 'novo' },
      { id: 'cxe_demo_2', recebido_em: `${hoje}T09:05:00.000Z`, fonte: 'segundo_cerebro', texto: 'Padaria (exemplo) 18,50 pix', valor: 18.5, data: hoje, conta: 'Conta Azul', quem: 'casal', status: 'novo' },
      { id: 'cxe_demo_3', recebido_em: `${hoje}T09:10:00.000Z`, fonte: 'segundo_cerebro', texto: 'Presente de aniversário (exemplo)', data: hoje, quem: 'pessoa2', status: 'novo' },
      { id: 'cxe_demo_5', recebido_em: `${hoje}T09:20:00.000Z`, fonte: 'segundo_cerebro', texto: 'FARMACIA EXEMPLO LOJA 12', valor: 31.8, data: hoje, conta: 'Conta Azul', status: 'novo' },
      // Conta prevista que veio com valor bem diferente: o app pergunta se é ela (D107).
      { id: 'cxe_demo_4', recebido_em: `${hoje}T09:15:00.000Z`, fonte: 'segundo_cerebro', texto: 'PIX ENERGIA EXEMPLO SA', valor: 112.4, data: hoje, conta: 'Conta Azul', status: 'novo' },
    ]),
    Parametros: tab('Parametros', parametros),
  };
}
