import { useState } from 'preact/hooks';
import { categoriaDoApp } from '../../domain/editarCategorias';
import { lerPessoas } from '../../domain/parametros';
import type { Categoria, Natureza, Pessoa, RegistroGenerico, TipoCategoria } from '../../domain/types';
import { normalizar } from '../../domain/valores';
import { EscolherCategoria, Folha, NOME_NATUREZA } from '../comum';
import { useApp } from '../useApp';
import { BotaoSalvar, Escolha, LinhaAjuste, Texto, useSalvar } from './partes';
import { ListaRecorrencias } from './Recorrencias';

type Lista = 'recorrencias' | 'categorias' | 'regras' | 'projetos' | 'pessoas';

/** Organização (SPEC 10.6): recorrências, categorias, regras, projetos/áreas e nomes. */
export function AjustesOrganizacao() {
  const [estado] = useApp();
  const base = estado.base!;
  const [aberta, setAberta] = useState<Lista | null>(null);
  const fechar = () => setAberta(null);
  const pessoas = lerPessoas(base.parametros, estado.hoje);
  const ativas = (l: RegistroGenerico[]) => l.filter((r) => !r.excluido && r.ativa !== false).length;
  const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
  const recs = base.recorrencias.filter((r) => r.tipo !== 'receita' && !(r.fim && String(r.fim) < estado.hoje));
  return (
    <div class="cartao">
      <h2 class="titulo-cartao">Organização</h2>
      <ul class="lista-ajustes">
        <LinhaAjuste nome="Contas que se repetem" detalhe={contar(ativas(recs), 'ativa', 'ativas')} abrir={() => setAberta('recorrencias')} />
        <LinhaAjuste nome="Categorias" detalhe={contar(new Set(base.categorias.filter((c) => c.ativa !== false).map((c) => c.categoria)).size, 'categoria', 'categorias')} abrir={() => setAberta('categorias')} />
        <LinhaAjuste nome="Regras de nomes" detalhe={contar(ativas(base.regras), 'regra', 'regras')} abrir={() => setAberta('regras')} />
        <LinhaAjuste nome="Projetos e áreas" detalhe={contar(estado.projetosAreas.length, 'ativo', 'ativos')} abrir={() => setAberta('projetos')} />
        <LinhaAjuste nome="Nomes das pessoas" detalhe={`${pessoas.pessoa1} e ${pessoas.pessoa2}`} abrir={() => setAberta('pessoas')} />
      </ul>
      {aberta === 'recorrencias' && (
        <Folha titulo="Contas que se repetem" fechar={fechar}>
          <p class="discreto">Aluguel, luz, assinaturas… O app cria os previstos deste mês e dos dois seguintes. O salário e o vale ficam em Entradas.</p>
          <ListaRecorrencias filtro={(r) => r.tipo !== 'receita'} novoTipo="despesa" rotuloNovo="Nova conta que se repete" />
        </Folha>
      )}
      {aberta === 'categorias' && <FolhaCategorias fechar={fechar} />}
      {aberta === 'regras' && <FolhaRegras fechar={fechar} />}
      {aberta === 'projetos' && <FolhaProjetos fechar={fechar} />}
      {aberta === 'pessoas' && <FormPessoas fechar={fechar} />}
    </div>
  );
}

// ---------- Categorias ----------

const NOME_TIPO: Record<TipoCategoria, string> = { despesa: 'Gastos', receita: 'Entradas', transferencia: 'Transferências' };

function FolhaCategorias({ fechar }: { fechar: () => void }) {
  const [{ base }] = useApp();
  const [form, setForm] = useState<{ atual: Categoria | null; mae?: Categoria } | null>(null);
  const [tipo, setTipo] = useState<TipoCategoria>('despesa');
  const lista = base!.categorias.filter((c) => (c.tipo ?? 'despesa') === tipo).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  const nomes = [...new Set(lista.map((c) => c.categoria))];
  const detalhe = (c: Categoria) => (c.ativa === false ? 'escondida' : c.natureza_padrao && tipo === 'despesa' ? NOME_NATUREZA[c.natureza_padrao] : '');
  return (
    <Folha titulo="Categorias" fechar={fechar}>
      <div class="segmentos">
        {(Object.keys(NOME_TIPO) as TipoCategoria[]).map((t) => (
          <button key={t} type="button" class={tipo === t ? 'ativo' : ''} aria-pressed={tipo === t} onClick={() => setTipo(t)}>{NOME_TIPO[t]}</button>
        ))}
      </div>
      {nomes.map((nome) => {
        const mae = lista.find((c) => c.categoria === nome && !c.subcategoria);
        return (
          <div key={nome} class="grupo-categoria">
            <ul class="lista-ajustes">
              {mae ? <LinhaAjuste nome={nome} detalhe={detalhe(mae)} apagada={mae.ativa === false} abrir={() => setForm({ atual: mae })} /> : <li class="nome-ajuste">{nome}</li>}
            </ul>
            <div class="chips">
              {lista.filter((c) => c.categoria === nome && c.subcategoria).map((c) => (
                <button key={c.subcategoria} type="button" class={`chip${c.ativa === false ? ' apagada' : ''}`} onClick={() => setForm({ atual: c })}>{c.subcategoria}</button>
              ))}
              <button type="button" class="chip chip-leve" aria-label={`Nova subcategoria de ${nome}`} onClick={() => setForm({ atual: null, mae: mae ?? lista.find((c) => c.categoria === nome) })}>+ sub</button>
            </div>
          </div>
        );
      })}
      <button type="button" class="botao-secundario" onClick={() => setForm({ atual: null })}>Nova categoria</button>
      {form && <FormCategoria {...form} tipo={tipo} fechar={() => setForm(null)} />}
    </Folha>
  );
}

