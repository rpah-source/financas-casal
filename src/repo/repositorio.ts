import { montarBase, type Base, type Regravacao } from '../domain/base';
import { lerAba, mesmoCampo, mesmoValor, montarLinha, paraCelula, type AbaLida, type Registro } from '../domain/linhas';
import { aba as specAba, ABAS, NOMES_ABAS, type NomeAba } from '../domain/schema';
import { normalizar, type Celula } from '../domain/valores';
import type { CelulaParaGravar, FonteTabelas } from './fonte';

/**
 * Repositório (SPEC 4.2): carrega a planilha inteira, devolve o modelo e
 * faz as escritas (append para novos, regravação localizada por id para edições).
 */
export interface Repositorio {
  carregar(hoje: string): Promise<Base>;
  inserir(aba: NomeAba, registros: Registro[]): Promise<void>;
  atualizar(aba: NomeAba, registro: Registro): Promise<void>;
  /**
   * Várias edições com uma leitura da coluna id e uma escrita. Só grava as células
   * que mudaram em relação a `antes` (de `marcar`); sem ele, chama `marcar` na hora.
   */
  atualizarVarios(aba: NomeAba, registros: Registro[], antes?: Conhecidos): Promise<void>;
  /**
   * Edita linhas de uma aba sem `id` (Categorias, ProjetosAreas): acha todas em que as
   * colunas de `chave` batem e grava só as células de `mudancas`.
   */
  atualizarPorChave(aba: NomeAba, chave: Registro, mudancas: Registro): Promise<void>;
  /**
   * Anota que o app passou a conhecer estes registros assim e devolve como os
   * conhecia antes. É síncrono: duas edições seguidas do mesmo registro (mesmo sem
   * internet) se comparam uma com a outra, na ordem em que foram feitas.
   */
  marcar?(registros: Registro[]): Conhecidos;
  /** A escrita falhou de vez: volta ao que `marcar` devolveu. */
  desmarcar?(antes: Conhecidos): void;
  /** Versão atual da planilha (muda a cada escrita, de qualquer fonte). */
  versao?(): Promise<string | null>;
}

/**
 * Um registro como o app o conhecia (por nome de coluna) antes de uma edição.
 * Comparar com ele diz o que a edição mudou de verdade.
 */
export type Conhecidos = Record<string, Registro>;

const mesmoNome = (a: unknown, b: unknown) => normalizar(String(a ?? '')) === normalizar(String(b ?? ''));

export class RepositorioPlanilha implements Repositorio {
  private cabecalhos: Partial<Record<NomeAba, string[]>> = {};
  /** Cada registro (por id) como o app o conhece: última leitura mais as próprias edições. */
  private conhecidos = new Map<string, Registro>();

  constructor(private fonte: FonteTabelas, private agora: () => string = () => new Date().toISOString()) {}

  async carregar(hoje: string): Promise<Base> {
    let cru = await this.fonte.lerAbas(NOMES_ABAS);
    const faltam = ABAS.filter((a) => !cru[a.nome]?.[0]?.length || !this.temTodasColunas(a.nome, cru[a.nome]![0]));
    if (faltam.length) {
      const atuais: Partial<Record<NomeAba, string[]>> = {};
      for (const a of faltam) atuais[a.nome] = (cru[a.nome]?.[0] ?? []).map(String);
      await this.fonte.garantirEstrutura(faltam, atuais);
      cru = await this.fonte.lerAbas(NOMES_ABAS);
    }

    const agora = this.agora();
    const lidas: Partial<Record<NomeAba, AbaLida>> = {};
    for (const nome of NOMES_ABAS) {
      lidas[nome] = lerAba(specAba(nome), cru[nome] ?? [[]], agora);
      this.cabecalhos[nome] = lidas[nome]!.cabecalho;
    }
    const { base, regravar } = montarBase(lidas, hoje);

    this.conhecidos.clear();
    for (const nome of NOMES_ABAS) this.marcar(lidas[nome]!.linhas.map((l) => l.registro));
    if (regravar.length) await this.regravar(regravar);
    return base;
  }

  async inserir(aba: NomeAba, registros: Registro[]): Promise<void> {
    this.marcar(registros);
    const cab = await this.cabecalho(aba);
    const temId = Boolean(specAba(aba).prefixo);
    let novos = registros;
    if (temId) {
      // Idempotente: se a escrita já tinha chegado (ex.: resposta perdida), não duplica.
      const ids = new Set((await this.fonte.lerColuna(aba, cab.indexOf('id'))).map(String));
      novos = registros.filter((r) => !ids.has(String(r.id)));
    }
    const colunasChave = specAba(aba).chave;
    if (colunasChave) {
      const { linhas } = await this.lerAgora(aba);
      novos = registros.filter((r) => !linhas.some((l) => colunasChave.every((c) => mesmoNome(l.registro[c], r[c]))));
    }
    if (!novos.length) return;
    await this.fonte.anexar(aba, novos.map((r) => montarLinha(cab, r)));
  }

  async atualizar(aba: NomeAba, registro: Registro): Promise<void> {
    return this.atualizarVarios(aba, [registro]);
  }

