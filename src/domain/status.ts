import type { DataISO, StatusLancamento, TipoConta, TipoLancamento } from './types';

/**
 * Status inicial de um lançamento (SPEC 6.1).
 */
export function statusInicial(p: {
  tipo: TipoLancamento;
  tipoConta: TipoConta | undefined;
  data: DataISO;
  hoje: DataISO;
  origem?: string | null;
  /**
   * Compra no cartão lançada à mão (ou mandada pelo assistente) antes da
   * fatura: entra **prevista** e só vira agendada quando a fatura importada
   * confirma (D99). Sem isso, compra de cartão continua agendada.
   */
  avulso?: boolean;
}): StatusLancamento {
  if (p.origem === 'recorrencia') return 'previsto';
  if (p.tipoConta === 'cartao' && p.tipo !== 'transferencia') return p.avulso ? 'previsto' : 'agendado';
  return p.data <= p.hoje ? 'realizado' : 'agendado';
}