function FormCategoria({ atual, mae, tipo, fechar }: { atual: Categoria | null; mae?: Categoria; tipo: TipoCategoria; fechar: () => void }) {
  const [{ base }, app] = useApp();
  const s = useSalvar(fechar);
  const sub = Boolean(mae || atual?.subcategoria);
  const [nome, setNome] = useState((sub ? atual?.subcategoria : atual?.categoria) ?? '');
  const [natureza, setNatureza] = useState<string>((atual ?? mae)?.natureza_padrao ?? '');
  const [ativa, setAtiva] = useState(atual?.ativa !== false);
  const presa = Boolean(atual && categoriaDoApp(atual.categoria));
  const mudouNome = Boolean(atual && nome.trim() && nome.trim() !== (sub ? atual.subcategoria : atual.categoria));
  const usos = atual
    ? base!.lancamentos.filter((l) => !l.excluido && normalizar(l.categoria ?? '') === normalizar(atual.categoria) && (!sub || normalizar(l.subcategoria ?? '') === normalizar(atual.subcategoria ?? ''))).length
    : 0;
  const nova: Categoria = {
    categoria: sub ? (atual ?? mae)!.categoria : nome,
    subcategoria: sub ? nome : null,
    natureza_padrao: (natureza || null) as Natureza | null,
    tipo: atual?.tipo ?? tipo, area_padrao: atual?.area_padrao ?? null, orcamento_mensal: atual?.orcamento_mensal ?? null, ativa, ordem: atual?.ordem ?? null,
  };
  const salvar = () => {
    if (!nome.trim()) return s.salvar(async () => { throw new Error('Dê um nome.'); });
    return s.salvar(() => app.salvarCategoria(atual, nova));
  };
  return (
    <Folha titulo={atual ? nome || 'Categoria' : sub ? `Nova em ${mae!.categoria}` : 'Nova categoria'} fechar={fechar}>
      {presa ? <p class="discreto">O app usa <strong>{atual!.categoria}</strong> pelo nome, então ela não pode ser renomeada nem escondida.</p> : <Texto id="cg-nome" rotulo="Nome" valor={nome} mudar={setNome} />}
      {mudouNome && <p class="discreto">{usos > 0 ? `O nome novo aparece também ${usos === 1 ? 'no lançamento que já usa' : `nos ${usos} lançamentos que já usam`} esta categoria. Valores e datas não mudam.` : 'Nenhum lançamento usa esta categoria ainda.'}</p>}
      {(atual?.tipo ?? tipo) === 'despesa' && (
        <Escolha id="cg-nat" rotulo="Natureza" valor={natureza} mudar={setNatureza} ajuda="Vale para os próximos lançamentos; os antigos ficam como estão."
          opcoes={[['', 'Sem padrão (conta como variável)'], ...Object.entries(NOME_NATUREZA)]} />
      )}
      {atual && !presa && (
        <label class="caixa">
          <input type="checkbox" checked={ativa} onChange={(e) => setAtiva((e.target as HTMLInputElement).checked)} />
          Em uso (desmarque para esconder das escolhas)
        </label>
      )}
      <BotaoSalvar s={s} aoTocar={salvar} />
    </Folha>
  );
}

// ---------- Regras ----------

