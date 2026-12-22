import { useState } from 'preact/hooks';
import { nomeMesCurto, nomeMesLongo, partesData } from '../domain/dates';
import type { FiltroExtrato } from '../domain/filtros';
import { fotografiaDoMes, type Bloco } from '../domain/fotografia';
import { itensDaNatureza, mesesAntes, parcelamentosAtivos, rankingCategorias, tabulacaoDividas, type ItemNatureza } from '../domain/fotografiaDetalhe';
import { formatarBRL } from '../domain/money';
import { lerPessoas } from '../domain/parametros';
import type { Natureza, Pessoa } from '../domain/types';
import { FormDivida } from './Divida';
import { useApp } from './useApp';

type AbaFoto = 'mes' | 'categorias' | 'dividas' | 'parcelas';
const ABAS: Array<[AbaFoto, string]> = [['mes', 'Mês'], ['categorias', 'Categorias'], ['dividas', 'Dívidas'], ['parcelas', 'Parcelas']];
const maiuscula = (t: string) => t.replace(/^./, (x) => x.toUpperCase());
const nomeMes = (aaaamm: string) => {
  const { ano, mes } = partesData(`${aaaamm}-01`);
  return `${maiuscula(nomeMesLongo(mes))} ${ano}`;
};

/** Fotografia do mês (SPEC 10.5): Mês · Categorias · Dívidas · Parcelas. */
export function TelaFotografia({ abrirExtrato }: { abrirExtrato: (f: FiltroExtrato) => void }) {
  const [{ base, hoje }] = useApp();
  const [aba, setAba] = useState<AbaFoto>('mes');
  const [mes, setMes] = useState(hoje.slice(0, 7));
  if (!base) return <p class="discreto">Carregando…</p>;

  const comMes = aba === 'mes' || aba === 'categorias';
  return (
    <section>
      <h1 class="titulo-tela">Fotografia</h1>
      <div class="segmentos segmentos-4" role="tablist" aria-label="Partes da fotografia">
        {ABAS.map(([a, t]) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} class={aba === a ? 'ativo' : ''} onClick={() => setAba(a)}>{t}</button>
        ))}
      </div>
      {comMes && (
        <div class="seletor-mes">
          <button type="button" class="botao-icone" aria-label="Mês anterior" onClick={() => setMes(mesesAntes(mes, 1))}>‹</button>
          <span>{nomeMes(mes)}</span>
          <button type="button" class="botao-icone" aria-label="Próximo mês" onClick={() => setMes(mesesAntes(mes, -1))}>›</button>
        </div>
      )}
      {aba === 'mes' && <AbaMes mes={mes} abrirExtrato={abrirExtrato} />}
      {aba === 'categorias' && <AbaCategorias mes={mes} abrirExtrato={abrirExtrato} />}
      {aba === 'dividas' && <AbaDividas />}
      {aba === 'parcelas' && <AbaParcelas />}
    </section>
  );
}

// ---------- Mês ----------

