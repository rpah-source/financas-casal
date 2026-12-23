import { criarBase, type IdsBase } from '../bootstrap/bootstrap';
import { googleConfigurado } from '../config';
import type { Base } from '../domain/base';
import { diffDias, hojeSP } from '../domain/dates';
import { lerParametro, lerParametroNumero, lerPessoas } from '../domain/parametros';
import { planilhaDemo } from '../demo/planilhaDemo';
import { SessaoGoogle } from '../google/auth';
import { criarClienteGoogle } from '../google/http';
import { escolherNoDrive, type TipoEscolha } from '../google/picker';
import { ArmazemMemoria, criarArmazem, type Armazem } from '../repo/armazem';
import { RepositorioComFila } from '../repo/fila';
import { ErroSemConexao, ErroSessao } from '../repo/fonte';
import type { ItemIndice } from '../domain/indice';
import { criarLancamento, duplicarLancamento, type NovoLancamento } from '../domain/lancamento';
import { gerarParcelasDivida, gerarPrevistos } from '../domain/recorrencias';
import { casarComPrevisto, procurarPrevisto, sugerirPrevisto } from '../domain/casamento';
import { statusInicial } from '../domain/status';
import { comTag, itensAutomaticos, planejarAceiteAutomatico, previstosReservados, TAG_CLAUDE, type PlanoAutomatico } from '../domain/importacao/automatico';
import {
  cicloDaCompra, cicloDaImportacao, criarParcelamento, faturaDaImportacao, faturaParaPagamento, obterFatura, recalcularFatura, religarPagamentos,
  sincronizarFaturas, type Fatura,
} from '../domain/faturas';
import type { Lancamento } from '../domain/types';
import { aplicarMudancas, soMudancas, type Registro } from '../domain/linhas';
import { novoId } from '../domain/ids';
import { lerIndice } from '../google/indice';
import { assinaturaConta, contaNoPreambulo, type ArquivoLido } from '../domain/importacao/tipos';
import { lerOFX } from '../domain/importacao/ofx';
import { acharTabela, detectarPerfil, lerCSV, separarCSV, type PerfilCSV } from '../domain/importacao/csv';
import { lerTexto } from '../domain/importacao/texto';
import { atualizarComImportado, conciliar } from '../domain/importacao/conciliacao';
import { importacaoDoItem, lancamentoDaCaixa, previaCaixa, type PreviaCaixa } from '../domain/importacao/caixa';
import { regraCasa } from '../domain/regras';
import { completarParcelasDaFatura } from '../domain/parcelasFatura';
import { baixarParcelasPagas, criarDivida, type NovaDivida } from '../domain/dividas';
import { CATEGORIA_EMPRESTIMO } from '../domain/categoriasPadrao';
import { descricaoParaSegundoCerebro, nomeArquivoImportado, nomeComprovante, pastaDoComprovante } from '../domain/arquivos';
import type { Categoria, Conta, Pessoa, RegistroGenerico } from '../domain/types';
import { novaRecorrencia, planejarEdicaoRecorrencia, planejarPausa, validarRecorrencia, type CamposRecorrencia, type PlanoRecorrencia } from '../domain/editarRecorrencia';
import { planejarCiclo } from '../domain/editarCartao';
import { mesmaCategoria, planejarRenomear, validarCategoria } from '../domain/editarCategorias';
import { apelidosAoRenomear, validarConta } from '../domain/editarConta';
import { linhasNovas, type MudancaParametro } from '../domain/vigencia';
import { normalizar } from '../domain/valores';
import { MemoriaTabelas } from '../repo/memoria';
import { RepositorioPlanilha } from '../repo/repositorio';
import { SheetsTabelas } from '../repo/sheets';
import { GoogleDriveStorage, MemoryStorage, type DriveStorage } from '../storage/drive';

/**
 * Estado do app: modo (demonstração ou Google), dados carregados, fila de
 * envio e o assistente de primeira execução (SPEC 4.4).
 */
export type Modo = 'demo' | 'google';

export interface Estado {
  modo: Modo;
  hoje: string;
  base: Base | null;
  carregando: boolean;
  /** Mensagem neutra para o usuário quando algo falhou. */
  aviso: string | null;
  /** Token expirou e o Safari pediu um toque: mostrar "Entrar de novo". */
  precisaEntrarDeNovo: boolean;
  pendentes: number;
  ids: Partial<IdsBase> | null;
  /** Os dados na tela vieram do cache do aparelho (ainda atualizando). */
  doCache: boolean;
  /** Projetos e áreas (do índice do segundo cérebro ou da aba ProjetosAreas). */
  projetosAreas: ItemIndice[];
  /** Resumo da última importação desta sessão (para a tela Revisar). */
  ultimaImportacao: ResumoImportacao | null;
}

export interface ResumoImportacao {
  importacaoId: string;
  contaId: string;
  faturaId: string | null;
  linhas: number;
  casados: number;
  sugeridos: number;
  novos: number;
  ignorados: number;
  ignoradasNoArquivo: number;
  naoEncontrados: string[];
  doc: string | null;
  total?: number;
}

export interface DadosImportacao {
  lido: ArquivoLido | null; // null = PDF (só salva e liga)
  contaId: string;
  vencimento?: string | null;
  original: { nome: string; ext: string; mimeType: string; conteudo: Blob };
  lembrarContaExterna?: string;
  /** Fatura antiga que já foi paga: compras entram como realizadas. */
  jaPaga?: boolean;
}

const CHAVE_IDS = 'fc.ids';

export class App {
  estado: Estado;
  private ouvintes = new Set<() => void>();
  private sessao = new SessaoGoogle();
  private armazem: Armazem = criarArmazem();
  private repo: RepositorioComFila | null = null;
  private google = criarClienteGoogle(() => this.sessao.obterToken());
  /** Versão da planilha (Drive `modifiedTime`) dos dados que estão na tela. */
  private versaoCarregada: string | null = null;
  private leitura: { repo: RepositorioComFila | null; fim: Promise<void> } | null = null;
  /** Operações longas em andamento (ex.: importar): não recarregar no meio delas. */
  private ocupado = 0;
  private ultimaConferencia = 0;

