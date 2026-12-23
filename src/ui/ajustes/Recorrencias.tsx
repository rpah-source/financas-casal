import { useState } from 'preact/hooks';
import { ddmm } from '../../domain/dates';
import { novaRecorrencia, precisaDeVigencia, planejarEdicaoRecorrencia, validarRecorrencia, type CamposRecorrencia } from '../../domain/editarRecorrencia';
import { formatarBRL } from '../../domain/money';
import { lerPessoas } from '../../domain/parametros';
import { gerarPrevistos } from '../../domain/recorrencias';
import type { Natureza, Pessoa, RegistroGenerico, TipoLancamento } from '../../domain/types';
import { lerNumero } from '../../domain/valores';
import { EscolherCategoria, Folha, NOME_NATUREZA } from '../comum';
import { useApp } from '../useApp';
import { BotaoSalvar, Campo, dataBR, Escolha, LinhaAjuste, numeroTexto, Texto, useSalvar, ValeAPartir, valorDe } from './partes';

const DIAS_SEMANA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const DIAS_MES: Array<[string, string]> = [
  ['primeiro_util', '1º dia útil'], ['penultimo_util', 'penúltimo dia útil'], ['ultimo_util', 'último dia útil'], ['ultimo', 'último dia do mês'],
];

export function quandoSeRepete(r: RegistroGenerico): string {
  if (r.frequencia === 'semanal') return `toda ${DIAS_SEMANA[Number(r.dia_semana) - 1] ?? 'semana'}`.replace(/^toda (sábado|domingo)/, 'todo $1');
  return DIAS_MES.find(([v]) => v === r.dia_mes)?.[1] ?? `dia ${r.dia_mes}`;
}

/** Ativas primeiro; dentro de cada grupo, por nome. */
function ordenadas(recs: RegistroGenerico[], hoje: string) {
  const situacao = (r: RegistroGenerico) => (encerrada(r, hoje) ? 2 : r.ativa === false ? 1 : 0);
  return [...recs].sort((a, b) => situacao(a) - situacao(b) || String(a.descricao).localeCompare(String(b.descricao), 'pt-BR') || String(a.inicio ?? '').localeCompare(String(b.inicio ?? '')));
}
const encerrada = (r: RegistroGenerico, hoje: string) => Boolean(r.fim && String(r.fim) < hoje);

export function ListaRecorrencias({ filtro, novoTipo, rotuloNovo }: { filtro: (r: RegistroGenerico) => boolean; novoTipo: TipoLancamento; rotuloNovo: string }) {
  const [{ base, hoje }] = useApp();
  const [aberta, setAberta] = useState<RegistroGenerico | 'nova' | null>(null);
  const lista = ordenadas(base!.recorrencias.filter((r) => !r.excluido && filtro(r)), hoje);
  const conta = (id: unknown) => base!.contas.find((c) => c.id === id)?.nome ?? '';
  const detalhe = (r: RegistroGenerico) =>
    [
      encerrada(r, hoje) ? `terminou em ${dataBR(String(r.fim))}` : r.ativa === false ? 'pausada' : quandoSeRepete(r),
      conta(r.conta_id),
      !encerrada(r, hoje) && r.inicio && String(r.inicio) > hoje ? `a partir de ${dataBR(String(r.inicio))}` : '',
      !encerrada(r, hoje) && r.fim ? `até ${dataBR(String(r.fim))}` : '',
    ].filter(Boolean).join(' · ');
  return (
    <>
      {lista.length === 0 && <p class="discreto">Nada cadastrado ainda.</p>}
      <ul class="lista-ajustes">
        {lista.map((r) => (
          <LinhaAjuste key={String(r.id)} nome={String(r.descricao)} detalhe={detalhe(r)} valor={formatarBRL(Number(r.valor))}
            apagada={r.ativa === false || encerrada(r, hoje)} abrir={() => setAberta(r)} />
        ))}
      </ul>
      <button type="button" class="botao-link" onClick={() => setAberta('nova')}>+ {rotuloNovo}</button>
      {aberta && <FormRecorrencia rec={aberta === 'nova' ? null : aberta} tipo={novoTipo} fechar={() => setAberta(null)} />}
    </>
  );
}

/** Entradas (SPEC 10.6): salário e outras receitas recorrentes. */
export function AjustesEntradas() {
  return (
    <div class="cartao">
      <h2 class="titulo-cartao">Entradas</h2>
      <ListaRecorrencias filtro={(r) => r.tipo === 'receita'} novoTipo="receita" rotuloNovo="Nova entrada que se repete" />
    </div>
  );
}

