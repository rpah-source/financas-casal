import { describe, expect, it } from 'vitest';
import { ArmazemMemoria } from './armazem';
import { RepositorioComFila } from './fila';
import { ErroSemConexao } from './fonte';
import { MemoriaTabelas } from './memoria';
import { RepositorioPlanilha } from './repositorio';

const planilha = () => new MemoriaTabelas({
  Categorias: [
    ['ordem', 'categoria', 'subcategoria', 'natureza_padrao', 'minha_coluna'],
    [1, 'Pets', '', 'variavel', 'nota'],
    [2, 'Pets', 'Ração', '', ''],
    [3, 'Lazer', '', '', ''],
  ],
});
const linhas = (f: MemoriaTabelas) => f.abas.Categorias!.slice(1).map((l) => l.slice(1, 4));

describe('editar abas sem id (Categorias, ProjetosAreas)', () => {
  it('acha a linha pelo nome, mesmo se a planilha foi reordenada, e grava só o que mudou', async () => {
    const fonte = planilha();
    const repo = new RepositorioPlanilha(fonte);
    await repo.carregar('2026-11-19');
    fonte.abas.Categorias = [fonte.abas.Categorias![0], ...fonte.abas.Categorias!.slice(1).reverse()];
    fonte.gravadas = [];
    await repo.atualizarPorChave('Categorias', { categoria: 'pets', subcategoria: null }, { natureza_padrao: 'fixa', ativa: true });
    expect(linhas(fonte)).toEqual([['Lazer', '', ''], ['Pets', 'Ração', ''], ['Pets', '', 'fixa']]);
    expect(fonte.gravadas.every((g) => g.linha === 4)).toBe(true);
    expect(fonte.abas.Categorias[3][4]).toBe('nota');
  });

  it('renomear pela categoria muda também as subcategorias; repetir não dá erro; nome inexistente dá', async () => {
    const fonte = planilha();
    const repo = new RepositorioPlanilha(fonte);
    for (let i = 0; i < 2; i++) await repo.atualizarPorChave('Categorias', { categoria: 'Pets' }, { categoria: 'Bichos' });
    expect(linhas(fonte).map((l) => l[0])).toEqual(['Bichos', 'Bichos', 'Lazer']);
    await expect(repo.atualizarPorChave('Categorias', { categoria: 'Outra' }, { ativa: false })).rejects.toThrow(/Não achei/);
  });

  it('sem internet vai para a fila e é enviada depois; inserir de novo não duplica', async () => {
    const fonte = planilha();
    const armazem = new ArmazemMemoria();
    const lerAbas = fonte.lerAbas.bind(fonte);
    fonte.lerAbas = async () => { throw new ErroSemConexao(); };
    const fila = new RepositorioComFila(new RepositorioPlanilha(fonte), armazem);
    await fila.atualizarPorChave('Categorias', { categoria: 'Lazer', subcategoria: null }, { categoria: 'Diversão' });
    expect(fila.pendentes).toBe(1);
    fonte.lerAbas = lerAbas;
    const fila2 = new RepositorioComFila(new RepositorioPlanilha(fonte), armazem);
    await fila2.reenviar();
    expect(linhas(fonte)[2][0]).toBe('Diversão');
    await fila2.inserir('Categorias', [{ categoria: 'Viagem', subcategoria: null }]);
    await fila2.inserir('Categorias', [{ categoria: 'Viagem', subcategoria: null }]);
    expect(linhas(fonte).filter((l) => l[0] === 'Viagem')).toHaveLength(1);
  });
});