  constructor() {
    const demoForcado = new URLSearchParams(location.search).get('demo') === '1';
    const modo: Modo =
      !demoForcado && googleConfigurado() && (this.sessao.logado || this.sessao.jaEntrou) ? 'google' : 'demo';
    this.estado = {
      modo,
      hoje: hojeSP(),
      base: null,
      carregando: true,
      aviso: null,
      precisaEntrarDeNovo: false,
      pendentes: 0,
      ids: lerIds(),
      doCache: false,
      projetosAreas: [],
      ultimaImportacao: null,
    };
    window.addEventListener('online', () => void this.reenviar());
    // Voltar ao app (trocar de aplicativo, desbloquear o iPhone): confere se a planilha
    // mudou por fora (segundo cérebro, edição à mão) e recarrega se for o caso.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.conferirMudancas();
    });
    window.addEventListener('pageshow', (e) => {
      if ((e as PageTransitionEvent).persisted) void this.conferirMudancas();
    });
  }

  get podeUsarGoogle() {
    return googleConfigurado();
  }

  assinar(f: () => void) {
    this.ouvintes.add(f);
    return () => this.ouvintes.delete(f);
  }

  private set(p: Partial<Estado>) {
    this.estado = { ...this.estado, ...p };
    for (const f of this.ouvintes) f();
  }

  /** Abre o app: mostra o cache na hora (SPEC 10.1, 2 s) e atualiza em seguida. */
  async iniciar() {
    if (this.estado.modo === 'demo') {
      const fonte = new MemoriaTabelas(planilhaDemo(this.estado.hoje));
      this.usarRepositorio(new RepositorioPlanilha(fonte));
    } else if (this.estado.ids?.planilha) {
      const repo = new RepositorioPlanilha(new SheetsTabelas(this.estado.ids.planilha, this.google));
      this.usarRepositorio(repo);
      const cache = await this.armazem.ler<Base>(`base:${this.estado.ids.planilha}`).catch(() => undefined);
      // O cache aparece na hora (SPEC 10.1) e é sempre substituído pela leitura da planilha logo abaixo.
      if (cache) {
        // Editar antes de a leitura terminar também só grava o que mudou em relação ao que está na tela.
        repo.marcar(registrosComId(cache));
        this.set({ base: cache, doCache: true });
      }
    } else {
      this.set({ carregando: false });
      return;
    }
    await this.carregar();
  }

  private usarRepositorio(repo: RepositorioPlanilha) {
    const armazem = this.estado.modo === 'demo' ? new ArmazemMemoria() : this.armazem;
    this.repo = new RepositorioComFila(repo, armazem);
    this.repo.aoMudarPendentes((n) => this.set({ pendentes: n }));
  }

  /** Lê a planilha de novo. Se já há uma leitura desta planilha em andamento, espera por ela. */
  carregar(): Promise<void> {
    const repo = this.repo;
    if (this.leitura && this.leitura.repo === repo) return this.leitura.fim;
    const leitura = { repo, fim: this.carregarAgora().finally(() => { if (this.leitura === leitura) this.leitura = null; }) };
    this.leitura = leitura;
    return leitura.fim;
  }

  /** Roda uma operação longa sem que uma releitura da planilha entre no meio. */
  private async semRecarregar<T>(f: () => Promise<T>): Promise<T> {
    this.ocupado++;
    try {
      await this.leitura?.fim;
      return await f();
    } finally {
      this.ocupado--;
    }
  }

  /** "Puxar para atualizar": envia o que estiver na fila e lê tudo de novo. */
  async recarregar() {
    if (this.ocupado) return;
    await this.carregar(); // envia a fila antes de ler
  }

  /**
   * Ao voltar ao app: compara a versão da planilha com a dos dados na tela e
   * recarrega se mudou (ou se o dia virou). Custa uma chamada pequena ao Drive.
   */
  async conferirMudancas(minimoMs = 15_000) {
    const repo = this.repo;
    if (!repo || this.leitura || this.ocupado || this.estado.modo !== 'google' || this.estado.precisaEntrarDeNovo) return;
    if (Date.now() - this.ultimaConferencia < minimoMs) return;
    this.ultimaConferencia = Date.now();
    try {
      await this.reenviar();
      const viradaDoDia = hojeSP() !== this.estado.hoje;
      if (viradaDoDia) this.set({ hoje: hojeSP() });
      const atual = await repo.versao();
      if (this.repo !== repo || this.ocupado) return;
      if (viradaDoDia || atual === null || atual !== this.versaoCarregada) await this.carregar();
    } catch (e) {
      this.tratarErro(e);
    }
  }

  private async carregarAgora() {
    const repo = this.repo;
    if (!repo) return;
    this.set({ carregando: true, aviso: null, hoje: hojeSP() });
    try {
      // Versão lida ANTES dos dados: uma mudança durante a leitura faz a próxima conferência recarregar.
      const versao = await repo.versao().catch(() => null);
      const base = await repo.carregar(this.estado.hoje);
      if (this.repo !== repo) return; // trocou de planilha ou saiu durante a leitura
      this.versaoCarregada = versao;
      this.set({ base, carregando: false, doCache: false, precisaEntrarDeNovo: false });
      void this.prepararProjetosAreas();
      await this.gerarPrevistos();
      await this.sincronizarCartoes();
      await this.completarParcelas();
      await this.aceitarAutomatico();
      await this.religarPagamentos();
      if (this.estado.modo === 'google' && this.estado.ids?.planilha) {
        await this.armazem.gravar(`base:${this.estado.ids.planilha}`, base).catch(() => {});
      }
    } catch (e) {
      if (this.repo === repo) this.tratarErro(e);
    }
  }

  // ---------- Projetos e áreas (SPEC 4.5 a) ----------

  private chaveIndice() {
    return `fc.indice:${this.estado.ids?.indice ?? ''}`;
  }

  private async prepararProjetosAreas() {
    const base = this.estado.base;
    if (!base) return;
    if (this.estado.modo === 'google' && this.estado.ids?.indice) {
      try {
        const cache = JSON.parse(localStorage.getItem(this.chaveIndice()) ?? 'null') as ItemIndice[] | null;
        // Lista vazia no cache não vale: relê o índice (pode ter sido erro de leitura).
        if (cache && cache.length) {
          this.set({ projetosAreas: cache });
          return;
        }
      } catch {
        // sem cache
      }
      await this.atualizarListas();
      return;
    }
    // Sem índice: usa a aba local ProjetosAreas (5.10).
    const locais: ItemIndice[] = base.projetosAreas
      .filter((r) => r.ativo !== false && r.nome)
      .map((r) => ({
        nome: String(r.nome),
        tipo: r.tipo === 'projeto' ? 'projeto' : 'area',
        id: (r.id_indice as string) || null,
        pastaId: null,
      }));
    this.set({ projetosAreas: locais });
  }

  /** Botão "Atualizar listas": relê o índice. */
  async atualizarListas() {
    const base = this.estado.base;
    const indice = this.estado.ids?.indice;
    if (!base || !indice || this.estado.modo !== 'google') return this.prepararProjetosAreas();
    await this.acao(async () => {
      const itens = await lerIndice(this.google, indice, base.parametros, this.estado.hoje);
      if (!itens.length) throw new Error('Não achei projetos nem áreas ativos no índice. Confira as abas Projetos e Áreas (coluna com o nome e coluna Status).');
      try {
        localStorage.setItem(this.chaveIndice(), JSON.stringify(itens));
      } catch {
        // sem cache
      }
      this.set({ projetosAreas: itens });
    });
  }

  // ---------- Previstos (SPEC 5.3 e 5.6) ----------

  /** Gera previstos das recorrências e parcelas de dívida (mês atual + 2), sem duplicar. */
  async gerarPrevistos() {
    const base = this.estado.base;
    if (!base || !this.repo) return;
    const cortes = lerParametro(base.parametros, 'semana.cortes', this.estado.hoje) || undefined;
    const novos = [
      ...gerarPrevistos({ recorrencias: base.recorrencias, lancamentos: base.lancamentos, contas: base.contas, hoje: this.estado.hoje, cortes }),
      ...gerarParcelasDivida({ dividas: base.dividas, lancamentos: base.lancamentos, hoje: this.estado.hoje }),
    ];
    if (!novos.length) return;
    this.mudarLancamentos((ls) => [...ls, ...novos]);
    await this.escrever(() => this.repo!.inserir('Lancamentos', novos as unknown as Registro[])).catch(() => {});
  }

  // ---------- Lançamentos ----------

  /** Monta o lançamento e procura um previsto parecido (SPEC 8.1). Não grava nada. */
  prepararLancamento(n: NovoLancamento, regraId?: string | null): { lancamento: Lancamento; previsto: Lancamento | null } {
    const base = this.estado.base;
    if (!base) throw new Error('Os dados ainda não carregaram');
    const lancamento = criarLancamento(n, { contas: base.contas, categorias: base.categorias, hoje: this.estado.hoje });
    const janelaDias = lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5);
    const procura = { novo: lancamento, lancamentos: base.lancamentos, recorrencias: base.recorrencias, regras: base.regras, regraId, janelaDias };
    const previsto = procurarPrevisto(procura) ?? sugerirPrevisto(procura);
    return { lancamento, previsto };
  }

  /** "É a Faxina prevista de sexta?" → Sim: atualiza o previsto no lugar (SPEC 6.2). */
  async casarComPrevisto(previsto: Lancamento, novo: Lancamento): Promise<Lancamento> {
    const base = this.estado.base!;
    const casado = casarComPrevisto(previsto, novo, { contas: base.contas, hoje: this.estado.hoje });
    await this.editar(casado);
    return casado;
  }

  /** "Isso aconteceu?" (SPEC 6.2): sim, não ou adiar. */
  async resolverVencido(l: Lancamento, resposta: 'sim' | 'nao' | 'adiar') {
    l = this.atual(l);
    const base = this.estado.base!;
    if (resposta === 'sim') {
      const tipoConta = base.contas.find((c) => c.id === l.conta_id)?.tipo;
      await this.editar({ ...l, status: statusInicial({ tipo: l.tipo, tipoConta, data: l.data_caixa, hoje: this.estado.hoje }) });
    } else if (resposta === 'nao') {
      await this.editar({ ...l, status: 'cancelado' });
    } else {
      await this.editar({ ...l, data_competencia: this.estado.hoje, data_caixa: this.estado.hoje });
    }
  }

  // ---------- Ajustes (SPEC 10.6) ----------

  /** Semana, margem e nomes: uma linha nova em Parametros, valendo a partir de `desde`. */
  mudarParametros(mudancas: MudancaParametro[], desde: string) {
    return this.semRecarregar(async () => {
      const novas = linhasNovas(this.estado.base!.parametros, mudancas, desde);
      if (!novas.length) return;
      this.mudarBase((b) => ({ parametros: [...b.parametros, ...novas] }));
      await this.escrever(() => this.repo!.inserir('Parametros', novas as unknown as Registro[]));
    });
  }

  /** Fechamento e vencimento de um cartão, com as faturas abertas que mudam junto. */
  mudarCicloCartao(cartaoId: string, fechamento: number, vencimento: number, desde: string) {
    return this.semRecarregar(async () => {
      const b = this.estado.base!;
      const p = planejarCiclo({
        cartaoId, fechamento, vencimento, desde, hoje: this.estado.hoje, contas: b.contas, parametros: b.parametros,
        faturas: b.faturas, lancamentos: b.lancamentos, agora: new Date().toISOString(),
      });
      if (!p.parametros.length) return;
      this.mudarBase((x) => ({
        parametros: [...x.parametros, ...p.parametros],
        faturas: [...trocar(x.faturas, p.faturasAlteradas), ...p.faturasNovas],
        lancamentos: trocar(x.lancamentos, p.lancamentos),
      }));
      await this.escrever(async () => {
        await this.repo!.inserir('Parametros', p.parametros as unknown as Registro[]);
        if (p.faturasNovas.length) await this.repo!.inserir('Faturas', p.faturasNovas as unknown as Registro[]);
        await this.repo!.atualizarVarios('Faturas', p.faturasAlteradas as unknown as Registro[]);
        await this.repo!.atualizarVarios('Lancamentos', p.lancamentos as unknown as Registro[]);
      });
    });
  }

  /** Cria (sem `conta`) ou edita uma conta. Devolve o id. */
  salvarConta(conta: Conta | null, campos: Partial<Conta> & Pick<Conta, 'nome' | 'tipo'>): Promise<string> {
    return this.semRecarregar(async () => {
      const b = this.estado.base!;
      const erro = validarConta(campos, b.contas, conta?.id);
      if (erro) throw new Error(erro);
      const agora = new Date().toISOString();
      const nome = campos.nome.trim();
      const paraPlanilha = (c: Partial<Conta>) => ({ ...c, ...(c.apelidos ? { apelidos: c.apelidos.join(', ') } : {}) }) as unknown as Registro;
      if (!conta) {
        const nova: Conta = {
          apelidos: [], saldo_inicial: 0, data_saldo_inicial: this.estado.hoje, cor: null, ativa: true,
          ordem: Math.max(0, ...b.contas.map((c) => Number(c.ordem ?? 0))) + 1,
          ...campos, nome, id: novoId('cta'), excluido: false, criado_em: agora, atualizado_em: agora,
        };
        this.mudarBase((x) => ({ contas: [...x.contas, nova] }));
        await this.escrever(() => this.repo!.inserir('Contas', [paraPlanilha(nova)]));
        return nova.id;
      }
      const mudancas = {
        ...soMudancas(conta, { ...campos, nome, apelidos: apelidosAoRenomear(campos.apelidos ?? conta.apelidos, conta.nome, nome) }),
        atualizado_em: agora,
      };
      this.mudarBase((x) => ({ contas: x.contas.map((c) => (c.id === conta.id ? { ...c, ...mudancas } : c)) }));
      await this.escrever(() => this.repo!.atualizar('Contas', paraPlanilha({ id: conta.id, ...mudancas })));
      return conta.id;
    });
  }

  /** Cria (sem `rec`) ou edita uma recorrência, valendo a partir de `desde` (SPEC 5.3). */
  salvarRecorrencia(rec: RegistroGenerico | null, campos: CamposRecorrencia, desde: string) {
    return this.semRecarregar(async () => {
      const erro = validarRecorrencia(campos);
      if (erro) throw new Error(erro);
      const agora = new Date().toISOString();
      const b = this.estado.base!;
      const atual = rec && (b.recorrencias.find((r) => r.id === rec.id) ?? rec);
      // A planilha pode ter recarregado com a folha aberta: o que o usuário não mudou fica como está nela.
      if (rec && atual) campos = { ...campos, ...Object.fromEntries(Object.keys(campos).map((k) => [k, atual[k] ?? null])), ...soMudancas(rec, campos) };
      await this.aplicarRecorrencia(
        atual
          ? planejarEdicaoRecorrencia({ rec: atual, campos, desde, hoje: this.estado.hoje, lancamentos: b.lancamentos, agora })
          : { alteradas: [], novas: [novaRecorrencia(campos, desde, agora)], previstos: [], sucessora: null },
        rec?.id,
      );
    });
  }

  pausarRecorrencia(rec: RegistroGenerico, ativa: boolean) {
    return this.semRecarregar(() =>
      this.aplicarRecorrencia(planejarPausa(rec, ativa, this.estado.base!.lancamentos, this.estado.hoje, new Date().toISOString()), rec.id));
  }

  private async aplicarRecorrencia(p: PlanoRecorrencia, idAntigo: unknown) {
    if (!p.alteradas.length && !p.novas.length) return;
    const agora = new Date().toISOString();
    const regras = p.sucessora
      ? this.estado.base!.regras.filter((r) => r.recorrencia_id && r.recorrencia_id === idAntigo).map((r) => ({ id: r.id, recorrencia_id: p.sucessora, atualizado_em: agora }))
      : [];
    this.mudarBase((b) => ({
      recorrencias: [...trocar(b.recorrencias, p.alteradas), ...p.novas],
      lancamentos: trocar(b.lancamentos, p.previstos),
      regras: trocar(b.regras, regras),
    }));
    await this.escrever(async () => {
      // Primeiro os previstos antigos: se algo falhar no meio, o app recria o que faltar ao abrir.
      await this.repo!.atualizarVarios('Lancamentos', p.previstos as unknown as Registro[]);
      await this.repo!.atualizarVarios('Recorrencias', p.alteradas);
      if (p.novas.length) await this.repo!.inserir('Recorrencias', p.novas);
      await this.repo!.atualizarVarios('Regras', regras);
    });
    await this.gerarPrevistos();
    await this.sincronizarCartoes();
  }

  /** Cria (sem `atual`) ou edita uma categoria; trocar o nome leva junto o que usa o nome antigo. */
  salvarCategoria(atual: Categoria | null, nova: Categoria) {
    return this.semRecarregar(async () => {
      const b = this.estado.base!;
      nova = { ...nova, categoria: nova.categoria.trim(), subcategoria: nova.subcategoria?.trim() || null };
      const erro = validarCategoria(nova, b.categorias, atual);
      if (erro) throw new Error(erro);
      if (!atual) {
        const c = { ...nova, ordem: nova.ordem ?? Math.max(0, ...b.categorias.map((x) => Number(x.ordem ?? 0))) + 1 };
        this.mudarBase((x) => ({ categorias: [...x.categorias, c] }));
        await this.escrever(() => this.repo!.inserir('Categorias', [c as unknown as Registro]));
        return;
      }
      const chave = { categoria: atual.categoria, subcategoria: atual.subcategoria };
      const mudancas: Partial<Categoria> = { natureza_padrao: nova.natureza_padrao, ativa: nova.ativa };
      if (atual.subcategoria) mudancas.subcategoria = nova.subcategoria;
      const renomeouPrincipal = !atual.subcategoria && atual.categoria !== nova.categoria;
      const renomeou = renomeouPrincipal || (atual.subcategoria ?? '') !== (nova.subcategoria ?? '');
      const p = renomeou ? planejarRenomear(b, chave, nova, new Date().toISOString()) : null;
      this.mudarBase((x) => ({
        categorias: x.categorias.map((c) => ({
          ...c,
          ...(mesmaCategoria(c, atual) ? mudancas : {}),
          ...(renomeouPrincipal && normalizar(c.categoria) === normalizar(atual.categoria) ? { categoria: nova.categoria } : {}),
        })),
        ...(p && {
          lancamentos: trocar(x.lancamentos, p.lancamentos), recorrencias: trocar(x.recorrencias, p.recorrencias), regras: trocar(x.regras, p.regras),
          parcelamentos: trocar(x.parcelamentos, p.parcelamentos), caixaEntrada: trocar(x.caixaEntrada, p.caixaEntrada),
        }),
      }));
      await this.escrever(async () => {
        await this.repo!.atualizarPorChave('Categorias', chave as Registro, mudancas as Registro);
        // A principal e todas as subcategorias dela.
        if (renomeouPrincipal) await this.repo!.atualizarPorChave('Categorias', { categoria: atual.categoria }, { categoria: nova.categoria });
        if (!p) return;
        await this.repo!.atualizarVarios('Lancamentos', p.lancamentos as unknown as Registro[]);
        await this.repo!.atualizarVarios('Recorrencias', p.recorrencias);
        await this.repo!.atualizarVarios('Regras', p.regras);
        await this.repo!.atualizarVarios('Parcelamentos', p.parcelamentos);
        await this.repo!.atualizarVarios('CaixaEntrada', p.caixaEntrada);
      });
    });
  }

  /** Edita ou apaga (`excluido`) uma regra de nomes. `regra` = como estava na tela. */
  editarRegra(regra: RegistroGenerico, campos: RegistroGenerico) {
    return this.semRecarregar(async () => {
      const m = { ...soMudancas(regra, campos), id: String(regra.id), atualizado_em: new Date().toISOString() };
      this.mudarBase((b) => ({ regras: trocar(b.regras, [m]) }));
      await this.escrever(() => this.repo!.atualizar('Regras', m));
    });
  }

  /** Projetos e áreas da própria planilha (quando não há índice do segundo cérebro). */
  salvarProjetoArea(atual: RegistroGenerico | null, novo: { nome: string; tipo: 'projeto' | 'area'; ativo: boolean }) {
    return this.semRecarregar(async () => {
      const nome = novo.nome.trim();
      if (!nome) throw new Error('Dê um nome.');
      const mesmo = (r: RegistroGenerico, n: unknown, t: unknown) => normalizar(String(r.nome)) === normalizar(String(n)) && r.tipo === t;
      if (atual) {
        this.mudarBase((b) => ({ projetosAreas: b.projetosAreas.map((r) => (mesmo(r, atual.nome, atual.tipo) ? { ...r, ativo: novo.ativo } : r)) }));
        await this.escrever(() => this.repo!.atualizarPorChave('ProjetosAreas', { nome: atual.nome, tipo: atual.tipo }, { ativo: novo.ativo }));
      } else {
        if (this.estado.base!.projetosAreas.some((r) => mesmo(r, nome, novo.tipo))) throw new Error('Já existe um com esse nome.');
        const r = { nome, tipo: novo.tipo, id_indice: '', ativo: true };
        this.mudarBase((b) => ({ projetosAreas: [...b.projetosAreas, r] }));
        await this.escrever(() => this.repo!.inserir('ProjetosAreas', [r]));
      }
      await this.prepararProjetosAreas();
    });
  }

  private mudarBase(f: (b: Base) => Partial<Base>) {
    const b = this.estado.base;
    if (b) this.set({ base: { ...b, ...f(b) } });
  }

  /** O lançamento como está agora (o da tela pode ser de antes de uma releitura). */
  private atual(l: Lancamento): Lancamento {
    return this.estado.base?.lancamentos.find((x) => x.id === l.id) ?? l;
  }

  private mudarLancamentos(f: (l: Lancamento[]) => Lancamento[]) {
    const base = this.estado.base;
    if (base) this.set({ base: { ...base, lancamentos: f(base.lancamentos) } });
  }

  /** Salva um lançamento novo (SPEC 10.2). Opcionalmente cria a regra de-para sugerida. */
  async lancar(
    n: NovoLancamento | Lancamento,
    extra: {
      regraId?: string | null;
      novaRegra?: Registro | null;
      casarCom?: Lancamento | null;
      /** Compra parcelada no cartão (SPEC 6.3). */
      parcelas?: number | null;
      /** Pagamento de fatura: qual fatura quitar (senão o app escolhe, SPEC 7). */
      faturaId?: string | null;
    } = {},
  ): Promise<Lancamento> {
    const base = this.estado.base;
    if (!base || !this.repo) throw new Error('Os dados ainda não carregaram');
    let l = 'id' in n ? n : criarLancamento(n, { contas: base.contas, categorias: base.categorias, hoje: this.estado.hoje });
    const conta = base.contas.find((c) => c.id === l.conta_id);
    const destino = base.contas.find((c) => c.id === l.conta_destino_id);
    if (extra.casarCom) {
      l = await this.casarComPrevisto(extra.casarCom, l);
    } else if (conta?.tipo === 'cartao' && l.tipo !== 'transferencia') {
      if (l.tipo === 'receita' && (!l.categoria || l.categoria === 'Sem categoria')) l = { ...l, categoria: 'Estorno', natureza: 'nenhuma' };
      if (l.tipo === 'despesa' && (extra.parcelas ?? 1) >= 2) {
        const r = criarParcelamento({ base: l, parcelas: extra.parcelas!, parametros: base.parametros, faturas: base.faturas, hoje: this.estado.hoje });
        this.set({
          base: {
            ...this.estado.base!,
            faturas: [...this.estado.base!.faturas, ...r.faturasNovas],
            parcelamentos: [...this.estado.base!.parcelamentos, r.parcelamento],
            lancamentos: [...this.estado.base!.lancamentos, ...r.lancamentos],
          },
        });
        await this.escrever(async () => {
          if (r.faturasNovas.length) await this.repo!.inserir('Faturas', r.faturasNovas as unknown as Registro[]);
          await this.repo!.inserir('Parcelamentos', [r.parcelamento]);
          await this.repo!.inserir('Lancamentos', r.lancamentos as unknown as Registro[]);
        });
        l = r.lancamentos[0];
      } else {
        const faturaDada = extra.faturaId ? this.estado.base!.faturas.find((f) => f.id === extra.faturaId) : undefined;
        l = faturaDada
          ? { ...l, fatura_id: faturaDada.id, data_caixa: faturaDada.data_vencimento, status: faturaDada.status === 'paga' ? 'realizado' : l.status }
          : await this.ligarAFatura(l);
        this.mudarLancamentos((ls) => [...ls, l]);
        await this.escrever(() => this.repo!.inserir('Lancamentos', [l as unknown as Registro]));
      }
    } else if (l.tipo === 'transferencia' && destino?.tipo === 'cartao') {
      // Pagamento de fatura (SPEC 7): liga à fatura e, se já realizado, quita.
      const faturas = base.faturas;
      const fatura = extra.faturaId
        ? faturas.find((f) => f.id === extra.faturaId)
        : faturaParaPagamento(destino.id, l.valor, l.data_caixa, faturas, base.lancamentos)?.fatura;
      if (fatura) l = { ...l, fatura_id: fatura.id, descricao: l.descricao || `Pagamento da fatura ${destino.nome}` };
      this.mudarLancamentos((ls) => [...ls, l]);
      await this.escrever(() => this.repo!.inserir('Lancamentos', [l as unknown as Registro]));
      if (fatura) await this.recalcularFatura(fatura.id);
    } else {
      this.mudarLancamentos((ls) => [...ls, l]);
      await this.escrever(() => this.repo!.inserir('Lancamentos', [l as unknown as Registro]));
    }
    if (extra.novaRegra) {
      const agora = new Date().toISOString();
      const regra = { id: novoId('reg'), prioridade: 0, vezes_usada: 1, ativa: true, excluido: false, criado_em: agora, atualizado_em: agora, ...extra.novaRegra };
      this.set({ base: { ...this.estado.base!, regras: [...this.estado.base!.regras, regra] } });
      await this.escrever(() => this.repo!.inserir('Regras', [regra]));
    } else if (extra.regraId) {
      const r = this.estado.base!.regras.find((x) => x.id === extra.regraId);
      if (r) {
        const nova = { ...r, vezes_usada: Number(r.vezes_usada ?? 0) + 1, atualizado_em: new Date().toISOString() };
        this.set({ base: { ...this.estado.base!, regras: this.estado.base!.regras.map((x) => (x.id === r.id ? nova : x)) } });
        void this.escrever(() => this.repo!.atualizar('Regras', nova)).catch(() => {});
      }
    }
    return l;
  }

  /**
   * Salva uma edição. `visto` é o lançamento como estava na tela quando a edição
   * começou: se a planilha foi recarregada depois, só entra o que o usuário mudou.
   */
  async editar(l: Lancamento, visto?: Lancamento) {
    const base = this.estado.base!;
    const antes = base.lancamentos.find((x) => x.id === l.id);
    if (visto && antes) l = aplicarMudancas(antes, visto, l);
    let novo: Lancamento = { ...l, atualizado_em: new Date().toISOString() };
    const conta = base.contas.find((c) => c.id === novo.conta_id);
    // Compra no cartão que mudou de data ou de conta: vai para a fatura certa (SPEC 6.3).
    if (
      conta?.tipo === 'cartao' && novo.tipo !== 'transferencia' && !novo.parcelamento_id && !(novo.conciliado && novo.fatura_id) &&
      (!antes || antes.data_competencia !== novo.data_competencia || antes.conta_id !== novo.conta_id || !novo.fatura_id)
    ) {
      novo = await this.ligarAFatura({ ...novo, fatura_id: null });
    } else if (conta && conta.tipo !== 'cartao' && antes && base.contas.find((c) => c.id === antes.conta_id)?.tipo === 'cartao' && novo.tipo !== 'transferencia') {
      novo = { ...novo, fatura_id: null, data_caixa: novo.data_competencia };
    }
    this.mudarLancamentos((ls) => ls.map((x) => (x.id === l.id ? novo : x)));
    await this.escrever(() => this.repo!.atualizar('Lancamentos', novo as unknown as Registro));
    await this.baixarParcelas(antes ? [antes] : [], [novo]);
    // Pagamento de fatura editado/excluído: refaz a situação da fatura.
    const faturasAfetadas = new Set([antes?.fatura_id, novo.fatura_id].filter((x): x is string => Boolean(x)));
    if (novo.tipo === 'transferencia' || antes?.tipo === 'transferencia') {
      for (const id of faturasAfetadas) await this.recalcularFatura(id);
    }
  }

  /** Parcela de dívida que virou realizada: a dívida perde uma parcela restante (SPEC 5.6). */
  private async baixarParcelas(antes: Lancamento[], depois: Lancamento[]) {
    const base = this.estado.base!;
    const alteradas = baixarParcelasPagas(antes, depois, base.dividas);
    if (!alteradas.length) return;
    const porId = new Map(alteradas.map((d) => [d.id, d]));
    this.set({ base: { ...this.estado.base!, dividas: this.estado.base!.dividas.map((d) => porId.get(d.id) ?? d) } });
    await this.escrever(() => this.repo!.atualizarVarios('Dividas', alteradas as Registro[])).catch(() => {});
  }

  /**
   * Cadastra uma dívida (SPEC 5.6) e, se vier de um empréstimo recebido,
   * liga a entrada a ela. As parcelas futuras são geradas como agendadas.
   */
  async criarDivida(n: NovaDivida, emprestimo?: Lancamento | null): Promise<RegistroGenerico> {
    const d = criarDivida(n);
    this.set({ base: { ...this.estado.base!, dividas: [...this.estado.base!.dividas, d] } });
    await this.escrever(() => this.repo!.inserir('Dividas', [d]));
    if (emprestimo) {
      const temCat = this.estado.base!.categorias.some((c) => c.categoria === CATEGORIA_EMPRESTIMO);
      await this.editar({
        ...this.atual(emprestimo),
        divida_id: String(d.id),
        excluir_da_analise: true,
        categoria: temCat ? CATEGORIA_EMPRESTIMO : emprestimo.categoria,
      });
    }
    await this.gerarPrevistos();
    return d;
  }

  /** Liga um empréstimo recebido a uma dívida que já existe. */
  ligarADivida(emprestimo: Lancamento, dividaId: string) {
    return this.editar({ ...this.atual(emprestimo), divida_id: dividaId, excluir_da_analise: true });
  }

  /**
   * Anexa um arquivo (foto, PDF, contrato) a um lançamento (SPEC 8.6). O
   * arquivo vai para o Drive (D70): com outro projeto/área → pasta de Entrada
   * com o bloco [financas] para o segundo cérebro; senão → pasta de faturas e
   * comprovantes. O link entra em `docs`. O app não lê o conteúdo.
   */
  anexar(l: Lancamento, arquivo: File): Promise<Lancamento> {
    return this.semRecarregar(() => this.anexarAgora(l, arquivo));
  }

  private async anexarAgora(l: Lancamento, arquivo: File): Promise<Lancamento> {
    const ids = this.estado.ids ?? {};
    const ext = (arquivo.name.split('.').pop() ?? 'bin').toLowerCase();
    const nome = nomeComprovante({ data: l.data_competencia, descricao: l.descricao || l.categoria || 'Lançamento', valor: l.valor, ext });
    const proj = l.projeto_area ? this.estado.projetosAreas.find((x) => x.nome === l.projeto_area) : undefined;
    const destino = pastaDoComprovante(proj, ids);
    const { outraArea } = destino;
    const pasta = destino.pasta ?? (this.estado.modo === 'demo' ? 'pasta_demo_faturas' : null);
    if (!pasta) throw new Error('Escolha a pasta de faturas e comprovantes em Ajustes.');
    const descricao = outraArea
      ? descricaoParaSegundoCerebro({ destino: proj!.nome, pastaId: proj!.pastaId, lancamentoId: l.id, tipo: 'comprovante' })
      : undefined;
    const enviado = await this.storage().enviarArquivo({ nome, mimeType: arquivo.type || 'application/octet-stream', conteudo: arquivo, paiId: pasta, descricao });
    const atual = this.atual(l); // pode ter mudado durante o envio
    const novo = { ...atual, docs: [atual.docs, enviado.url].filter(Boolean).join(' ') };
    await this.editar(novo);
    return novo;
  }

  /** Liga uma compra/estorno de cartão à fatura certa (criando a fatura se preciso). */
  private async ligarAFatura(l: Lancamento): Promise<Lancamento> {
    const base = this.estado.base!;
    const ciclo = cicloDaCompra(l.conta_id, l.data_competencia, base.parametros);
    if (!ciclo) return l; // sem fechamento/vencimento cadastrados: fica como está
    const { fatura, nova } = obterFatura(base.faturas, l.conta_id, ciclo, this.estado.hoje);
    if (nova) {
      this.set({ base: { ...this.estado.base!, faturas: [...this.estado.base!.faturas, fatura] } });
      await this.escrever(() => this.repo!.inserir('Faturas', [fatura as unknown as Registro]));
    }
    return { ...l, fatura_id: fatura.id, data_caixa: fatura.data_vencimento };
  }

  /** Refaz status da fatura e das compras dela a partir dos pagamentos (SPEC 6.2). */
  private async recalcularFatura(faturaId: string) {
    const base = this.estado.base!;
    const fatura = base.faturas.find((f) => f.id === faturaId);
    if (!fatura) return;
    const r = recalcularFatura(fatura, base.lancamentos, this.estado.hoje);
    const porId = new Map(r.lancamentosAlterados.map((x) => [x.id, x]));
    this.set({
      base: {
        ...base,
        faturas: base.faturas.map((f) => (f.id === faturaId ? r.fatura : f)),
        lancamentos: base.lancamentos.map((x) => porId.get(x.id) ?? x),
      },
    });
    await this.escrever(async () => {
      if (r.fatura !== fatura) await this.repo!.atualizar('Faturas', r.fatura as unknown as Registro);
      await this.repo!.atualizarVarios('Lancamentos', r.lancamentosAlterados as unknown as Registro[]);
    });
  }

  /** Liga pagamentos que ficaram sem fatura e refaz a situação delas (D118). */
  async religarPagamentos() {
    const base = this.estado.base;
    if (!base || !this.repo) return;
    const ligados = religarPagamentos({ faturas: base.faturas, lancamentos: base.lancamentos, hoje: this.estado.hoje });
    if (!ligados.length) return;
    this.mudarLancamentos((ls) => trocar(ls, ligados));
    try {
      await this.escrever(() => this.repo!.atualizarVarios('Lancamentos', ligados as unknown as Registro[]));
      for (const id of new Set(ligados.map((l) => l.fatura_id!))) await this.recalcularFatura(id);
    } catch {
      // Sem conseguir gravar, tenta de novo na próxima abertura.
    }
  }

  /** Registra o pagamento de uma fatura (transferência da conta para o cartão). */
  async pagarFatura(fatura: Fatura, valor: number, contaId: string, data: string): Promise<Lancamento> {
    const base = this.estado.base!;
    const cartao = base.contas.find((c) => c.id === fatura.cartao_id);
    const l = criarLancamento(
      {
        tipo: 'transferencia', valor, descricao: `Pagamento da fatura ${cartao?.nome ?? ''}`.trim(), contaId,
        contaDestinoId: fatura.cartao_id, data, quem: 'casal',
      },
      { contas: base.contas, categorias: base.categorias, hoje: this.estado.hoje },
    );
    return this.lancar(l, { faturaId: fatura.id });
  }

  /** Ajuste de saldo (SPEC 7): corrige a diferença entre o app e o banco. */
  async ajustarSaldo(contaId: string, saldoNoBanco: number, saldoNoApp: number): Promise<Lancamento | null> {
    const dif = Math.round((saldoNoBanco - saldoNoApp) * 100) / 100;
    if (Math.abs(dif) < 0.01) return null;
    const base = this.estado.base!;
    const l = criarLancamento(
      { tipo: 'ajuste', valor: Math.abs(dif), descricao: 'Ajuste de saldo', contaId, data: this.estado.hoje, quem: 'casal' },
      { contas: base.contas, categorias: base.categorias, hoje: this.estado.hoje },
    );
    return this.lancar({ ...l, sinal: dif > 0 ? ('+' as const) : ('-' as const), excluir_da_analise: true, natureza: 'nenhuma' });
  }

  /** Ao abrir: liga compras de cartão às faturas e fecha as que já fecharam. */
  async sincronizarCartoes() {
    const base = this.estado.base;
    if (!base || !this.repo) return;
    const s = sincronizarFaturas({ contas: base.contas, faturas: base.faturas, lancamentos: base.lancamentos, parametros: base.parametros, hoje: this.estado.hoje });
    if (!s.faturasNovas.length && !s.faturasAlteradas.length && !s.lancamentosAlterados.length) return;
    const fat = new Map(s.faturasAlteradas.map((f) => [f.id, f]));
    const lan = new Map(s.lancamentosAlterados.map((l) => [l.id, l]));
    this.set({
      base: {
        ...base,
        faturas: [...base.faturas.map((f) => fat.get(f.id) ?? f), ...s.faturasNovas],
        lancamentos: base.lancamentos.map((l) => lan.get(l.id) ?? l),
      },
    });
    await this.escrever(async () => {
      if (s.faturasNovas.length) await this.repo!.inserir('Faturas', s.faturasNovas as unknown as Registro[]);
      if (s.faturasAlteradas.length) await this.repo!.atualizarVarios('Faturas', s.faturasAlteradas as unknown as Registro[]);
      if (s.lancamentosAlterados.length) await this.repo!.atualizarVarios('Lancamentos', s.lancamentosAlterados as unknown as Registro[]);
    }).catch(() => {});
  }

  /**
   * Parcelas vistas na fatura ("Loja 3/12", D97): junta as da mesma compra e
   * cria as seguintes como previstas, uma em cada fatura futura.
   */
  async completarParcelas() {
    const base = this.estado.base;
    if (!base || !this.repo) return;
    const r = completarParcelasDaFatura({
      lancamentos: base.lancamentos, parcelamentos: base.parcelamentos, faturas: base.faturas,
      contas: base.contas, parametros: base.parametros, hoje: this.estado.hoje,
    });
    if (!r.alterados.length && !r.novos.length) return;
    const alt = new Map(r.alterados.map((l) => [l.id, l]));
    this.set({
      base: {
        ...base,
        faturas: [...base.faturas, ...r.faturasNovas],
        parcelamentos: [...base.parcelamentos, ...r.parcelamentosNovos],
        lancamentos: [...base.lancamentos.map((l) => alt.get(l.id) ?? l), ...r.novos],
      },
    });
    await this.escrever(async () => {
      if (r.faturasNovas.length) await this.repo!.inserir('Faturas', r.faturasNovas as unknown as Registro[]);
      if (r.parcelamentosNovos.length) await this.repo!.inserir('Parcelamentos', r.parcelamentosNovos);
      if (r.alterados.length) await this.repo!.atualizarVarios('Lancamentos', r.alterados as unknown as Registro[]);
      if (r.novos.length) await this.repo!.inserir('Lancamentos', r.novos as unknown as Registro[]);
    }).catch(() => {});
  }

  /**
   * Exclusão lógica (SPEC 5): nunca apaga a linha. Previsto de recorrência
   * vira "cancelado" (pulado), senão a recorrência o criaria de novo.
   * Parcela de compra parcelada: exclui a compra inteira (todas as parcelas).
   */
  async excluir(l: Lancamento) {
    if (l.recorrencia_id && l.status === 'previsto') return this.editar({ ...this.atual(l), status: 'cancelado' });
    if (l.parcelamento_id) return this.marcarParcelamento(l.parcelamento_id, true);
    return this.editar({ ...this.atual(l), excluido: true });
  }

  /** Desfaz a exclusão (ou o cancelamento) devolvendo a versão anterior. */
  async desfazerExclusao(l: Lancamento) {
    if (l.parcelamento_id) return this.marcarParcelamento(l.parcelamento_id, false);
    return this.editar({ ...this.atual(l), excluido: false, status: l.status });
  }

  private async marcarParcelamento(parcelamentoId: string, excluido: boolean) {
    const base = this.estado.base!;
    const agora = new Date().toISOString();
    const parcelas = base.lancamentos.filter((x) => x.parcelamento_id === parcelamentoId).map((x) => ({ ...x, excluido, atualizado_em: agora }));
    const par = base.parcelamentos.find((x) => x.id === parcelamentoId);
    const ids = new Set(parcelas.map((x) => x.id));
    this.set({
      base: {
        ...base,
        lancamentos: base.lancamentos.map((x) => (ids.has(x.id) ? parcelas.find((p) => p.id === x.id)! : x)),
        parcelamentos: base.parcelamentos.map((x) => (x.id === parcelamentoId ? { ...x, excluido, atualizado_em: agora } : x)),
      },
    });
    await this.escrever(async () => {
      await this.repo!.atualizarVarios('Lancamentos', parcelas as unknown as Registro[]);
      if (par) await this.repo!.atualizar('Parcelamentos', { ...par, excluido, atualizado_em: agora });
    });
  }

  async duplicar(l: Lancamento): Promise<Lancamento> {
    const base = this.estado.base!;
    const d = duplicarLancamento(l, { contas: base.contas, hoje: this.estado.hoje });
    this.mudarLancamentos((ls) => [...ls, d]);
    await this.escrever(() => this.repo!.inserir('Lancamentos', [d as unknown as Registro]));
    return d;
  }

  /** Escrita com tratamento de erro: falhas de conexão já ficam na fila. */
  private async escrever(f: () => Promise<void>) {
    try {
      await f();
    } catch (e) {
      this.tratarErro(e);
      throw e;
    }
  }

  // ---------- Importação (SPEC 8.2 a 8.5) ----------

  private storage(): DriveStorage {
    if (this.estado.modo === 'google') return new GoogleDriveStorage(this.google);
    return (this.storageDemo ??= new MemoryStorage());
  }
  private storageDemo: MemoryStorage | null = null;

  /** Lê o conteúdo de um arquivo ou texto colado. */
  lerConteudo(p: { nome: string; texto: string; tipoConta: 'cartao' | 'corrente'; perfil?: PerfilCSV | null }):
    | { tipo: 'lido'; lido: ArquivoLido; perfil?: PerfilCSV }
    | { tipo: 'csv-sem-perfil'; linhas: string[][] } {
    const nome = p.nome.toLowerCase();
    if (nome.endsWith('.ofx') || /<OFX>/i.test(p.texto)) return { tipo: 'lido', lido: lerOFX(p.texto) };
    if (nome.endsWith('.csv')) {
      const todas = separarCSV(p.texto);
      const achada = p.perfil ? { linhas: todas.slice(Math.max(0, todas.findIndex((l) => detectarPerfil(l, [p.perfil!])))), perfil: p.perfil } : acharTabela(todas, this.perfisCSV());
      if (!achada.perfil) return { tipo: 'csv-sem-perfil', linhas: todas };
      const lido = lerCSV(achada.linhas, achada.perfil);
      return { tipo: 'lido', lido: { ...lido, contaExterna: contaNoPreambulo(todas) }, perfil: achada.perfil };
    }
    return { tipo: 'lido', lido: lerTexto(p.texto, { tipoConta: p.tipoConta, hoje: this.estado.hoje }) };
  }

  perfisCSV(): PerfilCSV[] {
    const base = this.estado.base;
    if (!base) return [];
    return base.parametros
      .filter((x) => x.chave === 'csv.perfil' && x.valor)
      .map((x) => {
        try {
          return JSON.parse(x.valor!) as PerfilCSV;
        } catch {
          return null;
        }
      })
      .filter((x): x is PerfilCSV => Boolean(x));
  }

  async salvarPerfilCSV(perfil: PerfilCSV) {
    const linha = { chave: 'csv.perfil', escopo: perfil.nome, valor: JSON.stringify(perfil), vigente_desde: this.estado.hoje };
    this.set({ base: { ...this.estado.base!, parametros: [...this.estado.base!.parametros, linha] } });
    await this.escrever(() => this.repo!.inserir('Parametros', [linha]));
  }

  /** Conta lembrada para um identificador de conta do banco (OFX ACCTID). */
  contaLembrada(contaExterna?: string): string | null {
    if (!contaExterna || !this.estado.base) return null;
    return lerParametro(this.estado.base.parametros, 'importacao.conta_externa', this.estado.hoje, assinaturaConta(contaExterna));
  }

  /**
   * Guarda o arquivo original no Drive (DECISIONS D68): direto na pasta de
   * faturas e comprovantes (sem subpasta por ano — o segundo cérebro usa
   * 3 níveis fixos) e com o nome "AAAA-MM – Fatura|Extrato – <Conta>".
   */
  private async guardarOriginal(p: { conteudo: Blob; ext: string; mimeType: string; conta: Conta; competencia?: string; periodo?: string }) {
    const pasta = this.estado.ids?.pasta_faturas ?? (this.estado.modo === 'demo' ? 'pasta_demo_faturas' : null);
    if (!pasta) return null;
    const nome = nomeArquivoImportado({ conta: p.conta, competencia: p.competencia, periodo: p.periodo, hoje: this.estado.hoje, ext: p.ext });
    return this.storage().enviarArquivo({ nome, mimeType: p.mimeType, conteudo: p.conteudo, paiId: pasta });
  }

  /**
   * Importa um extrato ou fatura (SPEC 8.2): salva o original, registra em
   * Importacoes, concilia (8.4) e grava casamentos e a fila de revisão.
   */
  importar(p: DadosImportacao): Promise<ResumoImportacao> {
    return this.semRecarregar(() => this.importarAgora(p));
  }

  private async importarAgora(p: DadosImportacao): Promise<ResumoImportacao> {
    const base = this.estado.base;
    if (!base || !this.repo) throw new Error('Os dados ainda não carregaram');
    const conta = base.contas.find((c) => c.id === p.contaId);
    if (!conta) throw new Error('Escolha a conta ou o cartão');
    const agora = new Date().toISOString();
    const linhas = p.lido?.linhas ?? [];

    // Fatura importada (cartão).
    let fatura: Fatura | null = null;
    let faturaNova = false;
    if (conta.tipo === 'cartao') {
      const ciclo = cicloDaImportacao(conta.id, { vencimento: p.vencimento || p.lido?.vencimento, fim: p.lido?.fim, datas: linhas.map((l) => l.data) }, base.parametros);
      if (ciclo) {
        const r = obterFatura(base.faturas, conta.id, ciclo, this.estado.hoje, agora);
        fatura = r.fatura;
        faturaNova = r.nova;
        if (p.jaPaga && fatura.status !== 'paga') fatura = { ...fatura, status: 'paga', atualizado_em: agora };
      }
    }

    // 1) Original no Drive (não bloqueia a importação se falhar).
    let doc: string | null = null;
    try {
      const enviado = await this.guardarOriginal({
        conteudo: p.original.conteudo, ext: p.original.ext, mimeType: p.original.mimeType, conta,
        competencia: fatura?.competencia, periodo: (p.lido?.fim ?? [...linhas.map((l) => l.data)].sort().at(-1))?.slice(0, 7),
      });
      doc = enviado?.url ?? null;
    } catch {
      doc = null;
    }

    // 2) Conciliação.
    const importacaoId = novoId('imp');
    const r = conciliar(linhas, {
      contaId: conta.id, contas: base.contas, lancamentos: base.lancamentos, regras: base.regras, recorrencias: base.recorrencias,
      categorias: base.categorias, caixaEntrada: base.caixaEntrada, hoje: this.estado.hoje, importacaoId, fatura,
      janelaDias: lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5),
      pessoas: lerPessoas(base.parametros, this.estado.hoje), agoraISO: agora,
    });
    const tipoArquivo = !p.lido ? 'pdf' : p.lido.formato;
    const importacao = {
      id: importacaoId, data: this.estado.hoje, conta_id: conta.id, tipo_arquivo: tipoArquivo, nome_arquivo: p.original.nome, doc: doc ?? '',
      linhas_lidas: linhas.length, casados: r.casados.length, sugeridos: r.sugeridos, novos: r.novos, ignorados: r.ignorados,
      fatura_id: fatura?.id ?? '', excluido: false, criado_em: agora, atualizado_em: agora,
    };
    if (fatura) {
      fatura = { ...fatura, valor_importado: p.lido?.total ?? fatura.valor_importado ?? null, doc: doc ?? fatura.doc ?? null, atualizado_em: agora };
    }

    // 3) Estado local e planilha.
    const casadosPorId = new Map(r.casados.map((l) => [l.id, l]));
    this.set({
      base: {
        ...base,
        faturas: fatura ? (faturaNova ? [...base.faturas, fatura] : base.faturas.map((f) => (f.id === fatura!.id ? fatura! : f))) : base.faturas,
        lancamentos: base.lancamentos.map((l) => casadosPorId.get(l.id) ?? l),
        caixaEntrada: [...base.caixaEntrada, ...r.caixa],
        importacoes: [...base.importacoes, importacao],
        parametros: p.lembrarContaExterna
          ? [...base.parametros, { chave: 'importacao.conta_externa', escopo: assinaturaConta(p.lembrarContaExterna), valor: conta.id, vigente_desde: this.estado.hoje }]
          : base.parametros,
      },
    });
    await this.escrever(async () => {
      if (fatura) {
        if (faturaNova) await this.repo!.inserir('Faturas', [fatura as unknown as Registro]);
        else await this.repo!.atualizar('Faturas', fatura as unknown as Registro);
      }
      await this.repo!.inserir('Importacoes', [importacao]);
      if (r.casados.length) await this.repo!.atualizarVarios('Lancamentos', r.casados as unknown as Registro[]);
      if (r.caixa.length) await this.repo!.inserir('CaixaEntrada', r.caixa as Registro[]);
      if (p.lembrarContaExterna) {
        await this.repo!.inserir('Parametros', [{ chave: 'importacao.conta_externa', escopo: assinaturaConta(p.lembrarContaExterna), valor: conta.id, vigente_desde: this.estado.hoje }]);
      }
    });
    await this.baixarParcelas(base.lancamentos, r.casados);
    for (const id of new Set(r.casados.filter((l) => l.tipo === 'transferencia' && l.fatura_id).map((l) => l.fatura_id!))) {
      await this.recalcularFatura(id);
    }
    await this.religarPagamentos();
    const resumo: ResumoImportacao = {
      importacaoId, contaId: conta.id, faturaId: fatura?.id ?? null, linhas: linhas.length, casados: r.casados.length,
      sugeridos: r.sugeridos, novos: r.novos, ignorados: r.ignorados, ignoradasNoArquivo: p.lido?.ignoradas ?? 0,
      naoEncontrados: r.naoEncontrados.map((l) => l.id), doc, total: p.lido?.total,
    };
    this.set({ ultimaImportacao: resumo });
    return resumo;
  }

  /** Cada item só precisa do `id` e do que muda. */
  private async atualizarCaixa(itens: RegistroGenerico[]) {
    if (!itens.length) return;
    const agora = new Date().toISOString();
    const novos: RegistroGenerico[] = itens.map((i) => ({
      ...this.estado.base!.caixaEntrada.find((c) => c.id === i.id), ...i, atualizado_em: agora,
    }));
    const porId = new Map(novos.map((i) => [i.id, i]));
    this.set({ base: { ...this.estado.base!, caixaEntrada: this.estado.base!.caixaEntrada.map((c) => porId.get(c.id) ?? c) } });
    await this.escrever(() => this.repo!.atualizarVarios('CaixaEntrada', novos as Registro[]));
  }

  private contextoCaixa() {
    const base = this.estado.base!;
    return {
      contas: base.contas, categorias: base.categorias, regras: base.regras, pessoas: lerPessoas(base.parametros, this.estado.hoje),
      hoje: this.estado.hoje, importacoes: base.importacoes,
    };
  }

  previaCaixa(item: RegistroGenerico) {
    return previaCaixa(item, this.contextoCaixa());
  }

  /** Aceita um item da caixa de entrada: vira lançamento e o item fica "aceito". */
  async aceitarCaixa(item: RegistroGenerico, ajustes: Partial<PreviaCaixa> = {}, tag?: string): Promise<Lancamento> {
    const base = this.estado.base!;
    const l0 = lancamentoDaCaixa(item, this.contextoCaixa(), ajustes);
    const l = tag ? { ...l0, tags: comTag(l0.tags, tag) } : l0;
    let faturaId: string | null = null;
    if (l.tipo !== 'transferencia' && base.contas.find((c) => c.id === l.conta_id)?.tipo === 'cartao') {
      const r = faturaDaImportacao({
        importacao: importacaoDoItem(item, base.importacoes), cartaoId: l.conta_id, dataCompra: l.data_competencia,
        faturas: base.faturas, parametros: base.parametros, hoje: this.estado.hoje,
      });
      if (r?.nova) {
        this.mudarBase((b) => ({ faturas: [...b.faturas, r.fatura] }));
        await this.escrever(() => this.repo!.inserir('Faturas', [r.fatura as unknown as Registro]));
      }
      faturaId = r?.fatura.id ?? null;
    }
    const salvo = await this.lancar(l, { faturaId, regraId: previaCaixa(item, this.contextoCaixa()).regraId });
    await this.atualizarCaixa([{ id: item.id, status: 'aceito', lancamento_id: salvo.id }]);
    if (salvo.parcela_num) await this.completarParcelas();
    if (!tag) await this.religarPagamentos(); // no aceite automático, só depois de todos
    return salvo;
  }

  /** "Aceitar todos" (SPEC 8.4, item 3): grava de uma vez. */
  async aceitarVarios(itens: RegistroGenerico[]): Promise<number> {
    const base = this.estado.base!;
    const ctx = this.contextoCaixa();
    const lote: Lancamento[] = [];
    const aceitos: RegistroGenerico[] = [];
    const transferencias: RegistroGenerico[] = [];
    let faturas = [...base.faturas];
    const faturasNovas: Fatura[] = [];
    for (const item of itens) {
      if (String(item.tipo_sugerido).startsWith('transferencia')) {
        transferencias.push(item);
        continue;
      }
      let l: Lancamento;
      try {
        l = lancamentoDaCaixa(item, ctx);
      } catch {
        continue; // sem conta ou valor: fica para o usuário completar
      }
      const conta = base.contas.find((c) => c.id === l.conta_id);
      if (conta?.tipo === 'cartao') {
        const ciclo = cicloDaCompra(conta.id, l.data_competencia, base.parametros);
        const r = faturaDaImportacao({
          importacao: importacaoDoItem(item, base.importacoes), cartaoId: conta.id, dataCompra: l.data_competencia,
          faturas, parametros: base.parametros, hoje: this.estado.hoje,
        }) ?? (ciclo ? obterFatura(faturas, conta.id, ciclo, this.estado.hoje) : null);
        const f = r?.fatura;
        if (r?.nova) {
          faturas = [...faturas, r.fatura];
          faturasNovas.push(r.fatura);
        }
        // Compra avulsa (sem fatura que confirme) continua prevista (D99).
        if (f) l = { ...l, fatura_id: f.id, data_caixa: f.data_vencimento, status: l.status === 'previsto' ? 'previsto' : f.status === 'paga' ? 'realizado' : 'agendado' };
      }
      lote.push(l);
      aceitos.push({ id: item.id, status: 'aceito', lancamento_id: l.id });
    }
    this.set({ base: { ...this.estado.base!, faturas, lancamentos: [...this.estado.base!.lancamentos, ...lote] } });
    await this.escrever(async () => {
      if (faturasNovas.length) await this.repo!.inserir('Faturas', faturasNovas as unknown as Registro[]);
      if (lote.length) await this.repo!.inserir('Lancamentos', lote as unknown as Registro[]);
    });
    await this.atualizarCaixa(aceitos);
    if (lote.some((l) => l.parcela_num)) await this.completarParcelas();
    let transfOk = 0;
    for (const t of transferencias) {
      // Transferência sem a outra conta não entra: fica na lista para o usuário completar.
      if (await this.aceitarCaixa(t).then(() => true, () => false)) transfOk++;
    }
    await this.religarPagamentos();
    return lote.length + transfOk;
  }

  /**
   * Aceite automático (D100): o que o assistente escreveu na caixa de entrada
   * entra sozinho ao abrir o app, com a tag "claude". Fica em Revisar só o
   * que o app não decide com segurança. Devolve quantos itens entraram.
   */
  async aceitarAutomatico(): Promise<number> {
    const base = this.estado.base;
    if (!base || !this.repo) return 0;
    const itens = itensAutomaticos(base.caixaEntrada);
    if (!itens.length) return 0;
    try {
      const plano = planejarAceiteAutomatico({
        itens, lancamentos: base.lancamentos, faturas: base.faturas, caixaEntrada: base.caixaEntrada,
        parametros: base.parametros, recorrencias: base.recorrencias, ctx: this.contextoCaixa(),
        janelaDias: lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5),
      });
      await this.aplicarPlano(plano);
      if (plano.novos.some((l) => l.parcela_num)) await this.completarParcelas();
      let transf = 0;
      for (const t of plano.transferencias) {
        // Sem a outra conta não dá para lançar: fica em Revisar.
        if (await this.aceitarCaixa(t, {}, TAG_CLAUDE).then(() => true, () => false)) transf++;
      }
      return plano.aceitos.length + transf;
    } catch {
      return 0; // nada some: os itens continuam em Revisar
    }
  }

  private async aplicarPlano(plano: PlanoAutomatico) {
    const alt = new Map(plano.alterados.map((l) => [l.id, l]));
    this.set({
      base: {
        ...this.estado.base!,
        faturas: [...this.estado.base!.faturas, ...plano.faturasNovas],
        lancamentos: [...this.estado.base!.lancamentos.map((l) => alt.get(l.id) ?? l), ...plano.novos],
      },
    });
    await this.escrever(async () => {
      if (plano.faturasNovas.length) await this.repo!.inserir('Faturas', plano.faturasNovas as unknown as Registro[]);
      if (plano.alterados.length) await this.repo!.atualizarVarios('Lancamentos', plano.alterados as unknown as Registro[]);
      if (plano.novos.length) await this.repo!.inserir('Lancamentos', plano.novos as unknown as Registro[]);
    });
    await this.atualizarCaixa(plano.aceitos);
  }

  /** Conta prevista que este item da caixa parece ser, mesmo com outro valor (D107). */
  previstoSugerido(item: RegistroGenerico): Lancamento | null {
    const base = this.estado.base!;
    const p = previaCaixa(item, this.contextoCaixa());
    if (!p.valor || p.emprestimo || p.tipo === 'transferencia') return null;
    const reservados = previstosReservados(base.caixaEntrada);
    return sugerirPrevisto({
      novo: { id: '', tipo: p.tipo, valor: p.valor, data_competencia: p.data, descricao: p.descricao } as Lancamento,
      texto: String(item.texto ?? ''), regraId: p.regraId, regras: base.regras, recorrencias: base.recorrencias,
      lancamentos: base.lancamentos.filter((l) => !reservados.has(l.id)),
      janelaDias: lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5),
    });
  }

  /** "É esse" (D107): o previsto recebe o valor e a data reais, no lugar. */
  async confirmarPrevisto(item: RegistroGenerico, previsto: Lancamento, contaId?: string | null) {
    const base = this.estado.base!;
    const conta = contaId || previaCaixa(item, this.contextoCaixa()).contaId || previsto.conta_id;
    const plano = planejarAceiteAutomatico({
      itens: [{ ...item, conta_id: conta }], lancamentos: base.lancamentos, faturas: base.faturas, caixaEntrada: base.caixaEntrada,
      parametros: base.parametros, recorrencias: base.recorrencias, ctx: this.contextoCaixa(),
      janelaDias: lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5),
      confirmados: new Map([[String(item.id), previsto.id]]),
    });
    if (plano.ficam.length) throw new Error(plano.ficam[0].motivo);
    await this.aplicarPlano(plano);
  }

  /** "É esse" (SPEC 8.4, item 2): atualiza o candidato com os dados do banco. */
  async confirmarSugestao(item: RegistroGenerico, ajustes: AjusteConfirmacao = {}) {
    const base = this.estado.base!;
    const c = base.lancamentos.find((l) => l.id === item.lancamento_id && !l.excluido);
    const conta = base.contas.find((x) => x.id === item.conta_id);
    if (!c || !conta) return this.rejeitarSugestao(item);
    const imp = base.importacoes.find((i) => i.id === item.importacao_id);
    const fatura = base.faturas.find((f) => f.id === imp?.fatura_id) ?? null;
    const q = String(item.quem ?? '');
    const novo = atualizarComImportado(
      c,
      { data: String(item.data), descricao: String(item.descricao_original || item.texto || ''), valor: Number(item.valor) },
      {
        chave: String(item.chave_dedupe ?? ''), conta, quem: q === 'pessoa1' || q === 'pessoa2' || q === 'casal' ? q : null, agora: new Date().toISOString(),
        ctx: { contas: base.contas, hoje: this.estado.hoje, importacaoId: String(item.importacao_id ?? ''), fatura },
      },
    );
    await this.editar(aplicarAjustes(novo, ajustes));
    await this.atualizarCaixa([{ id: item.id, status: 'aceito', lancamento_id: c.id }]);
  }

  /** Confirma várias sugestões de uma vez (seleção na Revisar). Devolve quantas foram. */
  async confirmarVarias(itens: RegistroGenerico[]): Promise<number> {
    let n = 0;
    for (const item of itens) {
      const existe = this.estado.base!.lancamentos.some((l) => l.id === item.lancamento_id && !l.excluido);
      if (!existe) continue;
      await this.confirmarSugestao(item);
      n++;
    }
    return n;
  }

  /** "Isso aconteceu? Sim" para vários previstos vencidos de uma vez. */
  async resolverVencidos(ls: Lancamento[], resposta: 'sim' | 'nao' | 'adiar'): Promise<number> {
    for (const l of ls) {
      const atual = this.estado.base!.lancamentos.find((x) => x.id === l.id) ?? l;
      await this.resolverVencido(atual, resposta);
    }
    return ls.length;
  }

  /**
   * Item da caixa de entrada (ex.: comprovante lido pelo segundo cérebro) que
   * talvez já esteja lançado: mesmo valor, mesma conta e data ±janela.
   */
  lancamentoParecido(item: RegistroGenerico, contaId: string | null): Lancamento | null {
    const base = this.estado.base!;
    const p = previaCaixa(item, this.contextoCaixa());
    const conta = contaId ?? p.contaId;
    if (!p.valor) return null;
    const janela = lerParametroNumero(base.parametros, 'conciliacao.janela_dias', this.estado.hoje, 5);
    const parecidos = base.lancamentos.filter(
      (l) =>
        !l.excluido && l.status !== 'cancelado' && (!conta || l.conta_id === conta) &&
        // Previsto de recorrência não está "já lançado": quem cuida dele é previstoSugerido (D107).
        !(l.status === 'previsto' && l.recorrencia_id) &&
        Math.abs(l.valor - p.valor!) < 0.005 && Math.abs(diffDias(l.data_competencia, p.data)) <= janela,
    );
    return parecidos.find((l) => l.status !== 'previsto') ?? parecidos[0] ?? null;
  }

  /** "É esse": liga o item (e o comprovante dele) a um lançamento existente. */
  async vincularCaixa(item: RegistroGenerico, l: Lancamento) {
    l = this.atual(l);
    const doc = String(item.doc ?? '').trim();
    if (doc && !(l.docs ?? '').includes(doc)) await this.editar({ ...l, docs: [l.docs, doc].filter(Boolean).join(' ') });
    await this.atualizarCaixa([{ id: item.id, status: 'aceito', lancamento_id: l.id }]);
  }

  /** "Não, é outro": o item passa para a lista de novos. */
  rejeitarSugestao(item: RegistroGenerico) {
    return this.atualizarCaixa([{ id: item.id, lancamento_id: '' }]);
  }

  descartarCaixa(item: RegistroGenerico) {
    return this.atualizarCaixa([{ id: item.id, status: 'descartado' }]);
  }

  /** Muda a categoria de um item antes de aceitar. */
  categorizarCaixa(item: RegistroGenerico, categoria: string, subcategoria: string | null) {
    return this.atualizarCaixa([{ id: item.id, categoria, subcategoria: subcategoria ?? '' }]);
  }

  /** "Criar regra para 'PADRAO'?" (SPEC 8.4, item 4). */
  async criarRegra(r: { padrao: string; descricao?: string; categoria: string; subcategoria?: string | null; contaId?: string | null; quem?: Pessoa | '' }) {
    const agora = new Date().toISOString();
    const regra = {
      id: novoId('reg'), padrao: r.padrao, conta_id: r.contaId ?? '', descricao: r.descricao ?? '', categoria: r.categoria,
      subcategoria: r.subcategoria ?? '', natureza: '', quem: r.quem ?? '', recorrencia_id: '', prioridade: 0, vezes_usada: 0, ativa: true,
      excluido: false, criado_em: agora, atualizado_em: agora,
    };
    this.set({ base: { ...this.estado.base!, regras: [...this.estado.base!.regras, regra] } });
    await this.escrever(() => this.repo!.inserir('Regras', [regra]));
    // Aplica a regra nova aos itens pendentes que ela pega.
    const pendentes = this.estado.base!.caixaEntrada.filter(
      (c) => c.status === 'novo' && !c.lancamento_id && regraCasa(r.padrao, String(c.texto ?? '')) && !String(c.tipo_sugerido).startsWith('transferencia'),
    );
    if (r.categoria) await this.atualizarCaixa(pendentes.map((c) => ({ id: c.id, categoria: r.categoria, subcategoria: r.subcategoria ?? '' })));
  }

  async reenviar() {
    if (!this.repo?.pendentes) return;
    try {
      await this.repo.reenviar();
    } catch (e) {
      this.tratarErro(e);
    }
  }

  private tratarErro(e: unknown) {
    if (e instanceof ErroSessao) {
      this.set({ carregando: false, precisaEntrarDeNovo: true });
    } else if (e instanceof ErroSemConexao) {
      this.set({ carregando: false, aviso: 'Sem internet. Mostrando os últimos dados salvos no aparelho.' });
    } else {
      this.set({ carregando: false, aviso: e instanceof Error ? e.message : 'Algo deu errado.' });
    }
  }

  /** Botão "Entrar com Google" / "Entrar de novo". */
  async entrar() {
    try {
      await this.sessao.entrar();
      const virouGoogle = this.estado.modo !== 'google';
      this.set({ modo: 'google', precisaEntrarDeNovo: false, aviso: null, base: virouGoogle ? null : this.estado.base });
      if (virouGoogle) this.repo = null;
      if (!this.repo) await this.iniciar();
      else await this.carregar(); // envia a fila antes de ler
    } catch (e) {
      this.set({ aviso: e instanceof Error ? `Não foi possível entrar: ${e.message}` : 'Não foi possível entrar.' });
    }
  }

  sair() {
    this.sessao.sair();
    try {
      localStorage.removeItem(CHAVE_IDS);
    } catch {
      // nada
    }
    this.repo = null;
    this.set({ modo: 'demo', ids: null, base: null, precisaEntrarDeNovo: false, pendentes: 0, projetosAreas: [] });
    void this.iniciar();
  }

  private async escolher(tipo: TipoEscolha, titulo: string) {
    const token = await this.sessao.obterToken();
    return escolherNoDrive(tipo, token, titulo);
  }

  /** Assistente, passo 1: escolher a pasta de Finanças e criar a planilha base. */
  async criarPlanilhaNaPasta() {
    await this.acao(async () => {
      const pasta = await this.escolher('pasta', 'Escolha a pasta da sua área de Finanças');
      if (!pasta) return;
      const ids = await criarBase({
        storage: new GoogleDriveStorage(this.google),
        fontePara: (id) => new SheetsTabelas(id, this.google),
        pastaFinancasId: pasta.id,
      });
      this.guardarIds(ids);
      this.repo = null;
      await this.iniciar();
    });
  }

  /** "Já tenho a planilha base". */
  async usarPlanilhaExistente() {
    await this.acao(async () => {
      const planilha = await this.escolher('planilha', 'Escolha a planilha "Finanças do Casal — Base"');
      if (!planilha) return;
      this.guardarIds({ planilha: planilha.id });
      this.repo = null;
      await this.iniciar();
      // Recupera os outros ids gravados em Parametros.
      const p = this.estado.base?.parametros ?? [];
      const ids: Partial<IdsBase> = { planilha: planilha.id };
      for (const k of ['pasta_financas', 'pasta_faturas', 'pasta_comprovantes', 'pasta_entrada', 'indice'] as const) {
        const v = lerParametro(p, `ids.${k}`, this.estado.hoje);
        if (v) ids[k] = v;
      }
      this.guardarIds(ids);
    });
  }

  /** Passos 2 e 3 (podem ser feitos depois, em Ajustes). */
  async escolherPastaEntrada() {
    await this.escolherEGravar('pasta', 'pasta_entrada', 'Escolha a pasta de Entrada do seu sistema PARA');
  }

  async escolherPastaFaturas() {
    await this.escolherEGravar('pasta', 'pasta_faturas', 'Escolha a pasta para faturas, extratos e comprovantes');
  }

  async escolherIndice() {
    await this.escolherEGravar('planilha', 'indice', 'Escolha a planilha-índice do segundo cérebro');
    await this.atualizarListas();
  }

  private async escolherEGravar(tipo: TipoEscolha, chave: keyof IdsBase, titulo: string) {
    await this.acao(async () => {
      const item = await this.escolher(tipo, titulo);
      if (!item || !this.repo) return;
      // Parâmetro novo, vigente a partir de hoje (SPEC 5.9: nunca editar o antigo).
      await this.repo.inserir('Parametros', [
        { chave: `ids.${chave}`, escopo: '', valor: item.id, vigente_desde: this.estado.hoje },
      ]);
      this.guardarIds({ ...this.estado.ids, [chave]: item.id });
      await this.carregar();
    });
  }

  private async acao(f: () => Promise<void>) {
    this.set({ aviso: null });
    try {
      await f();
    } catch (e) {
      this.tratarErro(e);
    }
  }

  private guardarIds(ids: Partial<IdsBase>) {
    try {
      localStorage.setItem(CHAVE_IDS, JSON.stringify(ids));
    } catch {
      // sem localStorage: os ids continuam em Parametros
    }
    this.set({ ids });
  }
}