export function FormRecorrencia({ rec, tipo: tipoNovo, contaId, fechar }: { rec: RegistroGenerico | null; tipo: TipoLancamento; contaId?: string; fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const s = useSalvar(fechar);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const tipoInicial = (rec?.tipo as TipoLancamento) ?? tipoNovo;
  const contas = base!.contas.filter((c) => !c.excluido && (c.ativa !== false || c.id === rec?.conta_id));
  const [tipo, setTipo] = useState<TipoLancamento>(tipoInicial);
  const [descricao, setDescricao] = useState(String(rec?.descricao ?? ''));
  const [valor, setValor] = useState(numeroTexto(rec?.valor));
  const [conta, setConta] = useState(String(rec?.conta_id ?? contaId ?? contas[0]?.id ?? ''));
  const [destino, setDestino] = useState(String(rec?.conta_destino_id ?? ''));
  const [cat, setCat] = useState<{ categoria: string | null; subcategoria: string | null }>({
    categoria: (rec?.categoria as string) || null, subcategoria: (rec?.subcategoria as string) || null,
  });
  const [natureza, setNatureza] = useState<Natureza>((rec?.natureza as Natureza) || (tipoInicial === 'despesa' ? 'fixa' : 'nenhuma'));
  const [quem, setQuem] = useState<Pessoa>((rec?.quem as Pessoa) || 'casal');
  const [frequencia, setFrequencia] = useState<'mensal' | 'semanal'>(rec?.frequencia === 'semanal' ? 'semanal' : 'mensal');
  const [diaSemana, setDiaSemana] = useState(String(rec?.dia_semana ?? '1'));
  const especial = DIAS_MES.some(([v]) => v === rec?.dia_mes);
  const [regraMes, setRegraMes] = useState(especial ? String(rec!.dia_mes) : 'dia');
  const [diaMes, setDiaMes] = useState(especial ? '' : String(rec?.dia_mes ?? ''));
  const [fim, setFim] = useState(String(rec?.fim ?? ''));
  const [padrao, setPadrao] = useState(String(rec?.padrao_banco ?? ''));
  const [tolerancia, setTolerancia] = useState(numeroTexto(rec?.tolerancia_valor_pct ?? 15));
  const [desde, setDesde] = useState(hoje);
  const [escolhendo, setEscolhendo] = useState(false);

  const campos: CamposRecorrencia = {
    descricao, tipo, valor: lerNumero(valor) ?? 0, conta_id: conta,
    conta_destino_id: tipo === 'transferencia' ? destino || null : null,
    categoria: cat.categoria, subcategoria: cat.subcategoria,
    natureza: tipo === 'despesa' ? natureza : 'nenhuma', quem, frequencia,
    dia_semana: frequencia === 'semanal' ? Number(diaSemana) : null,
    dia_mes: frequencia === 'mensal' ? (regraMes === 'dia' ? diaMes.trim() : regraMes) : null,
    fim: fim || null, padrao_banco: padrao.trim() || null, tolerancia_valor_pct: tolerancia.trim() === '' ? 15 : lerNumero(tolerancia) ?? -1,
  };
  const pergunta = !rec || precisaDeVigencia(rec, campos);
  const previa = validarRecorrencia(campos) ? null : proximasOcorrencias(rec, campos, desde, hoje, base!);

  return (
    <Folha titulo={rec ? String(rec.descricao) : tipoNovo === 'receita' ? 'Nova entrada' : 'Nova conta que se repete'} fechar={fechar}>
      {!rec && tipoNovo !== 'receita' && (
        <Escolha id="rc-tipo" rotulo="Tipo" valor={tipo} mudar={(v) => { setTipo(v as TipoLancamento); setCat({ categoria: null, subcategoria: null }); }}
          opcoes={[['despesa', 'Gasto'], ['transferencia', 'Transferência entre contas']]} />
      )}
      <Texto id="rc-nome" rotulo="Nome" valor={descricao} mudar={setDescricao} />
      <Texto id="rc-valor" rotulo="Valor (R$)" valor={valor} mudar={setValor} modo="decimal" ajuda="Se o valor varia, ponha uma estimativa." />
      <Escolha id="rc-freq" rotulo="Repete" valor={frequencia} mudar={(v) => setFrequencia(v as 'mensal' | 'semanal')} opcoes={[['mensal', 'Todo mês'], ['semanal', 'Toda semana']]} />
      {frequencia === 'semanal' ? (
        <Escolha id="rc-dsem" rotulo="Dia da semana" valor={diaSemana} mudar={setDiaSemana} opcoes={DIAS_SEMANA.map((d, i) => [String(i + 1), d])} />
      ) : (
        <div class="linha-botoes">
          <Escolha id="rc-regra" rotulo="Quando no mês" valor={regraMes} mudar={setRegraMes} opcoes={[['dia', 'Dia fixo'], ...DIAS_MES]} />
          {regraMes === 'dia' && <Texto id="rc-dmes" rotulo="Dia" valor={diaMes} mudar={setDiaMes} modo="numeric" dica="1 a 31" />}
        </div>
      )}
      <Escolha id="rc-conta" rotulo={tipo === 'receita' ? 'Entra em' : 'Sai de'} valor={conta} mudar={setConta} opcoes={contas.map((c) => [c.id, c.nome])} />
      {tipo === 'transferencia' && (
        <Escolha id="rc-destino" rotulo="Vai para" valor={destino} mudar={setDestino} opcoes={[['', 'Escolha'], ...contas.filter((c) => c.id !== conta).map((c): [string, string] => [c.id, c.nome])]} />
      )}
      {tipo !== 'transferencia' && (
        <div class="campo">
          <span class="rotulo">Categoria</span>
          <button type="button" class="botao-campo" onClick={() => setEscolhendo(true)}>
            {cat.categoria ? `${cat.categoria}${cat.subcategoria ? ` › ${cat.subcategoria}` : ''}` : 'Escolher'}
          </button>
        </div>
      )}
      <details class="mais-detalhes">
        <summary>Mais detalhes</summary>
        {tipo === 'despesa' && (
          <Escolha id="rc-nat" rotulo="Natureza" valor={natureza} mudar={(v) => setNatureza(v as Natureza)} opcoes={Object.entries(NOME_NATUREZA)} />
        )}
        <Escolha id="rc-quem" rotulo="Quem" valor={quem} mudar={(v) => setQuem(v as Pessoa)} opcoes={[['pessoa1', pessoas.pessoa1], ['pessoa2', pessoas.pessoa2], ['casal', 'Casal']]} />
        <Campo id="rc-fim" rotulo="Termina em (se tiver fim)">
          <input id="rc-fim" type="date" value={fim} onChange={(e) => setFim(valorDe(e))} />
        </Campo>
        <Texto id="rc-padrao" rotulo="Como aparece no banco" valor={padrao} mudar={setPadrao} dica="ex.: ENERGIA EXEMPLO" ajuda="Um pedaço do texto do extrato. Ajuda o app a reconhecer o pagamento." />
        <Texto id="rc-tol" rotulo="Variação normal do valor (%)" valor={tolerancia} mudar={setTolerancia} modo="decimal" ajuda="Até essa diferença, o app entende que é a mesma conta." />
      </details>
      {pergunta && <ValeAPartir valor={desde} mudar={setDesde} />}
      {previa && previa.length > 0 && (
        <p class="discreto">
          Próximas: {previa.map((o) => `${ddmm(o.data)} (${formatarBRL(o.valor)})`).join(', ')}.
        </p>
      )}
      <BotaoSalvar s={s} aoTocar={() => s.salvar(() => app.salvarRecorrencia(rec, campos, desde))} />
      {rec && !encerrada(rec, hoje) && (
        <>
          <button type="button" class="botao-secundario" disabled={s.salvando}
            onClick={() => s.salvar(() => app.pausarRecorrencia(rec, rec.ativa === false), rec.ativa === false ? 'Voltou a se repetir' : 'Pausada: os previstos de hoje em diante saíram')}>
            {rec.ativa === false ? 'Voltar a repetir' : 'Pausar ou encerrar'}
          </button>
          {rec.ativa !== false && <p class="discreto">Pausar tira os previstos de hoje em diante. O que já aconteceu fica.</p>}
        </>
      )}
      {escolhendo && (
        <EscolherCategoria
          categorias={base!.categorias}
          tipo={tipo}
          fechar={() => setEscolhendo(false)}
          aoEscolher={(categoria, subcategoria) => {
            const c = base!.categorias.find((x) => x.categoria === categoria && (x.subcategoria || null) === subcategoria);
            const geral = base!.categorias.find((x) => x.categoria === categoria && !x.subcategoria);
            setCat({ categoria, subcategoria });
            if (tipo === 'despesa') setNatureza(c?.natureza_padrao || geral?.natureza_padrao || natureza);
            setEscolhendo(false);
          }}
        />
      )}
    </Folha>
  );
}

/** As próximas 3 vezes, como vão ficar depois de salvar (mesmas regras do app, sem gravar nada). */
function proximasOcorrencias(rec: RegistroGenerico | null, campos: CamposRecorrencia, desde: string, hoje: string, base: NonNullable<ReturnType<typeof useApp>[0]['base']>) {
  if (rec?.ativa === false) return null;
  const agora = `${hoje}T12:00:00.000Z`;
  try {
    const p = rec
      ? planejarEdicaoRecorrencia({ rec, campos, desde, hoje, lancamentos: base.lancamentos, agora })
      : { alteradas: [], novas: [novaRecorrencia(campos, desde, agora)], previstos: [], sucessora: null };
    const atual = rec ? [{ ...rec, ...p.alteradas[0] }] : [];
    const recorrencias = [...atual, ...p.novas];
    const ids = new Set(recorrencias.map((r) => String(r.id)));
    const mudados = new Map(p.previstos.map((l) => [l.id, l]));
    const lancamentos = base.lancamentos.filter((l) => ids.has(String(l.recorrencia_id))).map((l) => mudados.get(l.id) ?? l);
    const novos = gerarPrevistos({ recorrencias, lancamentos, contas: base.contas, hoje, agoraISO: agora });
    return [...lancamentos, ...novos]
      .filter((l) => !l.excluido && (l.status === 'previsto' || l.status === 'agendado') && l.data_competencia >= hoje)
      .sort((a, b) => a.data_competencia.localeCompare(b.data_competencia))
      .slice(0, 3)
      .map((l) => ({ data: l.data_competencia, valor: l.valor }));
  } catch {
    return null; // a mensagem de erro aparece ao salvar
  }
}
