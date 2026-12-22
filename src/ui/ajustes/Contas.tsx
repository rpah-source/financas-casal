import { useState } from 'preact/hooks';
import { finaisPorPessoa, juntarFinais, type FinaisPorPessoa } from '../../domain/editarConta';
import { formatarBRL } from '../../domain/money';
import { lerParametroNumero, lerPessoas } from '../../domain/parametros';
import type { Conta, Pessoa, TipoConta } from '../../domain/types';
import { lerNumero } from '../../domain/valores';
import { mudancasDepois } from '../../domain/vigencia';
import { Folha } from '../comum';
import { useApp } from '../useApp';
import { BotaoSalvar, Campo, dataBR, Escolha, LinhaAjuste, Texto, useSalvar, ValeAPartir, valorDe } from './partes';
import { FormRecorrencia, quandoSeRepete } from './Recorrencias';

const NOME_TIPO: Record<TipoConta, string> = { corrente: 'Conta', cartao: 'Cartão de crédito', prepago: 'Vale (pré-pago)', dinheiro: 'Dinheiro' };

/** Contas e cartões (SPEC 10.6). */
export function AjustesContas() {
  const [{ base, hoje }] = useApp();
  const [aberta, setAberta] = useState<Conta | 'nova' | null>(null);
  const contas = base!.contas.filter((c) => !c.excluido).sort((a, b) => Number(b.ativa !== false) - Number(a.ativa !== false) || (a.ordem ?? 0) - (b.ordem ?? 0));
  const detalhe = (c: Conta) => {
    if (c.ativa === false) return `${NOME_TIPO[c.tipo]} · desativada`;
    if (c.tipo !== 'cartao') return NOME_TIPO[c.tipo];
    const f = lerParametroNumero(base!.parametros, 'cartao.fechamento_dia', hoje, 0, c.id);
    const v = lerParametroNumero(base!.parametros, 'cartao.vencimento_dia', hoje, 0, c.id);
    return f && v ? `Cartão · fecha dia ${f}, vence dia ${v}` : 'Cartão · falta o fechamento e o vencimento';
  };
  return (
    <div class="cartao">
      <h2 class="titulo-cartao">Contas e cartões</h2>
      <ul class="lista-ajustes">
        {contas.map((c) => <LinhaAjuste key={c.id} nome={c.nome} detalhe={detalhe(c)} apagada={c.ativa === false} abrir={() => setAberta(c)} />)}
      </ul>
      <button type="button" class="botao-link" onClick={() => setAberta('nova')}>+ Nova conta ou cartão</button>
      {aberta && <FormConta conta={aberta === 'nova' ? null : aberta} fechar={() => setAberta(null)} />}
    </div>
  );
}