function FolhaRegras({ fechar }: { fechar: () => void }) {
  const [{ base }] = useApp();
  const [aberta, setAberta] = useState<RegistroGenerico | 'nova' | null>(null);
  const [busca, setBusca] = useState('');
  const b = normalizar(busca);
  const regras = base!.regras
    .filter((r) => !r.excluido && (!b || normalizar(`${r.padrao} ${r.descricao ?? ''} ${r.categoria ?? ''}`).includes(b)))
    .sort((x, y) => Number(y.vezes_usada ?? 0) - Number(x.vezes_usada ?? 0) || String(x.padrao).localeCompare(String(y.padrao), 'pt-BR'));
  return (
    <Folha titulo="Regras de nomes" fechar={fechar}>
      <p class="discreto">Quando o texto do banco contém a palavra da regra, o app já preenche o nome e a categoria.</p>
      {base!.regras.length > 8 && <input class="campo-busca" type="search" aria-label="Buscar regra" placeholder="Buscar" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} />}
      <ul class="lista-ajustes">
        {regras.map((r) => (
          <LinhaAjuste key={String(r.id)} nome={`"${r.padrao}"`} apagada={r.ativa === false}
            detalhe={`${[r.descricao, r.categoria && `${r.categoria}${r.subcategoria ? ` › ${r.subcategoria}` : ''}`].filter(Boolean).join(' · ')}${r.ativa === false ? ' · desligada' : ''}`}
            valor={`${Number(r.vezes_usada ?? 0)}×`} abrir={() => setAberta(r)} />
        ))}
      </ul>
      {regras.length === 0 && <p class="discreto">Nenhuma regra.</p>}
      <button type="button" class="botao-secundario" onClick={() => setAberta('nova')}>Nova regra</button>
      {aberta && <FormRegra regra={aberta === 'nova' ? null : aberta} fechar={() => setAberta(null)} />}
    </Folha>
  );
}

