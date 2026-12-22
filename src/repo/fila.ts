import type { Base } from '../domain/base';
import type { Registro } from '../domain/linhas';
import type { NomeAba } from '../domain/schema';
import type { Armazem } from './armazem';
import { erroTemporario } from './fonte';
import type { Conhecidos, Repositorio } from './repositorio';

/**
 * Fila offline (SPEC 4.3): escritas que falham por falta de conexão ou
 * sessão expirada ficam guardadas no aparelho e são reenviadas depois,
 * na mesma ordem. A tela mostra "N itens aguardando envio".
 */
export interface Escrita {
  op: 'inserir' | 'atualizar' | 'atualizar_chave';
  aba: NomeAba;
  registros: Registro[];
  em: string;
  /**
   * Como o app conhecia cada registro quando decidiu a edição. Vai junto da escrita
   * para que, mesmo enviada horas depois, ela só grave o que o app mudou.
   */
  antes?: Conhecidos;
  /** Só em `atualizar_chave`: quais linhas mudar (abas sem id). */
  chave?: Registro;
}

const CHAVE = 'fila-escritas';

export class RepositorioComFila implements Repositorio {
  private fila: Escrita[] = [];
  private pronta: Promise<void>;
  private ouvintes = new Set<(n: number) => void>();
  /** Escritas e reenvios saem um de cada vez, na ordem em que foram pedidos. */
  private vez: Promise<unknown> = Promise.resolve();
  /** Conta as escritas pedidas (para saber se houve alguma durante uma leitura). */
  private escritas = 0;

  constructor(private repo: Repositorio, private armazem: Armazem) {
    this.pronta = armazem.ler<Escrita[]>(CHAVE).then((f) => {
      this.fila = f ?? [];
      this.avisar();
    });
  }

  get pendentes() {
    return this.fila.length;
  }

  aoMudarPendentes(f: (n: number) => void) {
    this.ouvintes.add(f);
    f(this.fila.length);
    return () => this.ouvintes.delete(f);
  }

  async carregar(hoje: string): Promise<Base> {
    for (let tentativa = 1; ; tentativa++) {
      await this.reenviar().catch(() => {});
      const antes = this.escritas;
      const base = await this.repo.carregar(hoje);
      // O usuário salvou algo durante a leitura: o que foi lido já está velho, lê de novo.
      if (antes === this.escritas || tentativa === 3) return base;
    }
  }

  inserir(aba: NomeAba, registros: Registro[]) {
    return this.escrever({ op: 'inserir', aba, registros, em: new Date().toISOString() });
  }

  atualizar(aba: NomeAba, registro: Registro) {
    return this.atualizarVarios(aba, [registro]);
  }

  atualizarVarios(aba: NomeAba, registros: Registro[]) {
    if (!registros.length) return Promise.resolve();
    const antes = this.repo.marcar?.(registros);
    return this.escrever({ op: 'atualizar', aba, registros, em: new Date().toISOString(), antes });
  }

  atualizarPorChave(aba: NomeAba, chave: Registro, mudancas: Registro) {
    return this.escrever({ op: 'atualizar_chave', aba, registros: [mudancas], em: new Date().toISOString(), chave });
  }

  versao() {
    return this.repo.versao?.() ?? Promise.resolve(null);
  }

  /** Envia o que está na fila, em ordem. Para no primeiro erro temporário. */
  reenviar(): Promise<void> {
    return this.naVez(() => this.esvaziar());
  }

  private async esvaziar() {
    await this.pronta;
    while (this.fila.length) {
      await this.executar(this.fila[0]);
      this.fila.shift();
      await this.salvar();
    }
  }

  private escrever(e: Escrita) {
    this.escritas++;
    return this.naVez(() => this.escreverAgora(e));
  }

  private async escreverAgora(e: Escrita) {
    await this.pronta;
    if (this.fila.length) {
      // Já há itens esperando: entra no fim para manter a ordem.
      this.fila.push(e);
      await this.salvar();
      await this.esvaziar().catch((err) => {
        if (!erroTemporario(err)) throw err;
      });
      return;
    }
    try {
      await this.executar(e);
    } catch (err) {
      if (!erroTemporario(err)) {
        if (e.antes) this.repo.desmarcar?.(e.antes);
        throw err;
      }
      this.fila.push(e);
      await this.salvar();
    }
  }

  /** Dois reenvios ao mesmo tempo mandariam um item duas vezes e perderiam o seguinte. */
  private naVez<T>(f: () => Promise<T>): Promise<T> {
    const r = this.vez.then(f);
    this.vez = r.catch(() => {});
    return r;
  }

  private async executar(e: Escrita) {
    if (e.op === 'inserir') await this.repo.inserir(e.aba, e.registros);
    else if (e.op === 'atualizar_chave') await this.repo.atualizarPorChave(e.aba, e.chave!, e.registros[0]);
    else await this.repo.atualizarVarios(e.aba, e.registros, e.antes);
  }

  private async salvar() {
    await this.armazem.gravar(CHAVE, this.fila);
    this.avisar();
  }

  private avisar() {
    for (const f of this.ouvintes) f(this.fila.length);
  }
}
