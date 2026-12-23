import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { useToast } from '../comum';

/** Peças comuns das telas de Ajustes (SPEC 10.6). */

export const valorDe = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
export const numeroTexto = (n: unknown) => (n === null || n === undefined || n === '' ? '' : String(n).replace('.', ','));
export const dataBR = (d: string) => d.split('-').reverse().join('/');

export function Campo(p: { id: string; rotulo: string; ajuda?: string; children: ComponentChildren }) {
  return (
    <div class="campo">
      <label for={p.id}>{p.rotulo}</label>
      {p.children}
      {p.ajuda && <p class="discreto">{p.ajuda}</p>}
    </div>
  );
}

export function Texto(p: { id: string; rotulo: string; valor: string; mudar: (v: string) => void; ajuda?: string; modo?: 'decimal' | 'numeric'; dica?: string }) {
  return (
    <Campo id={p.id} rotulo={p.rotulo} ajuda={p.ajuda}>
      <input id={p.id} type="text" inputMode={p.modo} placeholder={p.dica} autocomplete="off" value={p.valor} onInput={(e) => p.mudar(valorDe(e))} />
    </Campo>
  );
}

export function Escolha(p: { id: string; rotulo: string; valor: string; mudar: (v: string) => void; opcoes: Array<[string, string]>; ajuda?: string }) {
  return (
    <Campo id={p.id} rotulo={p.rotulo} ajuda={p.ajuda}>
      <select id={p.id} value={p.valor} onChange={(e) => p.mudar(valorDe(e))}>
        {p.opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Campo>
  );
}

/** "Vale a partir de quando?" (SPEC 10.6). */
export function ValeAPartir({ valor, mudar, children }: { valor: string; mudar: (d: string) => void; children?: ComponentChildren }) {
  return (
    <div class="vale-a-partir">
      <Campo id="aj-desde" rotulo="Vale a partir de quando?" ajuda="O que é de antes dessa data não muda.">
        <input id="aj-desde" type="date" value={valor} onChange={(e) => { const v = valorDe(e); if (v) mudar(v); }} />
      </Campo>
      {children}
    </div>
  );
}

/** Linha tocável de uma lista de ajustes. */
export function LinhaAjuste(p: { nome: string; detalhe?: string; valor?: string; apagada?: boolean; abrir: () => void }) {
  return (
    <li>
      <button type="button" class={`linha-ajuste${p.apagada ? ' apagada' : ''}`} onClick={p.abrir}>
        <span class="textos-linha">
          <span class="nome-ajuste">{p.nome}</span>
          {p.detalhe && <span class="discreto">{p.detalhe}</span>}
        </span>
        {p.valor && <span class="valor-linha">{p.valor}</span>}
        <span class="seta" aria-hidden="true">›</span>
      </button>
    </li>
  );
}

/** Salvar com aviso de erro na própria folha e trava contra toque duplo. */
export function useSalvar(fechar: () => void) {
  const toast = useToast();
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  async function salvar(f: () => Promise<unknown>, texto = 'Salvo') {
    if (salvando) return;
    setErro('');
    setSalvando(true);
    try {
      await f();
      toast({ texto });
      fechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui salvar.');
    } finally {
      setSalvando(false);
    }
  }
  return { erro, salvando, salvar };
}

export function BotaoSalvar({ s, aoTocar, texto = 'Salvar' }: { s: ReturnType<typeof useSalvar>; aoTocar: () => void; texto?: string }) {
  return (
    <>
      {s.erro && <p class="erro-campo" role="alert">{s.erro}</p>}
      <button type="button" class="botao-primario" disabled={s.salvando} onClick={aoTocar}>{s.salvando ? 'Salvando…' : texto}</button>
    </>
  );
}