function FormRegra({ regra, fechar }: { regra: RegistroGenerico | null; fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const s = useSalvar(fechar);
  const pessoas = lerPessoas(base!.parametros, hoje);
  const [padrao, setPadrao] = useState(String(regra?.padrao ?? ''));
  const [descricao, setDescricao] = useState(String(regra?.descricao ?? ''));
  const [cat, setCat] = useState({ categoria: String(regra?.categoria ?? ''), subcategoria: String(regra?.subcategoria ?? '') });
  const [quem, setQuem] = useState(String(regra?.quem ?? ''));
  const [conta, setConta] = useState(String(regra?.conta_id ?? ''));
  const [ativa, setAtiva] = useState(regra?.ativa !== false);
  const [escolhendo, setEscolhendo] = useState(false);

  async function gravar() {
    if (padrao.trim().length < 2) throw new Error('Escreva a palavra que aparece no banco (2 letras ou mais).');
    if (!cat.categoria && !descricao.trim()) throw new Error('Escolha a categoria ou escreva o nome.');
    const repetida = base!.regras.some((r) => !r.excluido && r.id !== regra?.id && normalizar(String(r.padrao)) === normalizar(padrao) && String(r.conta_id ?? '') === conta);
    if (repetida) throw new Error('Já existe uma regra com esse texto.');
    const campos = { padrao: padrao.trim(), descricao: descricao.trim(), ...cat, quem: quem as Pessoa | '', conta_id: conta };
    if (regra) {
      // Trocou a categoria: a natureza volta a ser a padrão da nova.
      const natureza: RegistroGenerico = cat.categoria !== String(regra.categoria ?? '') || cat.subcategoria !== String(regra.subcategoria ?? '') ? { natureza: '' } : {};
      return app.editarRegra(regra, { ...campos, ...natureza, ativa });
    }
    return app.criarRegra({ ...campos, contaId: conta, quem: quem as Pessoa | '' });
  }

  return (
    <Folha titulo={regra ? 'Editar regra' : 'Nova regra'} fechar={fechar}>
      <Texto id="rg-padrao" rotulo="Quando o texto contém" valor={padrao} mudar={setPadrao} dica="ex.: padaria exemplo" />
      <Texto id="rg-nome" rotulo="Mostrar com o nome" valor={descricao} mudar={setDescricao} dica="opcional" />
      <div class="campo">
        <span class="rotulo">Categoria</span>
        <button type="button" class="botao-campo" onClick={() => setEscolhendo(true)}>{cat.categoria ? `${cat.categoria}${cat.subcategoria ? ` › ${cat.subcategoria}` : ''}` : 'Escolher'}</button>
      </div>
      <Escolha id="rg-quem" rotulo="Quem" valor={quem} mudar={setQuem} opcoes={[['', 'Não mudar'], ['pessoa1', pessoas.pessoa1], ['pessoa2', pessoas.pessoa2], ['casal', 'Casal']]} />
      <Escolha id="rg-conta" rotulo="Vale para a conta" valor={conta} mudar={setConta} opcoes={[['', 'Todas'], ...base!.contas.filter((c) => !c.excluido).map((c): [string, string] => [c.id, c.nome])]} />
      {regra && (
        <>
          <p class="discreto">Usada {Number(regra.vezes_usada ?? 0)} {Number(regra.vezes_usada ?? 0) === 1 ? 'vez' : 'vezes'}. A mudança vale para os próximos; os lançamentos antigos ficam como estão.</p>
          <label class="caixa">
            <input type="checkbox" checked={ativa} onChange={(e) => setAtiva((e.target as HTMLInputElement).checked)} />
            Regra ligada
          </label>
        </>
      )}
      <BotaoSalvar s={s} aoTocar={() => s.salvar(gravar)} />
      {regra && <button type="button" class="botao-secundario" disabled={s.salvando} onClick={() => s.salvar(() => app.editarRegra(regra, { excluido: true }), 'Regra apagada')}>Apagar regra</button>}
      {escolhendo && (
        <EscolherCategoria categorias={base!.categorias} fechar={() => setEscolhendo(false)}
          aoEscolher={(categoria, subcategoria) => { setCat({ categoria, subcategoria: subcategoria ?? '' }); setEscolhendo(false); }} />
      )}
    </Folha>
  );
}

// ---------- Projetos e áreas ----------

function FolhaProjetos({ fechar }: { fechar: () => void }) {
  const [estado, app] = useApp();
  const s = useSalvar(() => setNome(''));
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState('projeto');
  const doIndice = estado.modo === 'google' && Boolean(estado.ids?.indice);
  const itens: Array<{ nome: string; tipo: string; ativo: boolean; r: RegistroGenerico | null }> = doIndice
    ? estado.projetosAreas.map((x) => ({ nome: x.nome, tipo: x.tipo, ativo: true, r: null }))
    : estado.base!.projetosAreas.map((r) => ({ nome: String(r.nome), tipo: String(r.tipo), ativo: r.ativo !== false, r }));
  return (
    <Folha titulo="Projetos e áreas" fechar={fechar}>
      {doIndice && (
        <>
          <p class="discreto">A lista vem da planilha-índice do segundo cérebro. Para mudar, edite lá e toque em Atualizar listas.</p>
          <button type="button" class="botao-secundario" onClick={() => void app.atualizarListas()}>Atualizar listas</button>
        </>
      )}
      {(['projeto', 'area'] as const).map((t) => (
        <div key={t} class="grupo-categoria">
          <h3 class="titulo-cartao">{t === 'projeto' ? 'Projetos' : 'Áreas'}</h3>
          {itens.filter((i) => i.tipo === t).map((i) =>
            i.r ? (
              <label key={i.nome} class="caixa">
                <input type="checkbox" checked={i.ativo} disabled={s.salvando}
                  onChange={(e) => { const ativo = (e.target as HTMLInputElement).checked; void s.salvar(() => app.salvarProjetoArea(i.r, { nome: i.nome, tipo: t, ativo }), ativo ? 'De volta às listas' : 'Escondido das listas'); }} />
                {i.nome}
              </label>
            ) : <p key={i.nome}>{i.nome}</p>,
          )}
          {!itens.some((i) => i.tipo === t) && <p class="discreto">Nenhum.</p>}
        </div>
      ))}
      {!doIndice && (
        <>
          <Texto id="pj-nome" rotulo="Novo projeto ou área" valor={nome} mudar={setNome} />
          <Escolha id="pj-tipo" rotulo="Tipo" valor={tipo} mudar={setTipo} opcoes={[['projeto', 'Projeto'], ['area', 'Área']]} />
          <BotaoSalvar s={s} texto="Adicionar" aoTocar={() => s.salvar(() => app.salvarProjetoArea(null, { nome, tipo: tipo as 'projeto' | 'area', ativo: true }), 'Adicionado')} />
        </>
      )}
    </Folha>
  );
}

// ---------- Nomes das pessoas ----------

function FormPessoas({ fechar }: { fechar: () => void }) {
  const [{ base, hoje }, app] = useApp();
  const s = useSalvar(fechar);
  const p = lerPessoas(base!.parametros, hoje);
  const [um, setUm] = useState(p.pessoa1);
  const [dois, setDois] = useState(p.pessoa2);
  const gravar = async () => {
    if (!um.trim() || !dois.trim()) throw new Error('Escreva os dois nomes.');
    await app.mudarParametros([{ chave: 'pessoa1.nome', valor: um.trim() }, { chave: 'pessoa2.nome', valor: dois.trim() }], hoje);
  };
  return (
    <Folha titulo="Nomes das pessoas" fechar={fechar}>
      <Texto id="ps-1" rotulo="Pessoa 1" valor={um} mudar={setUm} />
      <Texto id="ps-2" rotulo="Pessoa 2" valor={dois} mudar={setDois} />
      <BotaoSalvar s={s} aoTocar={() => s.salvar(gravar)} />
    </Folha>
  );
}