/** Registros da base que têm id, como estão na planilha (contas ficam de fora: o app não as edita). */
function registrosComId(b: Base): Registro[] {
  return [
    b.lancamentos, b.recorrencias, b.faturas, b.parcelamentos, b.dividas, b.regras, b.projetosAreas, b.caixaEntrada, b.importacoes,
  ].flat() as unknown as Registro[];
}

function lerIds(): Partial<IdsBase> | null {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_IDS) ?? 'null');
  } catch {
    return null;
  }
}


/** Aplica na lista as mudanças de cada registro (pelo id). */
function trocar<T extends object>(lista: T[], mudancas: object[]): T[] {
  if (!mudancas.length) return lista;
  const id = (x: object) => String((x as { id?: unknown }).id);
  const porId = new Map(mudancas.map((m) => [id(m), m]));
  return lista.map((x) => (porId.has(id(x)) ? { ...x, ...porId.get(id(x)) } : x));
}

/** Ajustes que o usuário faz ao confirmar uma sugestão (nome, categoria, pessoa, observação). */
export type AjusteConfirmacao = Partial<Pick<Lancamento, 'descricao' | 'categoria' | 'subcategoria' | 'quem' | 'observacao'>>;

export function aplicarAjustes(l: Lancamento, a: AjusteConfirmacao): Lancamento {
  const r: Lancamento = { ...l };
  if (a.descricao && a.descricao.trim()) r.descricao = a.descricao.trim();
  if (a.categoria !== undefined) {
    r.categoria = a.categoria;
    r.subcategoria = a.subcategoria ?? null;
  }
  if (a.quem !== undefined) r.quem = a.quem;
  if (a.observacao !== undefined) r.observacao = a.observacao;
  return r;
}