  async atualizarVarios(aba: NomeAba, registros: Registro[], antes: Conhecidos = this.marcar(registros)): Promise<void> {
    if (!registros.length) return;
    const cab = await this.cabecalho(aba);
    // SPEC 5: relê a coluna id antes de editar, porque o usuário pode ter ordenado a planilha.
    const ids = await this.fonte.lerColuna(aba, cab.indexOf('id'));
    const celulas = registros.flatMap((registro) => {
      const id = String(registro.id);
      const pos = ids.findIndex((v, i) => i > 0 && String(v) === id);
      if (pos < 0) throw new Error(`Não achei o registro ${id} na aba ${aba}`);
      return celulasDoRegistro(cab, registro, pos + 1, (coluna) => !antes[id] || !mesmoCampo(antes[id][coluna], registro[coluna]));
    });
    await this.fonte.gravarCelulas(aba, celulas);
  }

  async atualizarPorChave(aba: NomeAba, chave: Registro, mudancas: Registro): Promise<void> {
    const { cabecalho, linhas } = await this.lerAgora(aba);
    const bate = (r: Registro, k: Registro) => Object.keys(k).every((c) => mesmoNome(r[c], k[c]));
    const achadas = linhas.filter((l) => bate(l.registro, chave));
    if (!achadas.length) {
      // Reenvio de uma troca de nome que já tinha chegado: nada a fazer.
      if (linhas.some((l) => bate(l.registro, { ...chave, ...mudancas }))) return;
      throw new Error(`Não achei "${Object.values(chave).filter(Boolean).join(' › ')}" na aba ${aba}`);
    }
    await this.fonte.gravarCelulas(aba, achadas.flatMap((l) =>
      celulasDoRegistro(cabecalho, mudancas, l.linha, (coluna, i) => !mesmoValor(l.bruta[i], paraCelula(mudancas[coluna] ?? null)))));
  }

  private async lerAgora(aba: NomeAba): Promise<AbaLida> {
    const cru = await this.fonte.lerAbas([aba]);
    return lerAba(specAba(aba), cru[aba] ?? [[]], this.agora());
  }

  marcar(registros: Registro[]): Conhecidos {
    const antes: Conhecidos = {};
    for (const r of registros) {
      const id = String(r.id ?? '');
      if (!id) continue;
      const conhecido = this.conhecidos.get(id);
      if (conhecido) antes[id] = conhecido;
      this.conhecidos.set(id, { ...conhecido, ...r });
    }
    return antes;
  }

  desmarcar(antes: Conhecidos) {
    for (const [id, r] of Object.entries(antes)) this.conhecidos.set(id, r);
  }

  versao() {
    return this.fonte.versao();
  }

  private async regravar(itens: Regravacao[]) {
    const porAba = new Map<NomeAba, Regravacao[]>();
    for (const it of itens) porAba.set(it.aba, [...(porAba.get(it.aba) ?? []), it]);
    for (const [aba, lista] of porAba) {
      const cab = this.cabecalhos[aba]!;
      // Linhas que já tinham id: confirma a posição relendo a coluna id.
      const idxId = cab.indexOf('id');
      const ids = idxId >= 0 ? await this.fonte.lerColuna(aba, idxId) : [];
      const gravar = lista.flatMap((it) => {
        const idOriginal = idxId >= 0 ? String(it.bruta[idxId] ?? '') : '';
        let linha = it.linha;
        if (idOriginal) {
          const pos = ids.findIndex((v, i) => i > 0 && String(v) === idOriginal);
          if (pos >= 0) linha = pos + 1;
        }
        return celulasDoRegistro(cab, it.registro, linha, (coluna, i) => !mesmoValor(it.bruta[i], paraCelula(it.registro[coluna] ?? null)));
      });
      await this.fonte.gravarCelulas(aba, gravar);
    }
  }

  private temTodasColunas(aba: NomeAba, cabecalho: Celula[]) {
    const tem = new Set(cabecalho.map((c) => String(c ?? '').trim().toLowerCase()));
    return specAba(aba).colunas.every((c) => tem.has(c.nome));
  }

  private async cabecalho(aba: NomeAba): Promise<string[]> {
    if (!this.cabecalhos[aba]) {
      const cru = await this.fonte.lerAbas([aba]);
      this.cabecalhos[aba] = (cru[aba]?.[0] ?? []).map((c) => String(c ?? ''));
    }
    return this.cabecalhos[aba]!;
  }
}

/** Células do registro que precisam ser gravadas (colunas que o app não conhece ficam de fora). */
function celulasDoRegistro(
  cabecalho: string[],
  registro: Registro,
  linha: number,
  mudou: (coluna: string, indice: number) => boolean,
): CelulaParaGravar[] {
  return cabecalho.flatMap((nome, i) => {
    const coluna = nome.trim().toLowerCase();
    if (!coluna || !(coluna in registro) || !mudou(coluna, i)) return [];
    return [{ linha, coluna: i, valor: paraCelula(registro[coluna] ?? null) }];
  });
}
