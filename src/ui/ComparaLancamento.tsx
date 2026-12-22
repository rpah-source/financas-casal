import { comparar, type Chegou } from '../domain/comparacao';
import { ddmm } from '../domain/dates';
import { formatarBRL } from '../domain/money';
import type { Lancamento, RegistroGenerico } from '../domain/types';
import { useApp } from './useApp';

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaCurto = (d: string) => `${SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${ddmm(d)}`;
const DIA_SEMANA = ['', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const DIA_UTIL: Record<string, string> = {
  ultimo: 'no último dia', primeiro_util: 'no 1º dia útil', penultimo_util: 'no penúltimo dia útil', ultimo_util: 'no último dia útil',
};

function quandoRepete(rec: RegistroGenerico): string {
  if (rec.frequencia === 'semanal') return `toda semana${DIA_SEMANA[Number(rec.dia_semana)] ? `, ${DIA_SEMANA[Number(rec.dia_semana)]}` : ''}`;
  const dia = String(rec.dia_mes ?? '');
  return `todo mês${DIA_UTIL[dia] ? `, ${DIA_UTIL[dia]}` : dia ? `, dia ${dia}` : ''}`;
}

/** Quantas linhas do histórico cabem no cartão sem ele ficar comprido demais. */
const LINHAS = 4;

/**
 * "Parece ser: …" com tudo para decidir (D108): o que chegou ao lado do que
 * está no app, as diferenças, uma leitura dos sinais e as últimas compras.
 */
export function ComparaLancamento({ chegou, candidato: c, doc }: { chegou: Chegou; candidato: Lancamento; doc?: string | null }) {
  const [{ base }] = useApp();
  const r = comparar(chegou, c, base!.lancamentos, base!.recorrencias);
  const rec = base!.recorrencias.find((x) => x.id === c.recorrencia_id);
  const conta = (id?: string | null) => base!.contas.find((x) => x.id === id)?.nome ?? '—';
  const previsto = c.status === 'previsto';
  const nome = c.descricao || c.categoria || 'lançamento sem nome';
  const detalhes = [
    rec ? `Repete ${quandoRepete(rec)}` : '',
    c.parcela_num && c.parcela_total ? `Parcela ${c.parcela_num} de ${c.parcela_total}` : '',
    c.categoria ? `${c.categoria}${c.subcategoria ? ` › ${c.subcategoria}` : ''}` : '',
  ].filter(Boolean);
  const mudancas = [
    Math.abs(r.diferenca) >= 0.005 ? `${formatarBRL(Math.abs(r.diferenca))} a ${r.diferenca > 0 ? 'mais' : 'menos'} (${r.diferenca > 0 ? '+' : '−'}${Math.abs(r.diferencaPct)}%)` : 'mesmo valor',
    r.dias === 0 ? 'mesmo dia' : `${Math.abs(r.dias)} ${Math.abs(r.dias) === 1 ? 'dia' : 'dias'} ${r.dias > 0 ? 'depois' : 'antes'}`,
    ...(r.outraConta ? ['outra conta'] : []),
  ];
  return (
    <>
      <p>Parece ser: <strong>{nome}</strong></p>
      {detalhes.length > 0 && <p class="discreto">{detalhes.join(' · ')}</p>}
      <table class="comparacao">
        <thead><tr><td /><th scope="col">Chegou</th><th scope="col">{previsto ? 'Previsto' : 'Já lançado'}</th></tr></thead>
        <tbody>
          <tr><th scope="row">Valor</th><td><strong>{formatarBRL(chegou.valor)}</strong></td><td>{formatarBRL(c.valor)}</td></tr>
          <tr><th scope="row">Data</th><td>{diaCurto(chegou.data)}</td><td>{diaCurto(c.data_competencia)}</td></tr>
          <tr><th scope="row">Conta</th><td>{conta(chegou.contaId)}</td><td>{conta(c.conta_id)}</td></tr>
        </tbody>
      </table>
      <p><strong>Diferença:</strong> {mudancas.join(' · ')}</p>
      {r.dica && <p class={r.outras ? 'alerta-ambar' : 'discreto'}>{r.dica}</p>}
      {r.historico.length > 0 && (
        <>
          <p class="discreto">
            Últimas compras nesse lugar
            {r.outras && r.outras.quantas > 1 ? ` (${r.outras.quantas} outras em 6 meses, de ${formatarBRL(r.outras.menor)} a ${formatarBRL(r.outras.maior)})` : ''}:
          </p>
          <ul class="lista-conta">
            {r.historico.slice(0, LINHAS).map(({ lancamento: l }) => (
              <li key={l.id}>
                <span>{ddmm(l.data_competencia)} · {l.descricao || l.categoria}{Math.abs(l.valor - c.valor) < 0.005 ? ' (valor igual ao ' + (previsto ? 'previsto' : 'lançado') + ')' : ''}</span>
                <span>{formatarBRL(l.valor)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {doc && /^https:\/\//i.test(doc) && <p><a href={doc} target="_blank" rel="noopener noreferrer">Abrir o comprovante ou a fatura</a></p>}
    </>
  );
}
