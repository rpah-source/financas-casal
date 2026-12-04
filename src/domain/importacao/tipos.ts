import type { DataISO } from '../types';

/** Uma linha lida de um extrato ou fatura, já normalizada (SPEC 8.2). */
export interface LinhaImportada {
  data: DataISO;
  /** Texto cru do banco. */
  descricao: string;
  /** Sempre positivo; o sentido diz se saiu ou entrou. */
  valor: number;
  sentido: 'saida' | 'entrada';
  /** Identificador do banco (OFX FITID, CSV "Identificador"). */
  fitid?: string;
  parcela?: { num: number; total: number };
  /** Últimos 4 dígitos do cartão que fez a compra (faturas). */
  finalCartao?: string;
}

export interface ArquivoLido {
  formato: 'ofx' | 'csv' | 'texto';
  /** O que o próprio arquivo diz ser. */
  tipoConta?: 'cartao' | 'corrente';
  /** Banco, quando o arquivo informa (OFX ORG). */
  banco?: string;
  /** Identificador da conta no banco (OFX ACCTID) para lembrar a conta escolhida. */
  contaExterna?: string;
  inicio?: DataISO;
  fim?: DataISO;
  /** Vencimento da fatura, quando o arquivo informa. */
  vencimento?: DataISO;
  /** Total da fatura informado pelo banco. */
  total?: number;
  linhas: LinhaImportada[];
  /** Linhas com valor que não deu para ler (ex.: sem data). */
  ignoradas: number;
}

/**
 * Parcela no texto do banco: "Loja - Parcela 3/12", "Loja Parc 03/12",
 * "Loja (03/12)". Com `solta` (só em cartão), também "Loja 3/12" no fim do
 * texto. Só vale se 1 ≤ parcela ≤ total e 2 ≤ total ≤ 48 (DECISIONS D97).
 */
export function extrairParcela(texto: string, opcoes: { solta?: boolean } = {}): { descricao: string; parcela?: { num: number; total: number } } {
  const padroes = [
    /^(.*?)\s*-?\s*\bparc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i,
    /^(.*?)\s*\(\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\)\s*$/,
    ...(opcoes.solta ? [/^(.*?\S)\s+-?\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/] : []),
  ];
  for (const re of padroes) {
    const m = texto.match(re);
    if (!m) continue;
    const num = Number(m[2]);
    const total = Number(m[3]);
    if (num >= 1 && num <= total && total >= 2 && total <= 48 && m[1].trim()) {
      return { descricao: m[1].replace(/\s*-\s*$/, '').trim(), parcela: { num, total } };
    }
  }
  return { descricao: texto.trim() };
}

/**
 * Assinatura da conta do banco (número da conta/ACCTID) para lembrar qual
 * conta do app é: guarda só um resumo (hash FNV-1a), nunca o número.
 */
export function assinaturaConta(bruto: string): string {
  const s = bruto.replace(/\s+/g, '').toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `h${h.toString(16).padStart(8, '0')}`;
}

/** Agência/conta no cabeçalho de um CSV de extrato (ex.: "Conta;00.000000.0"). */
export function contaNoPreambulo(linhas: string[][]): string | undefined {
  const pega = (rotulo: RegExp) => linhas.slice(0, 15).find((l) => rotulo.test((l[0] ?? '').trim()))?.[1]?.trim();
  const conta = pega(/^conta(\s+corrente)?\s*:?$/i);
  if (!conta) return undefined;
  const agencia = pega(/^ag[eê]ncia\s*:?$/i) ?? '';
  return `${agencia}/${conta}`;
}