function AbaMes({ mes, abrirExtrato }: { mes: string; abrirExtrato: (f: FiltroExtrato) => void }) {
  const [{ base }] = useApp();
  const foto = fotografiaDoMes({ mes, lancamentos: base!.lancamentos, recorrencias: base!.recorrencias, parametros: base!.parametros });
  const s = foto.sugerida;
  const fixas = itensDaNatureza(base!.lancamentos, mes, 'fixa');
  const sonhos = itensDaNatureza(base!.lancamentos, mes, 'sonho');
  const abrir = (natureza: Natureza | '', tipo: FiltroExtrato['tipo'] = 'despesa') => abrirExtrato({ mes, natureza, tipo, soAnalise: true });
  const v = foto.variavel;
  // Projeção pela semanada quando o gasto real ainda é menor (SPEC 9.2).
  const pelaSemanada = v.pelaSemanada > 0 && v.pelaSemanada >= v.projecao && v.projecao > v.realizado + 0.001;

  return (
    <>
      <div class="cartao">
        <p><strong>Fotografia {foto.completude.pct}% pronta</strong></p>
        <div class="barra" role="progressbar" aria-label="Quanto da fotografia está preenchido" aria-valuemin={0} aria-valuemax={100} aria-valuenow={foto.completude.pct}>
          <div class="barra-preenchida" style={{ width: `${foto.completude.pct}%` }} />
        </div>
        {foto.completude.faltam.length > 0 && <p class="discreto">Faltam: {foto.completude.faltam.join(', ')}.</p>}
      </div>

      <div class={`cartao${foto.resultado < 0 ? ' atencao' : ''}`}>
        <h2 class="titulo-cartao">Como o mês se divide</h2>
        <p class="discreto">Toque numa linha para ver os lançamentos.</p>
        <ul class="lista-blocos">
          <LinhaBloco nome="Entradas" b={foto.entradas} abrir={() => abrir('', 'receita')} />
          <LinhaBloco nome="− Fixas" b={foto.fixa} abrir={() => abrir('fixa')} />
          <LinhaBloco nome="− Variáveis" b={v} valor={v.projecao} abrir={() => abrir('variavel')}
            nota={pelaSemanada ? `pela semanada: ${formatarBRL(foto.semanada)} × ${foto.semanas} semanas` : undefined} />
          <LinhaBloco nome="− Sazonais" b={foto.sazonal} valor={foto.sazonal.noMes + foto.sazonal.provisao} abrir={() => abrir('sazonal')}
            nota={`no mês ${formatarBRL(foto.sazonal.noMes)} · provisão ${formatarBRL(foto.sazonal.provisao)}`} />
          <LinhaBloco nome="− Dívidas/parcelas" b={foto.divida} abrir={() => abrir('divida')} />
          <LinhaBloco nome="− Sonhos/projetos" b={foto.sonho} abrir={() => abrir('sonho')} />
          <li class="linha-bloco-fixa"><span>− Margem ({foto.margemPct}%)</span><span>{formatarBRL(foto.margem)}</span></li>
          <li class="linha-bloco-fixa total"><span>Resultado projetado</span><span>{formatarBRL(foto.resultado)}</span></li>
        </ul>
        <p class="discreto">
          {foto.resultado < 0
            ? `${maiuscula(nomeMesLongo(partesData(`${mes}-01`).mes))} deve fechar em ${formatarBRL(foto.resultado)}. As linhas acima mostram onde está cada parte.`
            : 'Realizado = já aconteceu. Falta = agendado ou previsto.'}
        </p>
      </div>

      <details class="cartao cartao-sugerida">
        <summary>
          <span><strong>Semanada sugerida: {formatarBRL(s.valor, { semCentavos: true })}</strong> por semana</span>
          <span class="discreto">{foto.modoSemanada === 'sugerida' ? 'Em uso na tela Semana' : `Em uso: ${formatarBRL(foto.semanada, { semCentavos: true })} (definida à mão)`}</span>
        </summary>
        <ul class="lista-conta">
          <li><span>Entradas do mês</span><span>{formatarBRL(s.entradas)}</span></li>
          <li><span>÷ (1 + margem de {s.margemPct}%)</span><span>{formatarBRL(s.entradas / (1 + s.margemPct / 100))}</span></li>
          <li><span>− Compromissos (fixas, dívidas, sazonais e sonhos)</span><span>{formatarBRL(s.compromissos)}</span></li>
          <li class="total"><span>Sobra para o dia a dia no mês</span><span>{formatarBRL(s.variaveisDoMes)}</span></li>
          <li><span>÷ {s.semanas} semanas, para baixo em múltiplos de R$ 10</span><span>{formatarBRL(s.valor)}</span></li>
        </ul>
        {s.variaveisDoMes <= 0 && <p class="alerta-ambar">Os compromissos do mês já passam das entradas.</p>}
        <p class="discreto">Para a tela Semana usar este valor: na planilha, aba Parametros, chave semanada.modo = sugerida (a opção chega em Ajustes no M7).</p>
      </details>

      <div class="cartao">
        <h2 class="titulo-cartao">Fixas por item</h2>
        <ListaItens itens={fixas} vazio="Nenhuma conta fixa neste mês." />
      </div>

      <div class="cartao">
        <h2 class="titulo-cartao">Projetos e sonhos</h2>
        <ListaItens itens={sonhos} vazio="Nenhum gasto de projeto ou sonho neste mês." />
      </div>
    </>
  );
}

function LinhaBloco({ nome, b, valor, nota, abrir }: { nome: string; b: Bloco; valor?: number; nota?: string; abrir: () => void }) {
  return (
    <li>
      <button type="button" class="linha-bloco" onClick={abrir}>
        <span class="linha-bloco-topo"><span>{nome}</span><span>{formatarBRL(valor ?? b.total)}</span></span>
        <span class="detalhe-linha">
          realizado {formatarBRL(b.realizado)} · falta {formatarBRL(b.falta)}{nota ? ` · ${nota}` : ''}
        </span>
      </button>
    </li>
  );
}

