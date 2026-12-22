import { useState } from 'preact/hooks';
import { previstosVencidos } from '../domain/casamento';
import { ddmm } from '../domain/dates';
import { pagamentosDaFatura, totalFatura } from '../domain/faturas';
import { formatarBRL } from '../domain/money';
import { lerParametroNumero } from '../domain/parametros';
import { padraoSugerido } from '../domain/regras';
import type { Lancamento, RegistroGenerico } from '../domain/types';
import { EscolherCategoria, Folha, useToast } from './comum';
import { FormDivida } from './Divida';
import { lerPessoas } from '../domain/parametros';
import { ordenarCaixa, type OrdemCaixa, type PreviaCaixa } from '../domain/importacao/caixa';
import { nomeFatura } from './Fatura';
import { DetalheLancamento } from './DetalheLancamento';
import { useApp } from './useApp';
import { resumoParcela } from '../domain/parcelasFatura';
import { dataDoPrevisto } from '../domain/casamento';
import { eAvulsaPrevista } from '../domain/faturas';

const CHAVE_MANTIDOS = 'fc.mantidos';
const CHAVE_ORDEM = 'fc.ordem_caixa';
const ORDENS: Array<[OrdemCaixa, string]> = [['recentes', 'Data: mais recentes primeiro'], ['antigos', 'Data: mais antigos primeiro'], ['descricao', 'Descrição (A–Z)']];
function lerOrdem(): OrdemCaixa {
  try {
    const o = localStorage.getItem(CHAVE_ORDEM);
    if (ORDENS.some(([v]) => v === o)) return o as OrdemCaixa;
  } catch {
    // sem preferência salva
  }
  return 'recentes';
}
function lerMantidos(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CHAVE_MANTIDOS) ?? '[]'));
  } catch {
    return new Set();
  }
}

/**
 * Revisar (SPEC 10.4): o que veio de faturas/extratos, previstos vencidos e
 * itens da caixa de entrada. Nada entra no extrato sem confirmação.
 */
