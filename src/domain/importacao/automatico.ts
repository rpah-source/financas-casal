import { diffDias } from '../dates';
import { cicloDaCompra, eAvulsaPrevista, obterFatura, type Fatura } from '../faturas';
import { casarComPrevisto, diferencaDeValor, procurarPrevisto, sugerirPrevisto } from '../casamento';
import { lugarTemOutrasCompras } from '../comparacao';
import { similaridade } from '../similaridade';
import type { Lancamento, Parametro, RegistroGenerico } from '../types';
import { chaveDoc, importacaoDoItem, lancamentoDaCaixa, previaCaixa, type ContextoCaixa } from './caixa';

/**
 * Aceite automático da caixa de entrada (D100, pedido do usuário em 08/12/2026).
 *
 * O que o assistente (segundo cérebro) escreve na CaixaEntrada entra sozinho
 * ao abrir o app, sem o usuário tocar em "Aceitar". Os lançamentos novos
 * ganham a tag `claude`, para o usuário saber, ao revisar, que a decisão foi
 * do assistente. Só fica em Revisar o que o app não consegue decidir com
 * segurança (ver `motivo` em `ficam`).
 *
 * Função pura: só planeja. Quem grava é o estado do app.
 */
export const TAG_CLAUDE = 'claude';

export function comTag(tags: string | null | undefined, tag: string): string {
  const lista = String(tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  if (!lista.some((t) => t.toLowerCase() === tag)) lista.push(tag);
  return lista.join(', ');
}

export function semTag(tags: string | null | undefined, tag: string): string | null {
  const lista = String(tags ?? '').split(',').map((t) => t.trim()).filter((t) => t && t.toLowerCase() !== tag);
  return lista.length ? lista.join(', ') : null;
}

export const feitoPeloClaude = (l: Pick<Lancamento, 'tags'>) =>
  String(l.tags ?? '').split(',').some((t) => t.trim().toLowerCase() === TAG_CLAUDE);

/** Itens que o aceite automático considera: os vindos de fora do app. */
export function itensAutomaticos(caixa: RegistroGenerico[]): RegistroGenerico[] {
  return caixa.filter(
    (c) => (c.status ?? 'novo') === 'novo' && c.excluido !== true && String(c.excluido).toUpperCase() !== 'TRUE' && c.fonte !== 'importacao',
  );
}

/** Previstos que um item importado, ainda em "Para confirmar", já aponta. */
export function previstosReservados(caixa: RegistroGenerico[]): Set<string> {
  return new Set(
    caixa.filter((c) => (c.status ?? 'novo') === 'novo' && c.fonte === 'importacao' && c.lancamento_id && !c.excluido).map((c) => String(c.lancamento_id)),
  );
}

export interface PlanoAutomatico {
  /** Lançamentos novos (com a tag `claude`). */
  novos: Lancamento[];
  /** Lançamentos existentes atualizados (previsto confirmado pela fatura, comprovante anexado). */
  alterados: Lancamento[];
  faturasNovas: Fatura[];
  /** Itens da caixa que viram "aceito". */
  aceitos: RegistroGenerico[];
  /** Transferências: o app aceita uma a uma (precisam quitar a fatura certa). */
  transferencias: RegistroGenerico[];
  /** O que fica para o usuário, com o porquê. */
  ficam: { item: RegistroGenerico; motivo: string }[];
}

export function planejarAceiteAutomatico(p: {
  itens: RegistroGenerico[];
  lancamentos: Lancamento[];
  faturas: Fatura[];
  caixaEntrada: RegistroGenerico[];
  parametros: Parametro[];
  recorrencias?: RegistroGenerico[];
  ctx: ContextoCaixa;
  janelaDias: number;
  agoraISO?: string;
  /** O usuário disse "É esse" (D107): id do item → id do previsto que ele confirma. */
  confirmados?: Map<string, string>;
}): PlanoAutomatico {
  const agora = p.agoraISO ?? new Date().toISOString();
  const plano: PlanoAutomatico = { novos: [], alterados: [], faturasNovas: [], aceitos: [], transferencias: [], ficam: [] };
  let faturas = [...p.faturas];
  // Lançamentos já ligados a outro item da caixa não podem "absorver" mais um
  // (ex.: duas viagens de metrô iguais no mesmo dia são duas compras).
  // Mas o mesmo gasto visto por dois caminhos (o app importou o extrato e o
  // assistente também) é um só: aí a origem do item ligado é outra.
  const chaveImp = (i: RegistroGenerico | undefined) =>
    i ? chaveDoc(i.doc) || String(i.id) : 'sem-arquivo';
  const ligadosPor = new Map<string, Set<string>>();
  for (const c of p.caixaEntrada) {
    const id = String(c.lancamento_id ?? '');
    if (!id || (c.status ?? 'novo') !== 'aceito') continue;
    const k = chaveImp(importacaoDoItem(c, p.ctx.importacoes));
    ligadosPor.set(id, (ligadosPor.get(id) ?? new Set()).add(k));
  }
  const usados = new Set<string>();
  const alterados = new Map<string, Lancamento>();
  const atual = (l: Lancamento) => alterados.get(l.id) ?? l;
  const contaDe = (id: string | null) => p.ctx.contas.find((c) => c.id === id);

  const faturaPara = (l: Lancamento, imp: RegistroGenerico | undefined): Fatura | null => {
    const conta = contaDe(l.conta_id);
    if (conta?.tipo !== 'cartao') return null;
    let f = imp?.fatura_id ? faturas.find((x) => x.id === imp.fatura_id && !x.excluido) : undefined;
    // "2026-11 – Fatura – Cartão X" → fatura que vence em 2026-11.
    const comp = String(imp?.nome_arquivo ?? '').match(/^(\d{4}-\d{2})\s*[–-]\s*Fatura/i)?.[1];
    if (!f && comp) {
      f = faturas.find((x) => !x.excluido && x.cartao_id === conta.id && x.competencia === comp);
      if (!f) {
        const ciclo = [-1, 0, 1, 2]
          .map((d) => cicloDaCompra(conta.id, l.data_competencia, p.parametros, d))
          .find((c) => c?.competencia === comp);
        if (ciclo) f = criar(conta.id, ciclo);
      }
    }
    if (!f) {
      const ciclo = cicloDaCompra(conta.id, l.data_competencia, p.parametros);
      if (ciclo) f = criar(conta.id, ciclo);
    }
    return f ?? null;
  };
  const criar = (contaId: string, ciclo: NonNullable<ReturnType<typeof cicloDaCompra>>) => {
    const r = obterFatura(faturas, contaId, ciclo, p.ctx.hoje, agora);
    if (r.nova) {
      faturas = [...faturas, r.fatura];
      plano.faturasNovas.push(r.fatura);
    }
    return r.fatura;
  };

  const reservados = previstosReservados(p.caixaEntrada);
  // Comprovante de um pagamento cuja linha do banco confirmou o previsto nesta mesma leva.
  const confirmadosAgora = new Set<string>();
  const anexarAoConfirmado = (item: RegistroGenerico, l: Lancamento): boolean => {
    const c = [...confirmadosAgora].map((id) => alterados.get(id)!).find(
      (x) =>
        x.tipo === l.tipo && x.conta_id === l.conta_id && Math.abs(x.valor - l.valor) < 0.005 &&
        Math.abs(diffDias(x.data_competencia, l.data_competencia)) <= p.janelaDias,
    );
    if (!c) return false;
    confirmadosAgora.delete(c.id); // um comprovante por pagamento
    alterados.set(c.id, { ...c, docs: juntarDocs(c.docs, item.doc) });
    plano.aceitos.push({ ...item, status: 'aceito', lancamento_id: c.id });
    return true;
  };
  const adiados: { item: RegistroGenerico; l: Lancamento; doBanco: boolean; previsto: Lancamento; sugerir: () => Lancamento | null; criarNovo: () => void }[] = [];

  for (const item of p.itens) {
    const sugerido = String(item.tipo_sugerido ?? '');
    if (sugerido.startsWith('transferencia')) {
      plano.transferencias.push(item);
      continue;
    }
    if (sugerido === 'emprestimo') {
      plano.ficam.push({ item, motivo: 'Empréstimo: precisa cadastrar a dívida' });
      continue;
    }
    let l: Lancamento;
    try {
      l = lancamentoDaCaixa(item, p.ctx);
    } catch (e) {
      plano.ficam.push({ item, motivo: e instanceof Error ? e.message : 'Falta informação' });
      continue;
    }
    const imp = importacaoDoItem(item, p.ctx.importacoes);
    const doBanco = Boolean(imp); // linha de fatura/extrato
    const minhaChave = chaveImp(imp);
    const ligados = { has: (id: string) => Boolean(ligadosPor.get(id)?.has(minhaChave)) };
    const texto = String(item.texto ?? '');
    const desc = (c: Lancamento) => Math.max(similaridade(texto, c.descricao ?? ''), similaridade(texto, c.descricao_original ?? ''));
    const candidatos = p.lancamentos
      .map(atual)
      .filter(
        (c) =>
          !c.excluido && c.status !== 'cancelado' && !usados.has(c.id) && c.tipo === l.tipo &&
          c.conta_id === l.conta_id && Math.abs(c.valor - l.valor) < 0.005,
      );
    const dias = (c: Lancamento) => Math.abs(diffDias(c.data_competencia, l.data_competencia));

    const procura = () => ({
      novo: l, texto, regraId: previaCaixa(item, p.ctx).regraId,
      lancamentos: p.lancamentos.map(atual).filter((c) => !usados.has(c.id) && !reservados.has(c.id)),
      recorrencias: p.recorrencias ?? [], regras: p.ctx.regras, janelaDias: p.janelaDias,
    });

    // Loja onde também se compram outras coisas: só valor igual casa sozinho (D108).
    const casaSozinho = (prev: Lancamento) =>
      Math.abs(prev.valor - l.valor) < 0.005 || !lugarTemOutrasCompras(prev, p.lancamentos, p.recorrencias ?? [], l.data_competencia);

    // 0) Previsto de recorrência (assinatura, conta fixa) que o banco (ou o usuário, D107) confirma.
    const idConfirmado = p.confirmados?.get(String(item.id));
    if (doBanco || idConfirmado) {
      const prev = idConfirmado ? p.lancamentos.find((c) => c.id === idConfirmado && c.status === 'previsto' && !c.excluido) : procurarPrevisto(procura());
      if (idConfirmado && !prev) {
        plano.ficam.push({ item, motivo: 'O previsto não está mais em aberto' });
        continue;
      }
      if (prev && (idConfirmado || (prev.recorrencia_id && prev.conta_id === l.conta_id && casaSozinho(prev)))) {
        if (l.quem === 'casal' && !item.quem) l = { ...l, quem: prev.quem };
        let casado = casarComPrevisto(prev, l, { contas: p.ctx.contas, hoje: p.ctx.hoje, agoraISO: agora });
        const f = faturaPara(casado, imp);
        if (f) casado = { ...casado, fatura_id: f.id, data_caixa: f.data_vencimento, status: f.status === 'paga' ? 'realizado' : 'agendado' };
        casado = { ...casado, descricao_original: String(item.texto ?? '') || casado.descricao_original || null, docs: juntarDocs(casado.docs, item.doc) };
        alterados.set(prev.id, casado);
        usados.add(prev.id);
        confirmadosAgora.add(prev.id);
        plano.aceitos.push({ ...item, status: 'aceito', lancamento_id: prev.id });
        continue;
      }
    }

    // 1) Compra lançada antes da fatura (prevista, ou lançada à mão no fluxo
    //    antigo) que a linha do banco agora confirma.
    if (doBanco) {
      const aguardando = candidatos.filter(
        (c) =>
          dias(c) <= p.janelaDias && !c.conciliado &&
          (eAvulsaPrevista(c) || (['manual', 'texto'].includes(String(c.origem)) && !ligados.has(c.id))),
      );
      const escolhido =
        aguardando.length === 1 ? aguardando[0] : aguardando.filter((c) => desc(c) >= 0.6).sort((a, b) => dias(a) - dias(b))[0];
      if (escolhido) {
        const f = faturaPara(escolhido, imp);
        const confirmado: Lancamento = {
          ...escolhido,
          data_competencia: l.data_competencia,
          fatura_id: f?.id ?? escolhido.fatura_id ?? null,
          data_caixa: f?.data_vencimento ?? escolhido.data_caixa,
          status: f ? (f.status === 'paga' ? 'realizado' : 'agendado') : contaDe(escolhido.conta_id)?.tipo === 'cartao' ? 'agendado' : l.status,
          descricao_original: texto || escolhido.descricao_original || null,
          docs: juntarDocs(escolhido.docs, item.doc),
          atualizado_em: agora,
        };
        alterados.set(escolhido.id, confirmado);
        usados.add(escolhido.id);
        plano.aceitos.push({ ...item, status: 'aceito', lancamento_id: escolhido.id });
        continue;
      }
    }

    // 2) Já está lançado (mesmo dia, valor e descrição parecida) e ninguém ligou nele.
    const iguais = candidatos.filter((c) => !ligados.has(c.id) && c.status !== 'previsto' && dias(c) === 0 && desc(c) >= 0.6);
    // Comprovante avulso: basta um candidato na janela (anexa o comprovante nele).
    const proximos = candidatos.filter((c) => c.status !== 'previsto' && dias(c) <= p.janelaDias && (!doBanco ? true : !ligados.has(c.id)));
    const existente = iguais.length === 1 ? iguais[0] : !doBanco && proximos.length === 1 ? proximos[0] : undefined;
    if (existente) {
      const docs = juntarDocs(existente.docs, item.doc);
      if (docs !== (existente.docs ?? null)) alterados.set(existente.id, { ...existente, docs, atualizado_em: agora });
      usados.add(existente.id);
      plano.aceitos.push({ ...item, status: 'aceito', lancamento_id: existente.id });
      continue;
    }
    if (iguais.length > 1 || proximos.length > (doBanco ? 0 : 1)) {
      plano.ficam.push({ item, motivo: 'Parece já lançado: confira se é o mesmo' });
      continue;
    }

    // 3) Novo.
    const criarNovo = () => {
      const f = faturaPara(l, imp);
      if (f) {
        l = {
          ...l,
          fatura_id: f.id,
          data_caixa: f.data_vencimento,
          status: doBanco ? (f.status === 'paga' ? 'realizado' : 'agendado') : l.status,
        };
      }
      l = { ...l, tags: comTag(l.tags, TAG_CLAUDE) };
      plano.novos.push(l);
      plano.aceitos.push({ ...item, status: 'aceito', lancamento_id: l.id });
    };
    if (!doBanco && anexarAoConfirmado(item, l)) continue;
    // Parece uma conta prevista, mas o valor (ou a data) mudou (D107): decide
    // depois dos outros itens, porque um deles pode ser o casamento certo.
    const sugerir = () => sugerirPrevisto(procura());
    const previsto = sugerir();
    if (previsto) adiados.push({ item, l, doBanco, previsto, sugerir, criarNovo });
    else criarNovo();
  }

  // Cada previsto segura no máximo um item em Revisar: o de valor mais parecido.
  adiados.sort((a, b) => diferencaDeValor(a.previsto, a.l) - diferencaDeValor(b.previsto, b.l));
  for (const a of adiados) {
    if (!a.doBanco && anexarAoConfirmado(a.item, a.l)) continue;
    const previsto = a.sugerir();
    if (previsto) {
      usados.add(previsto.id);
      plano.ficam.push({ item: a.item, motivo: 'Parece uma conta prevista, com outro valor ou data: confira se é ela' });
    } else a.criarNovo();
  }
  plano.alterados = [...alterados.values()];
  return plano;
}

function juntarDocs(docs: string | null | undefined, novo: unknown): string | null {
  const d = String(novo ?? '').trim();
  if (!d || String(docs ?? '').includes(d)) return docs ?? null;
  return [docs, d].filter(Boolean).join(' ');
}