function ListaItens({ itens, vazio }: { itens: ItemNatureza[]; vazio: string }) {
  if (!itens.length) return <p class="discreto">{vazio}</p>;
  const max = Math.max(...itens.map((i) => i.total));
  return (
    <ul class="lista-barras">
      {itens.map((i) => (
        <li key={i.nome}>
          <span class="linha-bloco-topo"><span>{i.nome}</span><span>{formatarBRL(i.total)}</span></span>
          <div class="barra barra-fina" aria-hidden="true">
            <div class="barra-preenchida" style={{ width: `${max ? (i.total / max) * 100 : 0}%` }} />
          </div>
          <span class="detalhe-linha">{i.falta > 0 ? `realizado ${formatarBRL(i.realizado)} · falta ${formatarBRL(i.falta)}` : 'realizado'}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Categorias ----------

function AbaCategorias({ mes, abrirExtrato }: { mes: string; abrirExtrato: (f: FiltroExtrato) => void }) {
  const [{ base, hoje }] = useApp();
  const [quem, setQuem] = useState<Pessoa | ''>('');
  const pessoas = lerPessoas(base!.parametros, hoje);
  const r = rankingCategorias(base!.lancamentos, mes, quem);
  const max = Math.max(0, ...r.linhas.map((l) => l.total));
  const opcoes: Array<[Pessoa | '', string]> = [['', 'Todos'], ['pessoa1', pessoas.pessoa1], ['pessoa2', pessoas.pessoa2], ['casal', 'Casal']];
  const tot = r.porPessoa.pessoa1 + r.porPessoa.pessoa2 + r.porPessoa.casal;
  const pct = (v: number) => `${tot ? (v / tot) * 100 : 0}%`;

  return (
    <>
      <div class="chips chips-pessoa" role="group" aria-label="Pessoa">
        {opcoes.map(([v, t]) => (
          <button key={v || 'todos'} type="button" class={`chip${quem === v ? ' chip-ativo' : ''}`} aria-pressed={quem === v} onClick={() => setQuem(v)}>{t}</button>
        ))}
      </div>

      <div class="cartao">
        <p><strong>Gastos do mês: {formatarBRL(r.total)}</strong></p>
        {!quem && tot > 0 && (
          <>
            <div class="barra-dividida" aria-hidden="true">
              <span class="fatia fatia-pessoa1" style={{ width: pct(r.porPessoa.pessoa1) }} />
              <span class="fatia fatia-pessoa2" style={{ width: pct(r.porPessoa.pessoa2) }} />
              <span class="fatia fatia-casal" style={{ width: pct(r.porPessoa.casal) }} />
            </div>
            <p class="legenda-fatura">
              <span><span class="bolinha fatia-pessoa1" />{pessoas.pessoa1} {formatarBRL(r.porPessoa.pessoa1)}</span>
              <span><span class="bolinha fatia-pessoa2" />{pessoas.pessoa2} {formatarBRL(r.porPessoa.pessoa2)}</span>
              <span><span class="bolinha fatia-casal" />Casal {formatarBRL(r.porPessoa.casal)}</span>
            </p>
          </>
        )}
        <p class="discreto">
          {r.mesesComparados
            ? `Comparação: média ${r.mesesComparados === 1 ? 'do mês anterior' : `dos ${r.mesesComparados} meses anteriores`} com gastos lançados.`
            : 'Ainda não há meses anteriores para comparar.'}{' '}
          Inclui previstos e agendados do mês.
        </p>
      </div>

      {r.linhas.length === 0 ? (
        <div class="cartao"><p class="discreto">Nenhum gasto neste mês{quem ? ' para essa pessoa' : ''}.</p></div>
      ) : (
        <div class="cartao">
          <ul class="lista-barras">
            {r.linhas.map((l) => {
              const dif = l.media3 !== null && l.media3 > 0 ? Math.round(((l.total - l.media3) / l.media3) * 100) : null;
              return (
                <li key={l.categoria}>
                  <button type="button" class="linha-bloco" onClick={() => abrirExtrato({ mes, categoria: l.categoria, quem, tipo: 'despesa', soAnalise: true })}>
                    <span class="linha-bloco-topo"><span>{l.categoria}</span><span>{formatarBRL(l.total)}</span></span>
                    <span class="barra barra-fina" aria-hidden="true">
                      <span class="barra-preenchida" style={{ width: `${max ? (l.total / max) * 100 : 0}%`, display: 'block' }} />
                    </span>
                    <span class="detalhe-linha">
                      {l.media3 === null
                        ? 'sem comparação'
                        : l.media3 === 0
                          ? 'não apareceu nos meses anteriores'
                          : `média ${formatarBRL(l.media3)}${dif === null ? '' : dif === 0 ? ' · igual' : ` · ${dif > 0 ? '+' : '−'}${Math.abs(dif)}%`}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

// ---------- Dívidas ----------

const NOME_TIPO_DIVIDA: Record<string, string> = {
  emprestimo_pessoal: 'Empréstimo pessoal', consignado: 'Consignado', familiar: 'Familiar', cartao: 'Cartão', outro: 'Outro',
};

function AbaDividas() {
  const [{ base }] = useApp();
  const [nova, setNova] = useState(false);
  const t = tabulacaoDividas(base!.dividas);
  const valor = (v: number | null) => (v === null ? '—' : formatarBRL(v));
  return (
    <>
      <div class="cartao">
        <ul class="lista-conta">
          <li><span>Parcelas por mês</span><span>{formatarBRL(t.parcelasMensais)}</span></li>
          <li><span>Para quitar (onde informado)</span><span>{formatarBRL(t.paraQuitar)}</span></li>
        </ul>
        <p class="discreto">Só os dados de cada dívida, para vocês decidirem com calma.</p>
      </div>
      {t.linhas.length === 0 && <div class="cartao"><p class="discreto">Nenhuma dívida cadastrada.</p></div>}
      {t.linhas.map((d) => (
        <div key={d.id} class={`cartao${d.quitada ? ' quitada' : ''}`}>
          <p class="linha-bloco-topo">
            <strong>{d.credor}</strong>
            <span class={`selo${d.controlada ? '' : ' selo-atencao'}`}>{d.quitada ? 'quitada' : d.controlada ? 'controlada' : 'descontrolada'}</span>
          </p>
          <p class="discreto">{NOME_TIPO_DIVIDA[d.tipo] ?? d.tipo}{d.descontadaEmFolha ? ' · descontada no salário (não sai da conta)' : ''}</p>
          <ul class="lista-conta">
            <li><span>Juros ao mês</span><span>{d.jurosMesPct === null ? '—' : `${String(d.jurosMesPct).replace('.', ',')}%`}</span></li>
            <li><span>Valor para quitar</span><span>{valor(d.valorParaQuitar)}</span></li>
            <li><span>Total parcelado</span><span>{valor(d.totalParcelado)}</span></li>
            <li><span>Parcelas restantes</span><span>{d.parcelasRestantes ?? '—'}</span></li>
            <li><span>Valor da parcela</span><span>{valor(d.valorParcela)}</span></li>
          </ul>
        </div>
      ))}
      <button type="button" class="botao-secundario" onClick={() => setNova(true)}>Cadastrar dívida</button>
      {nova && <FormDivida fechar={() => setNova(false)} />}
    </>
  );
}

// ---------- Parcelas ----------

function AbaParcelas() {
  const [{ base, hoje }] = useApp();
  const r = parcelamentosAtivos({ lancamentos: base!.lancamentos, parcelamentos: base!.parcelamentos, hoje });
  const rotuloMes = (m: string) => {
    const { ano, mes } = partesData(`${m}-01`);
    return `${maiuscula(nomeMesCurto(mes))}/${String(ano).slice(2)}`;
  };
  if (!r.compras.length) {
    return <div class="cartao"><p class="discreto">Nenhuma compra parcelada em aberto.</p></div>;
  }
  return (
    <>
      <div class="cartao">
        <h2 class="titulo-cartao">Quanto já está comprometido</h2>
        <ul class="lista-conta">
          {r.meses.map((m, i) => <li key={m}><span>{rotuloMes(m)}</span><span>{formatarBRL(r.porMes[i])}</span></li>)}
        </ul>
        <p class="discreto">Parcelas ainda não pagas, pelo mês em que vence a fatura.</p>
      </div>
      {r.compras.map((c) => (
        <div key={c.id} class="cartao">
          <p class="linha-bloco-topo"><strong>{c.descricao}</strong><span>{formatarBRL(c.valorTotal)}</span></p>
          <p class="discreto">{c.parcelas}× · {c.pagas} {c.pagas === 1 ? 'paga' : 'pagas'} · faltam {c.restantes} ({formatarBRL(c.valorRestante)})</p>
          <div class="barra barra-fina" role="progressbar" aria-label={`Parcelas pagas de ${c.descricao}`} aria-valuemin={0} aria-valuemax={c.parcelas} aria-valuenow={c.pagas}>
            <div class="barra-preenchida" style={{ width: `${c.parcelas ? (c.pagas / c.parcelas) * 100 : 0}%` }} />
          </div>
          <p class="discreto">
            {r.meses.map((m, i) => (c.porMes[i] ? `${rotuloMes(m)} ${formatarBRL(c.porMes[i])}` : '')).filter(Boolean).join(' · ') || 'Nada nos próximos 6 meses.'}
          </p>
        </div>
      ))}
    </>
  );
}
