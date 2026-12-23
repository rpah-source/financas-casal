import type { Conta, Pessoa } from './types';
import { normalizar } from './valores';

export type FinaisPorPessoa = Record<Pessoa, string>;

/** `1111:pessoa1,2222:pessoa1,3333:pessoa2` → os finais de cada pessoa, para a tela. */
export function finaisPorPessoa(finais: string | null | undefined): FinaisPorPessoa {
  const r: Record<Pessoa, string[]> = { pessoa1: [], pessoa2: [], casal: [] };
  for (const par of String(finais ?? '').split(',')) {
    const [f, p] = par.split(':').map((x) => x.trim());
    if (f) r[p === 'pessoa1' || p === 'pessoa2' ? p : 'casal'].push(f);
  }
  return { pessoa1: r.pessoa1.join(', '), pessoa2: r.pessoa2.join(', '), casal: r.casal.join(', ') };
}

/** Volta ao formato da planilha. Só aceita os 4 últimos números (nunca o número inteiro). */
export function juntarFinais(f: FinaisPorPessoa): string {
  return (Object.keys(f) as Pessoa[])
    .flatMap((p) => f[p].split(/[,;\s]+/).filter(Boolean).map((n) => {
      if (!/^\d{4}$/.test(n)) throw new Error('Final do cartão: só os 4 últimos números.');
      return `${n}:${p}`;
    }))
    .join(',');
}

export function validarConta(c: Pick<Conta, 'nome' | 'tipo'>, contas: Conta[], id?: string): string | null {
  if (!c.nome.trim()) return 'Dê um nome para a conta.';
  if (contas.some((x) => x.id !== id && !x.excluido && normalizar(x.nome) === normalizar(c.nome))) return 'Já existe uma conta com esse nome.';
  return null;
}

/** Ao renomear, o nome antigo vira apelido: quem ainda escreve o nome antigo continua sendo entendido. */
export function apelidosAoRenomear(apelidos: string[], antigo: string, novo: string): string[] {
  const lista = apelidos.map((a) => a.trim()).filter(Boolean);
  if (normalizar(antigo) === normalizar(novo) || lista.some((a) => normalizar(a) === normalizar(antigo))) return lista;
  return [...lista, antigo.trim()];
}
