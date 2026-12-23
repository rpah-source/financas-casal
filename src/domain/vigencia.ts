import { lerParametro } from './parametros';
import type { DataISO, Parametro } from './types';

/**
 * Mudar um valor que vale "a partir de quando" (SPEC 5.9 e 10.6): sempre uma
 * linha nova em Parametros; as antigas ficam, então o passado não muda.
 */
export interface MudancaParametro {
  chave: string;
  escopo?: string;
  valor: string;
}

/** Só as linhas que mudam alguma coisa em relação ao que já valia em `desde`. */
export function linhasNovas(parametros: Parametro[], mudancas: MudancaParametro[], desde: DataISO): Parametro[] {
  return mudancas
    .filter((m) => (lerParametro(parametros, m.chave, desde, m.escopo ?? '') ?? '') !== m.valor)
    .map((m) => ({ chave: m.chave, escopo: m.escopo ?? '', valor: m.valor, vigente_desde: desde }));
}

/** Mudanças já marcadas para depois de `desde`: elas continuam valendo a partir da data delas. */
export function mudancasDepois(parametros: Parametro[], chaves: string[], desde: DataISO, escopo = ''): Parametro[] {
  return parametros
    .filter((p) => chaves.includes(p.chave) && (p.escopo ?? '') === escopo && p.vigente_desde > desde)
    .sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde));
}

/** `1-8,9-15,16-22,23-fim` → `1, 9, 16, 23` (os dias em que cada semana começa). */
export function iniciosDosCortes(cortes: string): string {
  return cortes.split(',').map((f) => f.trim().split('-')[0].trim()).join(', ');
}

/** `1, 9, 16, 23` → `1-8,9-15,16-22,23-fim`. `null` se não cobrir todos os meses (fevereiro tem 28 dias). */
export function cortesDosInicios(texto: string): string | null {
  const dias = texto.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (!dias.length || dias[0] !== 1) return null;
  if (dias.some((d, i) => !Number.isInteger(d) || d > 28 || (i > 0 && d <= dias[i - 1]))) return null;
  return dias.map((d, i) => `${d}-${i + 1 < dias.length ? dias[i + 1] - 1 : 'fim'}`).join(',');
}
