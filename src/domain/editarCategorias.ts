import type { Base } from './base';
import { CATEGORIA_EMPRESTIMO, CATEGORIA_TRANSFERENCIA } from './categoriasPadrao';
import type { Categoria, Lancamento, RegistroGenerico } from './types';
import { normalizar } from './valores';

/** Categorias que o app procura pelo nome: podem mudar de natureza, mas não de nome nem sair. */
const DO_APP = ['Sem categoria', 'Estorno', 'Dívidas', 'Salário', CATEGORIA_EMPRESTIMO, CATEGORIA_TRANSFERENCIA].map(normalizar);

export const categoriaDoApp = (nome: string) => DO_APP.includes(normalizar(nome));

const igual = (a: unknown, b: unknown) => normalizar(String(a ?? '')) === normalizar(String(b ?? ''));

export const mesmaCategoria = (a: Pick<Categoria, 'categoria' | 'subcategoria'>, b: Pick<Categoria, 'categoria' | 'subcategoria'>) =>
  igual(a.categoria, b.categoria) && igual(a.subcategoria, b.subcategoria);

/** `null` = pode salvar. `atual` = a própria categoria, quando é uma edição. */
export function validarCategoria(
  nova: Pick<Categoria, 'categoria' | 'subcategoria'>,
  categorias: Categoria[],
  atual?: Categoria | null,
): string | null {
  if (!nova.categoria.trim() || (atual?.subcategoria && !nova.subcategoria?.trim())) return 'Dê um nome.';
  if (atual && mesmaCategoria(atual, nova)) return null;
  if (atual && categoriaDoApp(atual.categoria)) return 'O app usa esta categoria pelo nome; ela não pode ser renomeada.';
  if (categorias.some((c) => mesmaCategoria(c, nova))) return 'Já existe uma categoria com esse nome.';
  return null;
}

export interface PlanoRenomear {
  lancamentos: Lancamento[];
  recorrencias: RegistroGenerico[];
  regras: RegistroGenerico[];
  parcelamentos: RegistroGenerico[];
  caixaEntrada: RegistroGenerico[];
}

/**
 * Renomear uma categoria (ou subcategoria) leva junto tudo que aponta para ela
 * pelo nome. Valores e datas não mudam.
 */
export function planejarRenomear(
  base: Base,
  de: Pick<Categoria, 'categoria' | 'subcategoria'>,
  para: Pick<Categoria, 'categoria' | 'subcategoria'>,
  agora: string,
): PlanoRenomear {
  const trocar = <T extends object>(lista: T[]): T[] =>
    lista.flatMap((r): T[] => {
      const x = r as { categoria?: unknown; subcategoria?: unknown };
      if (!x.categoria || !igual(x.categoria, de.categoria)) return [];
      if (de.subcategoria) return igual(x.subcategoria, de.subcategoria) ? [{ ...r, subcategoria: para.subcategoria, atualizado_em: agora }] : [];
      return [{ ...r, categoria: para.categoria, atualizado_em: agora }];
    });
  return {
    lancamentos: trocar(base.lancamentos),
    recorrencias: trocar(base.recorrencias),
    regras: trocar(base.regras),
    parcelamentos: trocar(base.parcelamentos),
    caixaEntrada: trocar(base.caixaEntrada.filter((c) => c.status === 'novo')),
  };
}