export function TelaRevisar({ voltar, importar }: { voltar: () => void; importar: () => void }) {
  const [estado, app] = useApp();
  const { base, hoje, ultimaImportacao } = estado;
  const toast = useToast();
  const [categorizando, setCategorizando] = useState<RegistroGenerico | null>(null);
  const [ofertaRegra, setOfertaRegra] = useState<{ padrao: string; categoria: string; subcategoria: string | null; contaId: string } | null>(null);
  const [mantidos, setMantidos] = useState(lerMantidos);
  const [ocupado, setOcupado] = useState(false);
  const [aberto, setAberto] = useState<RegistroGenerico | null>(null);
  const [dividaDe, setDividaDe] = useState<Lancamento | null>(null);
  const [ajustando, setAjustando] = useState<RegistroGenerico | null>(null);
  const [editandoVencido, setEditandoVencido] = useState<Lancamento | null>(null);
  const [detalhe, setDetalhe] = useState<RegistroGenerico | null>(null);
  const [ordem, setOrdemBruta] = useState<OrdemCaixa>(lerOrdem);
  const setOrdem = (o: OrdemCaixa) => {
    setOrdemBruta(o);
    try {
      localStorage.setItem(CHAVE_ORDEM, o);
    } catch {
      // sem persistência
    }
  };
  const selSug = useSelecao();
  const selNovos = useSelecao();
  const selVenc = useSelecao();
  const selExt = useSelecao();
  if (!base) return <p class="discreto">Carregando…</p>;

  const janela = lerParametroNumero(base.parametros, 'conciliacao.janela_dias', hoje, 5);
  const vencidos = previstosVencidos(base.lancamentos, hoje, janela);
  const pendentes = base.caixaEntrada.filter((c) => (c.status ?? 'novo') === 'novo' && !c.excluido);
  const sugestoes = pendentes.filter((c) => c.fonte === 'importacao' && c.lancamento_id);
  const ordenar = (itens: RegistroGenerico[]) => ordenarCaixa(itens, (i) => app.previaCaixa(i), ordem);
  const novos = ordenar(pendentes.filter((c) => c.fonte === 'importacao' && !c.lancamento_id));
  const externos = ordenar(pendentes.filter((c) => c.fonte !== 'importacao'));
  const conta = (id: unknown) => base.contas.find((c) => c.id === id);
  const lanc = (id: unknown) => base.lancamentos.find((l) => l.id === id);

  // Lançados no app, mas não estão na fatura (da última importação de cartão).
  const ultimaImp = [...base.importacoes].reverse().find((i) => i.fatura_id);
  const faturaUlt = ultimaImp ? base.faturas.find((f) => f.id === ultimaImp.fatura_id) : undefined;
  const idsSessao = new Set(ultimaImportacao?.naoEncontrados ?? []);
  const naoEncontrados = base.lancamentos.filter((l) => {
    if (l.excluido || l.conciliado || mantidos.has(l.id) || l.tipo === 'transferencia') return false;
    if (idsSessao.has(l.id)) return true;
    return Boolean(faturaUlt) && l.fatura_id === faturaUlt!.id && ['manual', 'texto'].includes(l.origem ?? 'manual') && l.status !== 'previsto';
  });

  async function rodar(f: () => Promise<unknown>, msg?: string) {
    setOcupado(true);
    try {
      await f();
      if (msg) toast({ texto: msg });
    } catch (e) {
      toast({ texto: e instanceof Error ? e.message : 'Não deu certo.' });
    } finally {
      setOcupado(false);
    }
  }

  function manter(l: Lancamento) {
    const n = new Set(mantidos).add(l.id);
    setMantidos(n);
    try {
      localStorage.setItem(CHAVE_MANTIDOS, JSON.stringify([...n]));
    } catch {
      // sem persistência
    }
  }

  return (
    <section>
      <div class="topo-tela">
        <h1 class="titulo-tela">Revisar</h1>
        <button type="button" class="botao-link" onClick={voltar}>Voltar</button>
      </div>

      <button type="button" class="botao-secundario" onClick={importar}>Trazer outra fatura ou extrato</button>

      {ultimaImportacao && (
        <div class="cartao">
          <p class="contadores">
            <span><strong>{ultimaImportacao.casados}</strong> já batiam</span>
            <span><strong>{sugestoes.length}</strong> para confirmar</span>
            <span><strong>{novos.length}</strong> novos</span>
            {ultimaImportacao.ignorados > 0 && <span><strong>{ultimaImportacao.ignorados}</strong> já importados</span>}
          </p>
          {faturaUlt && ultimaImportacao.faturaId === faturaUlt.id && ultimaImportacao.total !== undefined && (
            <p class="discreto">
              Fatura de {nomeFatura(faturaUlt)}: no banco {formatarBRL(ultimaImportacao.total)} · no app{' '}
              {formatarBRL(totalFatura(faturaUlt, base.lancamentos).total - pagamentosDaFatura(faturaUlt, base.lancamentos))} (fica igual depois de aceitar os itens abaixo).
            </p>
          )}
          {ultimaImportacao.doc && <p class="discreto"><a href={ultimaImportacao.doc} target="_blank" rel="noopener">Ver o arquivo original no Drive</a></p>}
        </div>
      )}

      {vencidos.length === 0 && pendentes.length === 0 && naoEncontrados.length === 0 && (
        <div class="cartao"><p>Nada para revisar agora.</p></div>
      )}

      {sugestoes.length > 0 && (
        <>
          <h2 class="titulo-dia">Para confirmar ({sugestoes.length})</h2>
          <BarraSelecao sel={selSug} ids={sugestoes.filter((s) => lanc(s.lancamento_id)).map((s) => String(s.id))} rotulo="Confirmar" ocupado={ocupado}
            executar={(ids) => rodar(async () => {
              const n = await app.confirmarVarias(sugestoes.filter((s) => ids.has(String(s.id))));
              selSug.limpar();
              toast({ texto: n === 1 ? '1 confirmado' : `${n} confirmados` });
            })} />
          {sugestoes.map((s) => {
            const c = lanc(s.lancamento_id);
            return (
              <div key={String(s.id)} class={`cartao${selSug.tem(String(s.id)) ? ' selecionado' : ''}`}>
                {c && <CaixaSelecao sel={selSug} id={String(s.id)} rotulo={String(s.texto)} />}
                <p><span class="discreto">No banco:</span> <strong>{String(s.texto)}</strong> · {formatarBRL(Number(s.valor))} · {ddmm(String(s.data))}</p>
                {c ? (
                  <p><span class="discreto">Parece ser:</span> <strong>{c.descricao || c.categoria}</strong> · {formatarBRL(c.valor)} · {ddmm(c.data_competencia)} · {conta(c.conta_id)?.nome}</p>
                ) : (
                  <p class="discreto">O lançamento sugerido não existe mais.</p>
                )}
                {c && <MudouDe previsto={c} valor={Number(s.valor)} data={String(s.data)} />}
                <div class="linha-botoes tres">
                  <button type="button" class="botao-primario" disabled={ocupado || !c} onClick={() => rodar(() => app.confirmarSugestao(s), 'Conciliado')}>É esse</button>
                  <button type="button" class="botao-secundario" disabled={ocupado || !c} onClick={() => setAjustando(s)}>Ajustar</button>
                  <button type="button" class="botao-secundario" disabled={ocupado} onClick={() => rodar(() => app.rejeitarSugestao(s))}>Não, é outro</button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {novos.length > 0 && (
        <>
          <div class="topo-tela">
            <h2 class="titulo-dia">Novos ({novos.length})</h2>
            <button type="button" class="botao-link" disabled={ocupado} onClick={() => rodar(async () => {
              const n = await app.aceitarVarios(novos);
              const faltam = novos.length - n;
              toast({ texto: `${aceitos(n)}${faltam ? ` · ${faltam} ficaram: toque neles para completar (ex.: a outra conta)` : ''}` });
            })}>Aceitar todos</button>
          </div>
          <p class="discreto">Toque no nome de um item para ver tudo e ajustar antes de lançar.</p>
          {novos.length > 1 && <SeletorOrdem ordem={ordem} mudar={setOrdem} id="ord-novos" />}
          <BarraSelecao sel={selNovos} ids={novos.map((i) => String(i.id))} rotulo="Aceitar" ocupado={ocupado}
            executar={(ids) => rodar(async () => {
              const escolhidos = novos.filter((i) => ids.has(String(i.id)));
              const n = await app.aceitarVarios(escolhidos);
              selNovos.limpar();
              const faltam = escolhidos.length - n;
              toast({ texto: `${aceitos(n)}${faltam ? ` · ${faltam} ficaram: toque neles para completar (ex.: a outra conta)` : ''}` });
            })} />
          {ofertaRegra && (
            <div class="cartao pergunta">
              <p>Criar regra para "<strong>{ofertaRegra.padrao}</strong>" → {ofertaRegra.categoria}{ofertaRegra.subcategoria ? ` › ${ofertaRegra.subcategoria}` : ''}?</p>
              <div class="linha-botoes">
                <button type="button" class="botao-primario" onClick={() => rodar(async () => {
                  await app.criarRegra({ padrao: ofertaRegra.padrao, categoria: ofertaRegra.categoria, subcategoria: ofertaRegra.subcategoria });
                  setOfertaRegra(null);
                }, 'Regra criada')}>Criar regra</button>
                <button type="button" class="botao-secundario" onClick={() => setOfertaRegra(null)}>Agora não</button>
              </div>
            </div>
          )}
          <ul class="lista-lancamentos">
            {novos.map((item) => <ItemNovo key={String(item.id)} item={item} ocupado={ocupado} sel={selNovos}
              categorizar={() => setCategorizando(item)}
              abrir={() => setAberto(item)}
              aceitar={(aj) => rodar(async () => {
                const l = await app.aceitarCaixa(item, aj);
                if (app.previaCaixa(item).emprestimo) setDividaDe(l);
              }, 'Lançado')}
              descartar={() => rodar(() => app.descartarCaixa(item), 'Descartado')} />)}
          </ul>
        </>
      )}

      {naoEncontrados.length > 0 && (
        <>
          <h2 class="titulo-dia">Lançados no app, mas não estão na fatura</h2>
          {naoEncontrados.map((l) => (
            <div key={l.id} class="cartao">
              <p><strong>{l.descricao || l.categoria}</strong> · {formatarBRL(l.valor)} · {ddmm(l.data_competencia)} · {conta(l.conta_id)?.nome}</p>
              <div class="linha-botoes tres">
                <button type="button" class="botao-secundario" onClick={() => manter(l)}>Manter</button>
                <button type="button" class="botao-secundario" disabled={ocupado} onClick={() => rodar(async () => {
                  await app.excluir(l);
                  toast({ texto: 'Excluído', acao: { rotulo: 'Desfazer', f: () => void app.desfazerExclusao(l) } });
                })}>Excluir</button>
                <MoverFatura l={l} />
              </div>
            </div>
          ))}
        </>
      )}

      {vencidos.length > 0 && (
        <>
          <h2 class="titulo-dia">Isso aconteceu? ({vencidos.length})</h2>
          <BarraSelecao sel={selVenc} ids={vencidos.map((l) => l.id)} rotulo="Sim para" ocupado={ocupado}
            executar={(ids) => rodar(async () => {
              const n = await app.resolverVencidos(vencidos.filter((l) => ids.has(l.id)), 'sim');
              selVenc.limpar();
              toast({ texto: `${n} lançados como realizados` });
            })} />
          {vencidos.map((l) => (
            <ItemVencido key={l.id} l={l} sel={selVenc} rodar={rodar} ajustar={() => setEditandoVencido(l)} />
          ))}
        </>
      )}

      {externos.length > 0 && (
        <>
          <h2 class="titulo-dia">Caixa de entrada ({externos.length})</h2>
          {externos.length > 1 && <SeletorOrdem ordem={ordem} mudar={setOrdem} id="ord-caixa" />}
          <BarraSelecao sel={selExt} ids={externos.map((i) => String(i.id))} rotulo="Aceitar" ocupado={ocupado}
            executar={(ids) => rodar(async () => {
              const escolhidos = externos.filter((i) => ids.has(String(i.id)));
              // Os que parecem já lançados ficam para conferir um a um (evita lançar em dobro).
              const parecidos = escolhidos.filter((i) => app.lancamentoParecido(i, null) || app.previstoSugerido(i));
              const n = await app.aceitarVarios(escolhidos.filter((i) => !parecidos.includes(i)));
              selExt.limpar();
              const outros = escolhidos.length - parecidos.length - n;
              const avisos = [
                parecidos.length ? `${parecidos.length} parecem já lançados ou previstos: confira um a um` : '',
                outros ? `${outros} sem valor ou conta: toque em Ajustar para completar` : '',
              ].filter(Boolean);
              toast({ texto: `${aceitos(n)}${avisos.length ? ` · ${avisos.join(' · ')}` : ''}` });
            })} />
          {externos.map((item) => <ItemExterno key={String(item.id)} item={item} ocupado={ocupado} rodar={rodar} sel={selExt} ajustar={() => setAberto(item)} detalhar={() => setDetalhe(item)} />)}
        </>
      )}

      {aberto && (
        <FolhaItem
          item={aberto}
          fechar={() => setAberto(null)}
          aposAceitar={(l) => {
            setAberto(null);
            if (app.previaCaixa(aberto).emprestimo || l.categoria === 'Empréstimo') setDividaDe(l);
          }}
        />
      )}
      {detalhe && (
        <FolhaDetalheCaixa
          item={detalhe}
          fechar={() => setDetalhe(null)}
          ajustar={() => { setAberto(detalhe); setDetalhe(null); }}
          rodar={rodar}
        />
      )}
      {ajustando && <FolhaSugestao item={ajustando} fechar={() => setAjustando(null)} />}
      {editandoVencido && <DetalheLancamento l={base.lancamentos.find((x) => x.id === editandoVencido.id) ?? editandoVencido} fechar={() => setEditandoVencido(null)} />}
      {dividaDe && <FormDivida emprestimo={dividaDe} fechar={() => setDividaDe(null)} />}

      {categorizando && (
        <EscolherCategoria
          categorias={base.categorias}
          tipo={app.previaCaixa(categorizando).tipo}
          fechar={() => setCategorizando(null)}
          aoEscolher={(cat, sub) => {
            const item = categorizando;
            setCategorizando(null);
            void rodar(async () => {
              await app.categorizarCaixa(item, cat, sub);
              const padrao = padraoSugerido(String(item.texto ?? ''));
              if (padrao) setOfertaRegra({ padrao, categoria: cat, subcategoria: sub, contaId: String(item.conta_id ?? '') });
            });
          }}
        />
      )}
    </section>
  );
}

function ItemNovo({ item, ocupado, sel, categorizar, aceitar, descartar, abrir }: { item: RegistroGenerico; ocupado: boolean; sel: Selecao; categorizar: () => void; aceitar: (ajustes?: Partial<PreviaCaixa>) => void; descartar: () => void; abrir: () => void }) {
  const [{ base }, app] = useApp();
  const p = app.previaCaixa(item);
  const transf = p.tipo === 'transferencia';
  const faltaOrigem = transf && !p.contaId;
  const faltaDestino = transf && !p.contaDestinoId;
  const [outra, setOutra] = useState('');
  const sinal = p.tipo === 'receita' ? '+' : p.tipo === 'despesa' ? '−' : '';
  const nome = (id: string | null) => base!.contas.find((c) => c.id === id)?.nome ?? '?';
  const ajustes: Partial<PreviaCaixa> = faltaOrigem ? { contaId: outra } : faltaDestino ? { contaDestinoId: outra } : {};
  return (
    <li class={`item-novo${sel.tem(String(item.id)) ? ' selecionado' : ''}`}>
      <label class="marcar">
        <input type="checkbox" checked={sel.tem(String(item.id))} aria-label={`Selecionar ${p.descricao}`}
          onChange={() => sel.alternar(String(item.id))} />
      </label>
      <div class="textos-linha">
        <button type="button" class="botao-texto textos-linha" onClick={abrir} aria-label={`Abrir ${String(item.texto)}`}>
          <span class="descricao-linha">{p.descricao}</span>
          <span class="detalhe-linha">{ddmm(p.data)} · {String(item.texto)}</span>
        </button>
        {transf ? (
          faltaOrigem || faltaDestino ? (
            <label class="detalhe-linha">
              Transferência {faltaOrigem ? `para ${nome(p.contaDestinoId)}, vinda de:` : `de ${nome(p.contaId)} para:`}{' '}
              <select value={outra} onChange={(e) => setOutra((e.target as HTMLSelectElement).value)}>
                <option value="">escolha</option>
                {base!.contas.filter((c) => c.ativa !== false && c.id !== (p.contaId ?? p.contaDestinoId)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
          ) : (
            <span class="detalhe-linha">Transferência: {nome(p.contaId)} → {nome(p.contaDestinoId)}</span>
          )
        ) : (
          <button type="button" class={`chip chip-pequeno${!p.categoria || p.categoria === 'Sem categoria' ? ' chip-alerta' : ''}`} onClick={categorizar}>
            {p.categoria && p.categoria !== 'Sem categoria' ? `${p.categoria}${p.subcategoria ? ` › ${p.subcategoria}` : ''}` : 'Sem categoria · escolher'}
          </button>
        )}
        {p.emprestimo && <span class="detalhe-linha">Empréstimo recebido: entra no saldo, não conta como renda.</span>}
      </div>
      <div class="acoes-novo">
        <span class={`valor-linha${p.tipo === 'receita' ? ' entrada' : ''}`}>{sinal}{formatarBRL(p.valor ?? 0)}</span>
        <div>
          <button type="button" class="botao-icone" aria-label={`Aceitar ${p.descricao}`} disabled={ocupado || ((faltaOrigem || faltaDestino) && !outra)} onClick={() => aceitar(ajustes)}>✓</button>
          <button type="button" class="botao-icone" aria-label={`Descartar ${p.descricao}`} disabled={ocupado} onClick={descartar}>✕</button>
        </div>
      </div>
    </li>
  );
}

function ItemExterno({ item, ocupado, rodar, sel, ajustar, detalhar }: { item: RegistroGenerico; ocupado: boolean; rodar: (f: () => Promise<unknown>, msg?: string) => Promise<void>; sel: Selecao; ajustar: () => void; detalhar: () => void }) {
  const [{ base }, app] = useApp();
  const p = app.previaCaixa(item);
  const [contaId, setContaId] = useState(p.contaId ?? '');
  const parecido = app.lancamentoParecido(item, contaId || null);
  const previsto = parecido ? null : app.previstoSugerido(item);
  return (
    <div class={`cartao${sel.tem(String(item.id)) ? ' selecionado' : ''}`}>
      <div class="linha-selecao">
        <CaixaSelecao sel={sel} id={String(item.id)} rotulo={String(item.texto)} />
        <button type="button" class="botao-link" onClick={ajustar}>Ajustar</button>
      </div>
      <button type="button" class="botao-detalhes" onClick={detalhar} aria-label={`Ver detalhes de ${String(item.texto)}`}>
        <strong>{String(item.texto)}</strong> <span class="discreto">({String(item.fonte || 'externo')})</span>{' '}
        <span class="ver-mais">Ver detalhes ›</span>
      </button>
      {parecido && (
        <div class="cartao pergunta">
          <p>Parece ser: <strong>{parecido.descricao || parecido.categoria}</strong> · {formatarBRL(parecido.valor)} · {ddmm(parecido.data_competencia)}, já lançado.</p>
          <div class="linha-botoes">
            <button type="button" class="botao-primario" disabled={ocupado} onClick={() => rodar(() => app.vincularCaixa(item, parecido), item.doc ? 'Comprovante ligado ao lançamento' : 'Marcado como já lançado')}>É esse</button>
            <span class="discreto">Se não for, use Aceitar abaixo.</span>
          </div>
        </div>
      )}
      {previsto && (
        <PareceSerPrevisto item={item} previsto={previsto} contaId={contaId || null} rodar={rodar} ocupado={ocupado}
          outro={p.valor && contaId ? () => rodar(() => app.aceitarCaixa(item, { contaId }), 'Lançado separado') : undefined} />
      )}
      <p class="discreto">
        Entendi: {nomeTipoPrevia(p)} · {p.valor ? formatarBRL(p.valor) : 'sem valor'} · {ddmm(p.data)} · {p.descricao}
        {p.categoria ? ` · ${p.categoria}${p.subcategoria ? ` › ${p.subcategoria}` : ''}` : ''}
      </p>
      {!p.contaId && (
        <div class="campo">
          <label for={`cx-${item.id}`}>Conta</label>
          <select id={`cx-${item.id}`} value={contaId} onChange={(e) => setContaId((e.target as HTMLSelectElement).value)}>
            <option value="">Escolha</option>
            {base!.contas.filter((c) => c.ativa !== false).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
      )}
      <div class="linha-botoes">
        {!previsto && <button type="button" class="botao-primario" disabled={ocupado || !p.valor || !contaId} onClick={() => rodar(() => app.aceitarCaixa(item, { contaId }), 'Lançado')}>Aceitar</button>}
        <button type="button" class="botao-secundario" disabled={ocupado} onClick={() => rodar(() => app.descartarCaixa(item), 'Descartado')}>Descartar</button>
      </div>
    </div>
  );
}

/** O que mudou entre o previsto e o que veio: valor, data ou os dois. */
function MudouDe({ previsto, valor, data }: { previsto: Lancamento; valor: number; data: string }) {
  if (previsto.status !== 'previsto') return null;
  const mudouValor = Math.abs(previsto.valor - valor) >= 0.005;
  if (!mudouValor && previsto.data_competencia === data) return null;
  return (
    <p class="discreto">
      {mudouValor
        ? <>O valor mudou de <strong>{formatarBRL(previsto.valor)}</strong> para <strong>{formatarBRL(valor)}</strong>.</>
        : <>O valor é o mesmo; a data mudou de {ddmm(previsto.data_competencia)} para {ddmm(data)}.</>}
    </p>
  );
}

/** "Parece ser: Luz prevista de 01/12 — o valor mudou de X para Y" (D107). */
function PareceSerPrevisto({ item, previsto, contaId, rodar, ocupado, outro, depois }: {
  item: RegistroGenerico; previsto: Lancamento; contaId: string | null; ocupado?: boolean;
  rodar: (f: () => Promise<unknown>, msg?: string) => Promise<void>; outro?: () => void; depois?: () => void;
}) {
  const [, app] = useApp();
  const p = app.previaCaixa(item);
  return (
    <div class="cartao pergunta">
      <p>Parece ser: <strong>{previsto.descricao || previsto.categoria}</strong>, prevista para {ddmm(previsto.data_competencia)}.</p>
      <MudouDe previsto={previsto} valor={p.valor ?? 0} data={p.data} />
      <div class="linha-botoes">
        <button type="button" class="botao-primario" disabled={ocupado}
          onClick={() => { void rodar(() => app.confirmarPrevisto(item, previsto, contaId), 'Lançado no lugar do previsto'); depois?.(); }}>É esse</button>
        {outro && <button type="button" class="botao-secundario" disabled={ocupado} onClick={() => { outro(); depois?.(); }}>Não, é outro</button>}
      </div>
    </div>
  );
}

function MoverFatura({ l }: { l: Lancamento }) {
  const [{ base }, app] = useApp();
  const outras = base!.faturas.filter((f) => f.cartao_id === l.conta_id && f.id !== l.fatura_id && f.status !== 'paga' && !f.excluido);
  if (!outras.length) return <button type="button" class="botao-secundario" disabled>Mover</button>;
  return (
    <label class="botao-secundario chip-select">
      Mover
      <select aria-label="Mover para outra fatura" value="" onChange={(e) => {
        const f = outras.find((x) => x.id === (e.target as HTMLSelectElement).value);
        if (f) void app.editar({ ...l, fatura_id: f.id, data_caixa: f.data_vencimento, conciliado: false });
      }}>
        <option value="">Escolha a fatura</option>
        {outras.map((f) => <option key={f.id} value={f.id}>{nomeFatura(f)}</option>)}
      </select>
    </label>
  );
}

/** Item da revisão aberto por inteiro: texto completo do banco e campos para ajustar antes de aceitar. */
function FolhaItem({ item, fechar, aposAceitar }: { item: RegistroGenerico; fechar: () => void; aposAceitar: (l: Lancamento) => void }) {
  const [{ base, hoje }, app] = useApp();
  const toast = useToast();
  const p = app.previaCaixa(item);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const [descricao, setDescricao] = useState(p.descricao);
  const [cat, setCat] = useState<{ categoria: string | null; subcategoria: string | null }>({ categoria: p.categoria, subcategoria: p.subcategoria });
  const [quem, setQuem] = useState(p.quem);
  const externo = item.fonte !== 'importacao';
  const [tipo, setTipo] = useState(p.tipo);
  const [valorTexto, setValorTexto] = useState(p.valor ? String(p.valor).replace('.', ',') : '');
  const [data, setData] = useState(p.data);
  const [contaId, setContaId] = useState(p.contaId ?? '');
  const [destinoId, setDestinoId] = useState(p.contaDestinoId ?? '');
  const [escolhendo, setEscolhendo] = useState(false);
  const [regra, setRegra] = useState(false);
  const [erro, setErro] = useState('');
  const transf = tipo === 'transferencia';
  const contas = base!.contas.filter((c) => c.ativa !== false);
  const nomeTipo = externo ? 'Ajustar e lançar' : transf ? 'Transferência' : p.emprestimo ? 'Empréstimo recebido' : tipo === 'receita' ? 'Entrada' : 'Gasto';
  const valorNum = Number(valorTexto.replace(/\./g, '').replace(',', '.'));
  const parecido = externo ? app.lancamentoParecido(item, contaId || null) : null;
  const previsto = externo && !parecido ? app.previstoSugerido(item) : null;

  async function aceitar() {
    try {
      if (regra && cat.categoria) {
        const padrao = padraoSugerido(String(item.texto ?? ''));
        if (padrao) await app.criarRegra({ padrao, descricao, categoria: cat.categoria, subcategoria: cat.subcategoria });
      }
      if (externo && !(valorNum > 0)) throw new Error('Informe o valor.');
      const l = await app.aceitarCaixa(item, {
        descricao, quem, categoria: cat.categoria, subcategoria: cat.subcategoria,
        ...(externo ? { tipo, valor: valorNum, data } : {}),
        ...(transf ? { contaId: contaId || null, contaDestinoId: destinoId || null } : contaId ? { contaId } : {}),
      });
      toast({ texto: 'Lançado' });
      aposAceitar(l);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui lançar.');
    }
  }

  return (
    <Folha titulo={nomeTipo} fechar={fechar}>
      <div class="cartao">
        <p class="discreto">{externo ? `Como chegou (${String(item.fonte || 'externo')})` : 'Como veio do banco'}</p>
        <p><strong>{String(item.texto)}</strong></p>
        {!externo && <p>{formatarBRL(p.valor ?? 0)} · {ddmm(p.data)}</p>}
      </div>
      {parecido && (
        <div class="cartao pergunta">
          <p>Parece ser: <strong>{parecido.descricao || parecido.categoria}</strong> · {formatarBRL(parecido.valor)} · {ddmm(parecido.data_competencia)}, já lançado.</p>
          <button type="button" class="botao-primario" onClick={async () => {
            await app.vincularCaixa(item, parecido);
            toast({ texto: item.doc ? 'Comprovante ligado ao lançamento' : 'Marcado como já lançado' });
            fechar();
          }}>É esse (não lançar de novo)</button>
        </div>
      )}
      {previsto && (
        <PareceSerPrevisto item={item} previsto={previsto} contaId={contaId || null}
          rodar={async (f, msg) => {
            try {
              await f();
              toast({ texto: msg ?? 'Lançado' });
              fechar();
            } catch (e) {
              setErro(e instanceof Error ? e.message : 'Não consegui lançar.');
            }
          }} />
      )}
      {externo && (
        <>
          <div class="segmentos" role="tablist" aria-label="Tipo">
            {(['despesa', 'receita', 'transferencia'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tipo === t} class={tipo === t ? 'ativo' : ''}
                onClick={() => { setTipo(t); if (t !== tipo) setCat({ categoria: null, subcategoria: null }); }}>
                {t === 'despesa' ? 'Gasto' : t === 'receita' ? 'Entrada' : 'Transferência'}
              </button>
            ))}
          </div>
          <div class="linha-botoes">
            <div class="campo">
              <label for="fi-valor">Valor (R$)</label>
              <input id="fi-valor" type="text" inputMode="decimal" value={valorTexto} onInput={(e) => setValorTexto((e.target as HTMLInputElement).value)} />
            </div>
            <div class="campo">
              <label for="fi-data">Data</label>
              <input id="fi-data" type="date" value={data} onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setData(v); }} />
            </div>
          </div>
        </>
      )}
      <div class="campo">
        <label for="fi-desc">Descrição no app</label>
        <input id="fi-desc" type="text" value={descricao} onInput={(e) => setDescricao((e.target as HTMLInputElement).value)} />
      </div>
      {transf ? (
        <div class="linha-botoes">
          <div class="campo">
            <label for="fi-de">Sai de</label>
            <select id="fi-de" value={contaId} onChange={(e) => setContaId((e.target as HTMLSelectElement).value)}>
              <option value="">Escolha</option>
              {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div class="campo">
            <label for="fi-para">Vai para</label>
            <select id="fi-para" value={destinoId} onChange={(e) => setDestinoId((e.target as HTMLSelectElement).value)}>
              <option value="">Escolha</option>
              {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
        </div>
      ) : (
        <>
          <div class="campo">
            <span class="rotulo">Categoria</span>
            <button type="button" class="botao-campo" onClick={() => setEscolhendo(true)}>
              {cat.categoria ? `${cat.categoria}${cat.subcategoria ? ` › ${cat.subcategoria}` : ''}` : 'Escolher'}
            </button>
          </div>
          <label class="caixa">
            <input type="checkbox" checked={regra} onChange={(e) => setRegra((e.target as HTMLInputElement).checked)} />
            Lembrar para "{padraoSugerido(String(item.texto ?? ''))}" (cria uma regra)
          </label>
          <div class="campo">
            <label for="fi-conta">Conta</label>
            <select id="fi-conta" value={contaId} onChange={(e) => setContaId((e.target as HTMLSelectElement).value)}>
              {!contaId && <option value="">Escolha</option>}
              {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
        </>
      )}
      <div class="campo">
        <label for="fi-quem">Quem</label>
        <select id="fi-quem" value={quem} onChange={(e) => setQuem((e.target as HTMLSelectElement).value as typeof quem)}>
          <option value="pessoa1">{pessoas.pessoa1}</option>
          <option value="pessoa2">{pessoas.pessoa2}</option>
          <option value="casal">Casal</option>
        </select>
      </div>
      {p.emprestimo && <p class="discreto">Empréstimo: entra no saldo, não conta como renda. Depois de lançar, o app pergunta as parcelas.</p>}
      {erro && <p class="erro-campo" role="alert">{erro}</p>}
      <button type="button" class="botao-primario" onClick={aceitar}>Lançar</button>
      <button type="button" class="botao-secundario" onClick={async () => { await app.descartarCaixa(item); toast({ texto: 'Descartado' }); fechar(); }}>Descartar</button>
      {escolhendo && (
        <EscolherCategoria categorias={base!.categorias} tipo={tipo} fechar={() => setEscolhendo(false)}
          aoEscolher={(c, sub) => { setCat({ categoria: c, subcategoria: sub }); setRegra(true); setEscolhendo(false); }} />
      )}
    </Folha>
  );
}

interface Selecao {
  ids: Set<string>;
  tem: (id: string) => boolean;
  alternar: (id: string) => void;
  definir: (ids: string[]) => void;
  limpar: () => void;
}

/** Seleção de vários itens para confirmar de uma vez. */
function useSelecao(): Selecao {
  const [ids, setIds] = useState<Set<string>>(new Set());
  return {
    ids,
    tem: (id) => ids.has(id),
    alternar: (id) => {
      const n = new Set(ids);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      setIds(n);
    },
    definir: (lista) => setIds(new Set(lista)),
    limpar: () => setIds(new Set()),
  };
}

function CaixaSelecao({ sel, id, rotulo }: { sel: Selecao; id: string; rotulo: string }) {
  return (
    <label class="caixa">
      <input type="checkbox" checked={sel.tem(id)} onChange={() => sel.alternar(id)} aria-label={`Selecionar ${rotulo}`} />
      Selecionar
    </label>
  );
}

/** "Selecionar todos" e o botão que age sobre os marcados. Só considera ids ainda na lista. */
function BarraSelecao({ sel, ids, rotulo, ocupado, executar }: { sel: Selecao; ids: string[]; rotulo: string; ocupado: boolean; executar: (ids: Set<string>) => void }) {
  if (ids.length < 2) return null;
  const marcados = new Set(ids.filter((id) => sel.tem(id)));
  const todos = marcados.size === ids.length;
  return (
    <div class="barra-selecao">
      <button type="button" class="botao-link" onClick={() => (todos ? sel.limpar() : sel.definir(ids))}>
        {todos ? 'Desmarcar todos' : 'Selecionar todos'}
      </button>
      <button type="button" class="botao-primario" disabled={ocupado || marcados.size === 0} onClick={() => executar(marcados)}>
        {rotulo} {marcados.size ? `selecionados (${marcados.size})` : 'selecionados'}
      </button>
    </div>
  );
}

/** "Ajustar" numa sugestão: confirma que é o mesmo lançamento, mudando nome, categoria, pessoa ou observação. */
function FolhaSugestao({ item, fechar }: { item: RegistroGenerico; fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const toast = useToast();
  const c = base!.lancamentos.find((l) => l.id === item.lancamento_id);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const [descricao, setDescricao] = useState(c?.descricao ?? '');
  const [cat, setCat] = useState<{ categoria: string | null; subcategoria: string | null }>({ categoria: c?.categoria ?? null, subcategoria: c?.subcategoria ?? null });
  const [quem, setQuem] = useState(c?.quem ?? 'casal');
  const [obs, setObs] = useState(c?.observacao ?? '');
  const [escolhendo, setEscolhendo] = useState(false);
  const [erro, setErro] = useState('');
  if (!c) return null;
  const transf = c.tipo === 'transferencia';
  const conta = base!.contas.find((x) => x.id === c.conta_id);

  async function confirmar() {
    try {
      await app.confirmarSugestao(item, {
        descricao, quem, observacao: obs,
        ...(transf ? {} : { categoria: cat.categoria, subcategoria: cat.subcategoria }),
      });
      toast({ texto: 'Conciliado com os ajustes' });
      fechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui confirmar.');
    }
  }

  return (
    <Folha titulo="Ajustar e confirmar" fechar={fechar}>
      <div class="cartao">
        <p class="discreto">Como veio do banco</p>
        <p><strong>{String(item.texto)}</strong></p>
        <p>{formatarBRL(Number(item.valor))} · {ddmm(String(item.data))}</p>
      </div>
      <div class="cartao">
        <p class="discreto">Lançamento no app que parece ser este</p>
        <p><strong>{c.descricao || c.categoria}</strong> · {formatarBRL(c.valor)} · {ddmm(c.data_competencia)} · {conta?.nome}</p>
        <p class="discreto">Ao confirmar, valor e data ficam como no banco.</p>
      </div>
      <div class="campo">
        <label for="fs-desc">Descrição no app</label>
        <input id="fs-desc" type="text" value={descricao} onInput={(e) => setDescricao((e.target as HTMLInputElement).value)} />
      </div>
      {!transf && (
        <div class="campo">
          <span class="rotulo">Categoria</span>
          <button type="button" class="botao-campo" onClick={() => setEscolhendo(true)}>
            {cat.categoria ? `${cat.categoria}${cat.subcategoria ? ` › ${cat.subcategoria}` : ''}` : 'Escolher'}
          </button>
        </div>
      )}
      <div class="campo">
        <label for="fs-quem">Quem</label>
        <select id="fs-quem" value={quem} onChange={(e) => setQuem((e.target as HTMLSelectElement).value as typeof quem)}>
          <option value="pessoa1">{pessoas.pessoa1}</option>
          <option value="pessoa2">{pessoas.pessoa2}</option>
          <option value="casal">Casal</option>
        </select>
      </div>
      <div class="campo">
        <label for="fs-obs">Observação</label>
        <input id="fs-obs" type="text" value={obs ?? ''} onInput={(e) => setObs((e.target as HTMLInputElement).value)} />
      </div>
      {erro && <p class="erro-campo" role="alert">{erro}</p>}
      <button type="button" class="botao-primario" onClick={confirmar}>Confirmar</button>
      <button type="button" class="botao-secundario" onClick={async () => { await app.rejeitarSugestao(item); toast({ texto: 'Vai para "Novos" como lançamento separado' }); fechar(); }}>
        Não é este lançamento
      </button>
      {escolhendo && (
        <EscolherCategoria categorias={base!.categorias} tipo={c.tipo === 'receita' ? 'receita' : 'despesa'} fechar={() => setEscolhendo(false)}
          aoEscolher={(cc, sub) => { setCat({ categoria: cc, subcategoria: sub }); setEscolhendo(false); }} />
      )}
    </Folha>
  );
}

const aceitos = (n: number) => (n === 1 ? '1 lançamento aceito' : `${n} lançamentos aceitos`);

function nomeTipoPrevia(p: PreviaCaixa): string {
  if (p.emprestimo) return 'Empréstimo recebido';
  return p.tipo === 'receita' ? 'Entrada' : p.tipo === 'transferencia' ? 'Transferência' : p.tipo === 'ajuste' ? 'Ajuste' : 'Gasto';
}

/** Escolha da ordem da lista: pela data do lançamento ou pela descrição. */
function SeletorOrdem({ ordem, mudar, id }: { ordem: OrdemCaixa; mudar: (o: OrdemCaixa) => void; id: string }) {
  return (
    <div class="ordenar">
      <label for={id} class="discreto">Ordenar por</label>
      <select id={id} value={ordem} onChange={(e) => mudar((e.target as HTMLSelectElement).value as OrdemCaixa)}>
        {ORDENS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </div>
  );
}

function quandoChegou(v: unknown): string {
  const t = String(v ?? '');
  const d = new Date(t);
  if (!t || Number.isNaN(d.getTime())) return t || '—';
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Detalhes de um item da caixa de entrada (pedido do usuário, 04/12/2026):
 * o que o app entendeu (tipo, valor, data, contas de saída e entrada,
 * categoria, quem) e como o item chegou, antes de aceitar, ajustar ou descartar.
 */
function FolhaDetalheCaixa({ item, fechar, ajustar, rodar }: { item: RegistroGenerico; fechar: () => void; ajustar: () => void; rodar: (f: () => Promise<unknown>, msg?: string) => Promise<void> }) {
  const [{ base, hoje }, app] = useApp();
  const p = app.previaCaixa(item);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const nome = (id: string | null) => (id ? base!.contas.find((c) => c.id === id)?.nome ?? id : null);
  const falta = <span class="atencao-texto">falta escolher</span>;
  const transf = p.tipo === 'transferencia';
  const parecido = app.lancamentoParecido(item, p.contaId);
  const previsto = parecido ? null : app.previstoSugerido(item);
  const doc = String(item.doc ?? '');
  const docSeguro = /^https:\/\//i.test(doc);
  const original = String(item.descricao_original ?? '');
  const podeAceitar = Boolean(p.valor) && Boolean(p.contaId) && (!transf || Boolean(p.contaDestinoId));
  const linhas: Array<[string, preact.ComponentChildren]> = [
    ['Tipo', nomeTipoPrevia(p)],
    ['Valor', p.valor ? formatarBRL(p.valor) : <span class="atencao-texto">sem valor</span>],
    ['Data do lançamento', ddmm(p.data) + '/' + p.data.slice(0, 4)],
    ['Descrição no app', p.descricao || '—'],
  ];
  if (transf) {
    linhas.push(['Sai de', nome(p.contaId) ?? falta], ['Vai para', nome(p.contaDestinoId) ?? falta]);
  } else {
    linhas.push(
      [p.tipo === 'receita' ? 'Entra em' : 'Sai de', nome(p.contaId) ?? falta],
      ['Categoria', p.categoria ? `${p.categoria}${p.subcategoria ? ` › ${p.subcategoria}` : ''}` : '—'],
    );
  }
  linhas.push(['Quem', p.quem === 'casal' ? 'Casal' : pessoas[p.quem]]);
  if (p.regraId) linhas.push(['Categoria veio de', 'uma regra (de-para)']);
  linhas.push(['Fonte', String(item.fonte || 'externo')], ['Chegou em', quandoChegou(item.recebido_em)]);
  if (original && original !== String(item.texto)) linhas.push(['Texto original', original]);

  return (
    <Folha titulo="Detalhes do item" fechar={fechar}>
      <div class="cartao">
        <p class="discreto">Como chegou</p>
        <p><strong>{String(item.texto)}</strong></p>
      </div>
      <dl class="lista-detalhes">
        {linhas.map(([r, v]) => [<dt key={`t-${r}`}>{r}</dt>, <dd key={`d-${r}`}>{v}</dd>])}
        {doc && (
          [<dt key="t-doc">Comprovante</dt>,
          <dd key="d-doc">{docSeguro ? <a href={doc} target="_blank" rel="noopener noreferrer">Abrir no Drive</a> : doc}</dd>]
        )}
      </dl>
      {p.emprestimo && <p class="discreto">Empréstimo: entra no saldo, não conta como renda. Depois de lançar, o app pergunta as parcelas.</p>}
      {parecido && (
        <div class="cartao pergunta">
          <p>Parece ser: <strong>{parecido.descricao || parecido.categoria}</strong> · {formatarBRL(parecido.valor)} · {ddmm(parecido.data_competencia)}, já lançado.</p>
          <button type="button" class="botao-primario" onClick={() => { void rodar(() => app.vincularCaixa(item, parecido), item.doc ? 'Comprovante ligado ao lançamento' : 'Marcado como já lançado'); fechar(); }}>É esse (não lançar de novo)</button>
        </div>
      )}
      {previsto && <PareceSerPrevisto item={item} previsto={previsto} contaId={p.contaId} rodar={rodar} depois={fechar} />}
      {!podeAceitar && <p class="discreto">Para lançar, complete o que falta em Ajustar.</p>}
      <button type="button" class={previsto ? 'botao-secundario' : 'botao-primario'} disabled={!podeAceitar} onClick={() => { void rodar(() => app.aceitarCaixa(item, {}), 'Lançado'); fechar(); }}>{previsto ? 'Não é esse: lançar separado' : 'Aceitar como está'}</button>
      <button type="button" class="botao-secundario" onClick={ajustar}>Ajustar antes de lançar</button>
      <button type="button" class="botao-secundario" onClick={() => { void rodar(() => app.descartarCaixa(item), 'Descartado'); fechar(); }}>Descartar</button>
    </Folha>
  );
}

/**
 * "Isso aconteceu?" de um previsto. Parcela de compra parcelada mostra qual é
 * (n de N), em que fatura cai e quais parcelas a fatura já confirmou (D98).
 */
function ItemVencido({ l, sel, rodar, ajustar }: { l: Lancamento; sel: Selecao; rodar: (f: () => Promise<unknown>, msg?: string) => Promise<void>; ajustar: () => void }) {
  const [{ base }, app] = useApp();
  const conta = base!.contas.find((c) => c.id === l.conta_id)?.nome ?? '';
  const parc = resumoParcela(l, base!.lancamentos, base!.faturas, base!.parcelamentos);
  const dataCompleta = (d: string) => d.split('-').reverse().join('/');
  return (
    <div class={`cartao${sel.tem(l.id) ? ' selecionado' : ''}`}>
      <div class="linha-selecao">
        <CaixaSelecao sel={sel} id={l.id} rotulo={l.descricao || l.categoria || 'previsto'} />
        <button type="button" class="botao-link" onClick={ajustar}>Ajustar</button>
      </div>
      {parc ? (
        <>
          <p><strong>{parc.descricao}</strong> · {formatarBRL(l.valor)}</p>
          <p><span class="selo">Parcela {parc.num} de {parc.total}</span></p>
          <ul class="lista-conta">
            <li><span>Fatura</span><span>{parc.fatura ? `vence ${dataCompleta(parc.fatura.data_vencimento)}` : 'sem fatura'}</span></li>
            <li><span>Cartão</span><span>{conta}</span></li>
            <li><span>Data da compra</span><span>{dataCompleta(l.data_competencia)}</span></li>
            <li><span>Compra inteira</span><span>{parc.total}× · {formatarBRL(parc.valorTotal)}</span></li>
            <li><span>Já confirmadas pela fatura</span><span>{parc.confirmadas.length ? parc.confirmadas.map((n) => `${n}/${parc.total}`).join(', ') : 'nenhuma'}</span></li>
          </ul>
          <p class="discreto">A fatura que vence {parc.fatura ? dataCompleta(parc.fatura.data_vencimento) : '—'} ainda não foi importada (ou esta parcela não bateu com ela). Importando a fatura, a parcela é confirmada sozinha.</p>
          <div class="linha-botoes">
            <button type="button" class="botao-primario" onClick={() => rodar(() => app.resolverVencido(l, 'sim'), 'Parcela confirmada')}>Veio na fatura</button>
            <button type="button" class="botao-secundario" onClick={() => rodar(() => app.resolverVencido(l, 'nao'), 'Marcada como não veio')}>Não veio</button>
          </div>
        </>
      ) : (
        <>
          <p><strong>{l.descricao || l.categoria}</strong> · {formatarBRL(l.valor)}</p>
          <p class="discreto">
            {l.fatura_id && eAvulsaPrevista(l)
              ? `Compra de ${ddmm(l.data_competencia)} no ${conta} que não apareceu em duas faturas. Foi cancelada?`
              : `Previsto para ${ddmm(dataDoPrevisto(l))} · ${conta}`}
          </p>
          <div class="linha-botoes tres">
            <button type="button" class="botao-primario" onClick={() => rodar(() => app.resolverVencido(l, 'sim'), 'Lançado como realizado')}>Sim</button>
            <button type="button" class="botao-secundario" onClick={() => rodar(() => app.resolverVencido(l, 'nao'), 'Marcado como não aconteceu')}>Não</button>
            <button type="button" class="botao-secundario" onClick={() => rodar(() => app.resolverVencido(l, 'adiar'), 'Adiado')}>Adiar</button>
          </div>
        </>
      )}
    </div>
  );
}
