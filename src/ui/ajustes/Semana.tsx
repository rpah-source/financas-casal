import { useState } from 'preact/hooks';
import { fotografiaDoMes } from '../../domain/fotografia';
import { formatarBRL } from '../../domain/money';
import { lerParametro, lerParametroNumero } from '../../domain/parametros';
import { CORTES_PADRAO } from '../../domain/semana';
import { lerNumero } from '../../domain/valores';
import { cortesDosInicios, iniciosDosCortes, mudancasDepois } from '../../domain/vigencia';
import { Folha } from '../comum';
import { useApp } from '../useApp';
import { BotaoSalvar, dataBR, Escolha, LinhaAjuste, numeroTexto, Texto, useSalvar, ValeAPartir } from './partes';

type Qual = 'semanada' | 'margem' | 'cortes';
const CHAVES: Record<Qual, string[]> = { semanada: ['semanada.valor', 'semanada.modo'], margem: ['margem.pct'], cortes: ['semana.cortes'] };
const TITULO: Record<Qual, string> = { semanada: 'Semanada', margem: 'Margem', cortes: 'Semanas do mês' };

function useSemana() {
  const [{ base, hoje }] = useApp();
  const p = base!.parametros;
  return {
    valor: lerParametroNumero(p, 'semanada.valor', hoje, 0),
    modo: lerParametro(p, 'semanada.modo', hoje) === 'sugerida' ? 'sugerida' : 'manual',
    margem: lerParametroNumero(p, 'margem.pct', hoje, 15),
    cortes: lerParametro(p, 'semana.cortes', hoje) || CORTES_PADRAO,
    sugerida: fotografiaDoMes({ mes: hoje.slice(0, 7), lancamentos: base!.lancamentos, recorrencias: base!.recorrencias, parametros: p }).sugerida,
  };
}

/** Semana (SPEC 10.6): semanada, margem e cortes. */
export function AjustesSemana() {
  const v = useSemana();
  const [aberta, setAberta] = useState<Qual | null>(null);
  return (
    <div class="cartao">
      <h2 class="titulo-cartao">Semana</h2>
      <ul class="lista-ajustes">
        <LinhaAjuste nome="Semanada" detalhe={v.modo === 'sugerida' ? 'A sugerida pelo app' : 'Definida por você'}
          valor={v.modo === 'sugerida' ? formatarBRL(v.sugerida.valor, { semCentavos: true }) : v.valor > 0 ? formatarBRL(v.valor) : 'Definir'} abrir={() => setAberta('semanada')} />
        <LinhaAjuste nome="Margem" detalhe="Folga sobre os gastos do mês" valor={`${numeroTexto(v.margem)}%`} abrir={() => setAberta('margem')} />
        <LinhaAjuste nome="Semanas do mês" detalhe={`Começam nos dias ${iniciosDosCortes(v.cortes)}`} abrir={() => setAberta('cortes')} />
      </ul>
      {aberta && <FormSemana qual={aberta} fechar={() => setAberta(null)} />}
    </div>
  );
}

function FormSemana({ qual, fechar }: { qual: Qual; fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const s = useSalvar(fechar);
  const v = useSemana();
  const [modo, setModo] = useState(v.modo);
  const [valor, setValor] = useState(v.valor > 0 ? numeroTexto(v.valor) : '');
  const [margem, setMargem] = useState(numeroTexto(v.margem));
  const [inicios, setInicios] = useState(iniciosDosCortes(v.cortes));
  const [desde, setDesde] = useState(hoje);
  const depois = mudancasDepois(base!.parametros, CHAVES[qual], desde);

  function mudancas() {
    if (qual === 'semanada') {
      if (modo === 'sugerida') return [{ chave: 'semanada.modo', valor: 'sugerida' }];
      const n = lerNumero(valor);
      if (!n || n <= 0) throw new Error('Valor inválido.');
      return [{ chave: 'semanada.valor', valor: String(n) }, { chave: 'semanada.modo', valor: 'manual' }];
    }
    if (qual === 'margem') {
      const n = lerNumero(margem);
      if (n === null || n < 0 || n > 100) throw new Error('Margem: de 0 a 100%.');
      return [{ chave: 'margem.pct', valor: String(n) }];
    }
    const cortes = cortesDosInicios(inicios);
    if (!cortes) throw new Error('Escreva os dias em ordem, começando no 1 e indo no máximo até 28. Ex.: 1, 9, 16, 23.');
    return [{ chave: 'semana.cortes', valor: cortes }];
  }

  return (
    <Folha titulo={TITULO[qual]} fechar={fechar}>
      {qual === 'semanada' && (
        <>
          <Escolha id="sm-modo" rotulo="Como definir" valor={modo} mudar={setModo} opcoes={[['manual', 'Eu escolho o valor'], ['sugerida', 'Usar a sugerida pelo app']]} />
          {modo === 'manual' && <Texto id="sm-valor" rotulo="Valor por semana (R$)" valor={valor} mudar={setValor} modo="decimal" />}
          <p class="discreto">
            Sugerida neste mês: {formatarBRL(v.sugerida.valor, { semCentavos: true })} por semana.
            {v.sugerida.variaveisDoMes <= 0 ? ' Os compromissos do mês já passam das entradas.' : ''} A conta completa está na Fotografia.
          </p>
        </>
      )}
      {qual === 'margem' && <Texto id="sm-margem" rotulo="Margem (%)" valor={margem} mudar={setMargem} modo="decimal" ajuda="O app soma essa folga aos gastos do mês antes de mostrar o resultado e a semanada sugerida." />}
      {qual === 'cortes' && <Texto id="sm-cortes" rotulo="Dias em que cada semana começa" valor={inicios} mudar={setInicios} ajuda="Ex.: 1, 9, 16, 23 dá quatro semanas; a última vai até o fim do mês." />}
      <ValeAPartir valor={desde} mudar={setDesde}>
        {depois.length > 0 && <p class="alerta-ambar">Já há uma mudança marcada para {dataBR(depois[0].vigente_desde)}. Ela continua valendo a partir dessa data.</p>}
      </ValeAPartir>
      <BotaoSalvar s={s} aoTocar={() => s.salvar(async () => app.mudarParametros(mudancas(), desde))} />
    </Folha>
  );
}