function FormConta({ conta, fechar }: { conta: Conta | null; fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const s = useSalvar(fechar);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const dia = (chave: string) => (conta ? lerParametroNumero(base!.parametros, chave, hoje, 0, conta.id) : 0);
  const [idCriado, setIdCriado] = useState<string | null>(null); // conta nova já gravada, se algo depois falhar
  const [fechAntes] = useState(dia('cartao.fechamento_dia'));
  const [vencAntes] = useState(dia('cartao.vencimento_dia'));
  const [nome, setNome] = useState(conta?.nome ?? '');
  const [tipo, setTipo] = useState<TipoConta>(conta?.tipo ?? 'corrente');
  const [apelidos, setApelidos] = useState((conta?.apelidos ?? []).join(', '));
  const [ativa, setAtiva] = useState(conta?.ativa !== false);
  const [saldo, setSaldo] = useState('');
  const [dataSaldo, setDataSaldo] = useState(hoje);
  const [pagaCom, setPagaCom] = useState(conta?.conta_pagamento_id ?? '');
  const [finais, setFinais] = useState<FinaisPorPessoa>(finaisPorPessoa(conta?.finais_cartao));
  const [fech, setFech] = useState(fechAntes ? String(fechAntes) : '');
  const [venc, setVenc] = useState(vencAntes ? String(vencAntes) : '');
  const [desde, setDesde] = useState(hoje);
  const [credito, setCredito] = useState<string | null>(null);

  const cartao = tipo === 'cartao';
  const mudouCiclo = cartao && (fech.trim() !== (fechAntes ? String(fechAntes) : '') || venc.trim() !== (vencAntes ? String(vencAntes) : ''));
  const depois = conta ? mudancasDepois(base!.parametros, ['cartao.fechamento_dia', 'cartao.vencimento_dia'], desde, conta.id) : [];
  const creditos = conta?.tipo === 'prepago'
    ? base!.recorrencias.filter((r) => !r.excluido && r.tipo === 'receita' && r.conta_id === conta.id && !(r.fim && String(r.fim) < hoje))
    : [];
  const pagadoras = base!.contas.filter((c) => !c.excluido && c.tipo !== 'cartao' && (c.ativa !== false || c.id === pagaCom));

  async function gravar() {
    if (mudouCiclo && !(Number(fech) >= 1 && Number(fech) <= 31 && Number(venc) >= 1 && Number(venc) <= 31)) throw new Error('Fechamento e vencimento: dias de 1 a 31.');
    const saldoInicial = saldo.trim() ? lerNumero(saldo) : 0;
    if (saldoInicial === null) throw new Error('Saldo inválido.');
    const existente = conta ?? base!.contas.find((c) => c.id === idCriado) ?? null;
    // O ciclo vem antes numa conta que já existe: se ele for recusado, nada muda.
    if (existente && mudouCiclo) await app.mudarCicloCartao(existente.id, Number(fech), Number(venc), desde);
    const id = await app.salvarConta(existente, {
      nome, tipo, ativa,
      apelidos: apelidos.split(',').map((a) => a.trim()).filter(Boolean),
      ...(cartao ? { conta_pagamento_id: pagaCom || null, finais_cartao: juntarFinais(finais) } : {}),
      ...(!conta && !cartao ? { saldo_inicial: saldoInicial, data_saldo_inicial: dataSaldo } : {}),
    });
    setIdCriado(id);
    if (!existente && mudouCiclo) await app.mudarCicloCartao(id, Number(fech), Number(venc), desde);
  }

  return (
    <Folha titulo={conta?.nome ?? 'Nova conta ou cartão'} fechar={fechar}>
      {!conta && <Escolha id="ct-tipo" rotulo="Tipo" valor={tipo} mudar={(v) => setTipo(v as TipoConta)} opcoes={Object.entries(NOME_TIPO)} />}
      <Texto id="ct-nome" rotulo="Nome" valor={nome} mudar={setNome} />
      <Texto id="ct-apelidos" rotulo="Apelidos" valor={apelidos} mudar={setApelidos} dica="ex.: azul, principal" ajuda="Palavras que indicam esta conta quando você escreve ou dita um gasto. Separe por vírgula." />
      {!conta && !cartao && (
        <>
          <Texto id="ct-saldo" rotulo="Saldo (R$)" valor={saldo} mudar={setSaldo} modo="decimal" />
          <Campo id="ct-data" rotulo="Saldo no começo do dia">
            <input id="ct-data" type="date" value={dataSaldo} onChange={(e) => { const v = valorDe(e); if (v) setDataSaldo(v); }} />
          </Campo>
        </>
      )}
      {conta && !cartao && <p class="discreto">Para corrigir o saldo: Semana › toque na conta › Ajustar.</p>}
      {cartao && (
        <>
          <div class="linha-botoes">
            <Texto id="ct-fech" rotulo="Fecha no dia" valor={fech} mudar={setFech} modo="numeric" dica="1 a 31" />
            <Texto id="ct-venc" rotulo="Vence no dia" valor={venc} mudar={setVenc} modo="numeric" dica="1 a 31" />
          </div>
          {mudouCiclo && Boolean(fechAntes && vencAntes) && (
            <ValeAPartir valor={desde} mudar={setDesde}>
              <p class="discreto">As faturas abertas que fecham dali em diante ganham as datas novas. As fechadas, pagas ou importadas não mudam.</p>
              {depois.length > 0 && <p class="alerta-ambar">Já há uma mudança marcada para {dataBR(depois[0].vigente_desde)}. Ela continua valendo a partir dessa data.</p>}
            </ValeAPartir>
          )}
          <Escolha id="ct-paga" rotulo="A fatura é paga pela conta" valor={pagaCom} mudar={setPagaCom} opcoes={[['', 'Escolha'], ...pagadoras.map((c): [string, string] => [c.id, c.nome])]} />
          {(['pessoa1', 'pessoa2', 'casal'] as Pessoa[]).map((p) => (
            <Texto key={p} id={`ct-finais-${p}`} rotulo={`Finais do cartão: ${p === 'casal' ? 'Casal' : pessoas[p]}`} valor={finais[p]} mudar={(v) => setFinais({ ...finais, [p]: v })} modo="numeric" dica="4 últimos números" />
          ))}
        </>
      )}
      {conta?.tipo === 'prepago' && (
        <div class="campo">
          <span class="rotulo">Crédito do vale</span>
          <ul class="lista-ajustes">
            {creditos.map((r) => <LinhaAjuste key={String(r.id)} nome={String(r.descricao)} detalhe={quandoSeRepete(r)} valor={formatarBRL(Number(r.valor))} abrir={() => setCredito(String(r.id))} />)}
          </ul>
          {creditos.length === 0 && <button type="button" class="botao-link" onClick={() => setCredito('novo')}>+ Cadastrar o crédito do mês</button>}
        </div>
      )}
      {conta && (
        <label class="caixa">
          <input type="checkbox" checked={ativa} onChange={(e) => setAtiva((e.target as HTMLInputElement).checked)} />
          Conta em uso (desmarque para esconder das listas)
        </label>
      )}
      <BotaoSalvar s={s} aoTocar={() => s.salvar(gravar)} />
      {credito && <FormRecorrencia rec={creditos.find((r) => r.id === credito) ?? null} tipo="receita" contaId={conta!.id} fechar={() => setCredito(null)} />}
    </Folha>
  );
}
