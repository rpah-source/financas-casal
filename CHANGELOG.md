# Changelog

## Saldo não perde lançamentos em silêncio — 24/12/2026
- Um erro na linha de uma **importação** (aba Importacoes) escondia todos os lançamentos dela, e o saldo ficava errado sem aviso. Agora eles continuam contando.
- Se algum lançamento da planilha não puder ser lido, a tela **Semana** avisa logo acima dos saldos e leva para Ajustes.
- Teste no celular: abra a **Semana** e confira os saldos. Se não houver aviso acima deles, todos os lançamentos foram lidos.

## Fatura paga não fica mais como aberta — 23/12/2026
- **Pagamento lançado antes da fatura:** quando a fatura chega depois, o app liga os dois sozinho e ela vira paga.
- **Fatura paga em partes** (ex.: uma parte bem antes do vencimento e o resto no dia): o app junta os pagamentos quando a soma fecha com o total. Se houver mais de uma combinação possível, ele não escolhe por você.
- **Compra do dia do fechamento**, aceita à mão em Revisar, fica na fatura em que ela veio, e não na seguinte.
- Teste no celular: 1) abra o app com internet e espere atualizar; 2) veja as faturas em aberto: só devem aparecer as que você ainda não pagou; 3) toque numa fatura paga e confira o pagamento.

## Fotografia: a lista soma igual à linha tocada — 23/12/2026
- Tocar numa linha da **Fotografia** (Mês ou Categorias) abre o Extrato **só com o que entra naquela conta**. Antes apareciam também cancelados e itens fora da análise (ex.: empréstimo recebido em "Entradas"), e a soma da lista podia não bater. O Extrato avisa "só o que conta na Fotografia"; "Limpar" volta a mostrar tudo.
- Botões de abas e filtros um pouco maiores, mais fáceis de tocar.
- Conferido: confirmar a sugestão de uma **entrada** e importar o mesmo extrato de novo não duplica o lançamento.
- Teste no celular: Fotografia › toque em "Entradas". O total do Extrato deve ser igual ao da linha.

## M7 · Ajustes: mudar tudo pelo app — 22/12/2026
**O que dá para fazer em Ajustes, sem abrir a planilha**
- **Entradas:** salário, vale e outras entradas que se repetem.
- **Contas e cartões:** nome, apelidos, final do cartão, conta que paga a fatura, fechamento e vencimento; criar conta ou cartão; esconder os que não usa mais. No vale, atalho para o crédito do mês.
- **Semana:** semanada (o seu valor ou a sugerida pelo app), margem e dias em que cada semana começa.
- **Organização:** contas que se repetem (criar, mudar, pausar), categorias (criar, renomear, esconder), regras de nomes (com quantas vezes cada uma foi usada), projetos/áreas e nomes das pessoas.
- **"Vale a partir de quando?"** aparece quando você muda valor, dia, conta ou datas do cartão. O que é de antes dessa data não muda. Antes de salvar, o app mostra as próximas datas e valores.
- Limite conhecido: se os dias novos do cartão fizerem o vencimento pular para outro mês, o app avisa e não muda nada.
- Também corrigido: confirmar uma sugestão da fatura que aponta para um lançamento já apagado não faz mais o gasto sumir; ele volta para "Novos".
- Teste no celular: 1) Ajustes › Semanada: confira o valor e toque em ✕; 2) Ajustes › Entradas › toque no salário, mude o valor, escolha o dia 1º do mês que vem e veja a linha "Próximas"; feche no ✕ se for só teste; 3) Ajustes › Contas e cartões › toque num cartão e confira fechamento e vencimento.

## Conta prevista que veio com outro valor — 22/12/2026
- Quando chega uma conta que o app já esperava, mas com **valor bem diferente** (ex.: luz prevista de R$ 200 que veio R$ 150), ele não cria mais um lançamento repetido. Em **Revisar** aparece: "Parece ser: Luz, prevista para 01/12. …", com a comparação dos dois valores e **É esse** e **Não, é outro**.
- **É esse** atualiza a conta prevista com o valor e a data reais. **Não, é outro** lança separado.
- Vale para o que o assistente manda, para extrato ou fatura importados no app e para o que você lança à mão (aí a pergunta aparece ao salvar).
- Também vale quando o valor é parecido, mas o pagamento saiu em outro dia do mês.
- Comprovante de uma conta prevista também passa a perguntar, em vez de duplicar.
- **A pergunta traz tudo para você decidir:** nome completo da conta prevista e quando ela se repete; valor, data e conta do que **chegou** ao lado do que estava **previsto**; a diferença em reais, em % e em dias; as últimas compras no mesmo lugar; e o link do comprovante ou fatura, quando houver. A mesma comparação aparece quando o item parece algo **já lançado**.
- **Loja onde você compra várias coisas** (ex.: a farmácia do remédio mensal): o app avisa que pode ser outra compra e só junta sozinho quando o valor é igual ao previsto. Antes, um valor apenas próximo já bastava.
- **Virada do mês:** conta paga nos últimos 7 dias do mês anterior não reaparece mais como prevista no mês novo.
- Teste no celular: 1) toque em +; 2) lance uma conta fixa que ainda está prevista neste mês, com o mesmo nome e outro valor; 3) toque em Salvar: deve aparecer "Parece ser: …" com a comparação. Se for só teste, não toque em nenhum dos dois botões: saia da tela e nada é gravado.

## Correções na planilha não se perdem e o app se atualiza sozinho — 22/12/2026
- **O que você corrige direto na planilha fica.** Quando o app edita um lançamento, ele grava só o que você mudou na tela, e não a linha inteira. Vale também para o que ficou aguardando envio sem internet e para um lançamento que já estava aberto na tela.
- **Ao voltar para o app** (trocar de aplicativo, desbloquear o iPhone), ele confere se a planilha mudou e recarrega sozinho.
- **Puxar para atualizar:** no topo de qualquer tela (menos Lançar), puxe para baixo e solte.
- Também corrigido: duas tentativas de envio ao mesmo tempo podiam perder um item que estava aguardando internet.
- Se você e o app mudarem **o mesmo campo** do mesmo lançamento, vale a última mudança.
- Teste no celular: 1) no Extrato, veja a categoria de um lançamento; 2) mude essa categoria na planilha; 3) volte ao app e espere alguns segundos: a categoria nova deve aparecer; 4) no app, mude só a observação desse lançamento e salve; 5) confira na planilha que a categoria continua a que você colocou.

## O assistente lança sozinho + compra no cartão começa prevista — 08/12/2026
- **Fim das centenas de pendências.** O que o assistente (segundo cérebro) manda para a Caixa de entrada agora entra **sozinho** quando você abre o app. Nada de tocar em "Aceitar".
- **Dá para saber quem decidiu:** o que entrou assim mostra **"pelo Claude"** no Extrato e um aviso no detalhe. Se você abrir e tocar em **Salvar alterações**, a marca sai e a decisão passa a ser sua. Para ver só os dele: Extrato › busca › "claude".
- O app continua conferindo tudo antes de lançar: não duplica o que já existe (o mesmo gasto visto no extrato e no comprovante vira um só), põe na fatura certa e cria as parcelas futuras.
- **Fica em Revisar só o que precisa de você:** empréstimo (precisa cadastrar a dívida), item sem valor ou sem conta, transferência sem a outra conta, e o que parece já lançado mas não dá para ter certeza.
- **Compra no cartão lançada antes da fatura entra prevista** (antes entrava agendada). Quando a fatura chega (importada no app ou mandada para o assistente), ela vira **agendada**; quando a fatura é paga, **realizada**.
- **Compra que não aparece em duas faturas** (ex.: assinatura cancelada) volta em Revisar › "Isso aconteceu?": "Não apareceu em duas faturas. Foi cancelada?".
- Teste no celular: abra o app e espere carregar. As pendências da Semana devem cair de ~440 para poucas. Extrato › mês de outubro › veja os lançamentos "pelo Claude". Depois lance um gasto no cartão: o status deve ser "previsto".

## Projeto ou área aparece de novo — 04/12/2026
- O campo **Projeto ou área** (Lançar e detalhe do lançamento) voltou a listar os projetos e áreas do índice. O app procurava uma coluna chamada exatamente "Nome"; agora aceita cabeçalhos como "Área (mesmo nome da pasta)" e "Projeto (mesmo nome da pasta)".
- Se a leitura não achar nada, o app avisa em vez de guardar uma lista vazia.
- Teste no celular: abra o app, Extrato › toque num lançamento › Projeto ou área. Se ainda estiver vazio, Ajustes › Atualizar listas.

## Parcelas: validação clara — 05/12/2026
- As parcelas projetadas **saem de "Isso aconteceu?"**. Elas só voltam a perguntar se a fatura delas vencer e não for importada.
- Quando perguntar, o cartão mostra: **Parcela 4 de 12**, a fatura (vencimento), o cartão, a data da compra, o total da compra e quais parcelas a fatura já confirmou. Botões: "Veio na fatura" / "Não veio".
- Nome sem o "- Parcela" solto no fim.
- Teste: abra Revisar; a lista de parcelas da Amazon/Abril deve ter sumido. Fotografia › Parcelas continua mostrando as compras.

## M6 · Fotografia do mês — 04/12/2026
**O que dá para testar no celular**
- **Fotografia › Mês:** "Fotografia X% pronta", o bloco "Como o mês se divide" (entradas, cada tipo de gasto, margem e resultado), com realizado e quanto falta. **Toque numa linha** para abrir o Extrato só com aqueles lançamentos. Abaixo: semanada sugerida (com a conta), fixas por item e projetos/sonhos.
- **Categorias:** ranking do mês com barras, comparação com a média dos meses anteriores e filtro por pessoa. Tocar numa categoria abre o Extrato filtrado.
- **Dívidas:** credor, juros ao mês, valor para quitar, total parcelado, parcelas restantes e valor da parcela; selo controlada/descontrolada e total de parcelas por mês. Botão "Cadastrar dívida".
- **Parcelas:** compras parceladas em aberto e quanto já está comprometido em cada um dos próximos 6 meses.
- **Revisar › Caixa de entrada:** novo "Ordenar por" (data ou descrição). Toque em "Ver detalhes ›" num item para ver tipo, valor, data, de qual conta sai e/ou para qual entra, categoria, quem e de onde veio; dali dá para aceitar, ajustar ou descartar.
- **Parcelas da fatura:** quando a fatura do cartão traz "Loja 3/12", o app junta com as parcelas anteriores da mesma compra e já projeta as parcelas 4 a 12 (previstas), uma em cada fatura futura. Elas aparecem em Fotografia › Parcelas e na fatura de cada mês. Isso vale também para o que já foi importado antes: basta abrir o app.
- Teste: Fotografia › toque em "− Fixas" (abre o Extrato filtrado) › volte e veja Categorias, Dívidas e Parcelas. Depois Revisar › Caixa de entrada › "Ordenar por: Descrição" › "Ver detalhes ›" num item.

## Caixa de entrada: vários de uma vez e ajustar — 04/12/2026
- Na **Caixa de entrada** (Revisar): marque os itens e toque em "Aceitar selecionados". Os que parecem já lançados ou estão sem valor/conta ficam para você conferir.
- **Ajustar** em cada item: tipo, valor, data, nome, categoria, conta e quem antes de lançar.
- Teste no celular: Revisar › Caixa de entrada › marque 2 itens › Aceitar selecionados; depois "Ajustar" num item, mude o valor e lance.

## Revisar: vários de uma vez e ajustar antes de confirmar — 04/12/2026
- Em **Para confirmar**, **Novos** e **Isso aconteceu?**: marque os itens e toque em "Confirmar selecionados", "Aceitar selecionados" ou "Sim para selecionados". "Selecionar todos" marca tudo.
- **Ajustar** em cada sugestão: muda nome, categoria, pessoa e observação e confirma. "Não é este lançamento" manda para Novos.
- Teste no celular: importe um extrato, marque 2 ou 3 itens e confirme de uma vez; depois toque em "Ajustar" numa sugestão, troque o nome e confirme.

## Página de privacidade — 01/12/2026
- Nova página pública `privacidade.html` (uso pessoal; acesso só a Drive, Planilhas e Agenda da própria conta; nada vendido, compartilhado ou guardado fora da conta Google). Teste: abrir o link no Safari.

## Revisar detalhada, empréstimos e anexos — 21/11/2026
- **Revisar:** toque num item para ver o texto completo do banco e ajustar descrição, categoria, conta, pessoa e criar regra antes de lançar.
- **Empréstimo:** nova categoria de entrada. Ao lançar ou aceitar um empréstimo, o app pede os dados da dívida (credor, parcela, parcelas que faltam, dia) e agenda as parcelas futuras. A entrada não conta como renda.
- **Anexos:** no detalhe de qualquer lançamento (Extrato › tocar), "Anexar documento ou foto" — contrato, recibo, comprovante. Vai para o Drive e o link fica no lançamento.
- Subcategoria "Aplicativo" agora é "Aplicativo/Táxi".

## Categorias por tipo — 21/11/2026
- Categorias separadas em **gastos**, **entradas** e **transferências** (pagamento de fatura, entre contas). Ao lançar um gasto só aparecem categorias de gasto; numa entrada, só de entrada.
- Novas: "Presentes" e "Doações" (separadas), "Rendimentos" e "Outras entradas".
- Transferências ganham a categoria "Transferências › Pagamento de fatura" ou "Entre contas próprias", sem entrar nas análises.
- Filtro de categoria do Extrato agrupado por tipo.

## M5.2 · Importar o histórico — 21/11/2026
- Tela Importar mostra o nome do arquivo escolhido (ou "Texto colado").
- Importar: aviso claro quando falta escolher a conta; o app lembra a conta do CSV do Santander pelo cabeçalho (sem guardar o número da conta).
- Fatura antiga: opção "Esta fatura já foi paga" — as compras entram como realizadas e a fatura não aparece como aberta.
- Pagamento antigo visto numa fatura não quita mais a fatura atual.

## M5.1 · Extratos reais e regras do segundo cérebro — 20/11/2026
- Previsto semanal (ex.: faxina) conta a semana a partir do dia previsto (±3 dias), sem pular quando o mês tem duas quintas na mesma "semana".
- Arquivos importados vão direto para "Finanças Pessoais - Comprovantes", sem pasta por ano, com o nome "AAAA-MM – Fatura (ou Extrato) – conta".
- Extrato CSV do Santander e OFX da conta do Nubank lidos do jeito que os bancos mandam.
- Reconhece sozinho: pagamento de fatura, Pix entre contas próprias, "Pix no cartão" e empréstimo recebido (não conta como renda).
- Na Revisar, transferência sem a outra conta conhecida pede para escolher; item da caixa de entrada que já foi lançado mostra "Parece ser… É esse?" e liga o comprovante, sem duplicar.
- Ajustes › Segundo cérebro: escolher a pasta de faturas e comprovantes.
- Contrato para quem escreve na planilha: `docs/integracao-segundo-cerebro.md`.

## M5 · Importar faturas e extratos — 20/11/2026
**O que dá para testar no celular**
- **Extrato › Importar** (ou Revisar › Trazer outra fatura ou extrato): escolha a conta/cartão e um arquivo **OFX** ou **CSV** do app Arquivos, ou **cole o texto** da fatura (ex.: copiado do PDF do Santander).
- A tela mostra o que encontrou e confere com o total do banco ("Compras − créditos lidos" × "Total informado pelo banco"). No cartão, confirme o vencimento da fatura.
- O arquivo original vai para "Faturas e extratos/AAAA/" no Drive.
- **Revisar**: contadores (já batiam · para confirmar · novos), cartões "Parece ser…" com **É esse / Não, é outro**, lista de novos já categorizados com **Aceitar todos**, toque na categoria para trocar e oferta **"Criar regra para…"**, e "Lançados no app, mas não estão na fatura" (Manter / Excluir / Mover).
- Importar o mesmo arquivo de novo não duplica nada.
- Itens escritos na aba **CaixaEntrada** por fora (ex.: pelo assistente) aparecem em Revisar para aceitar ou descartar.
- PDF: por enquanto só é salvo no Drive e ligado à fatura (leitura automática numa próxima versão).

## M4 · Cartões e faturas — 20/11/2026
**O que dá para testar no celular**
- Compra no cartão cai na **fatura certa** pelo dia de fechamento. A tela de lançar diz em qual fatura cai ("Cai na fatura que vence 07/12").
- **Parcelado:** `geladeira 3x 2400 nubank` (ou Mais detalhes › Parcelas) cria uma parcela em cada fatura. No Extrato aparece "1/3, 2/3, 3/3".
- **Semana › Faturas abertas:** total, "fecha em N dias · vence dd/mm", divisão por pessoa. Tocar abre a fatura com as compras e o botão **Registrar pagamento**.
- **Pagar o total** marca todas as compras da fatura como realizadas. **Pagar menos** deixa a fatura "paga parcialmente", com aviso em âmbar sobre o rotativo.
- Transferência para um cartão (no +) também conta como pagamento e mostra quanto falta.
- **"Já reservado"** da conta passa a incluir as faturas que vencem antes do próximo salário. **Próximos 7 dias** mostra faturas vencendo.
- **Ajustar saldo** (tocar no saldo da conta ou do vale) e **empréstimo recebido** (Entrada › Mais detalhes).

## M3 · Previstos e Semana completa — 19/11/2026
**O que dá para testar no celular**
- Ao abrir, o app cria os **previstos** das recorrências (salário, crédito do vale…) do mês atual e dos 2 seguintes. Eles aparecem no Extrato com o ponto tracejado.
- **Semana** agora mostra: pendências para revisar, saldo do vale ("até o crédito de dd/mm"), saldo de cada conta corrente com o "já reservado", faturas abertas por cartão (fecha em N dias · vence dd/mm, dividido por pessoa), próximos 7 dias e "Novembro deve fechar em R$ X". Tocar em cada bloco mostra a conta.
- Ao lançar algo parecido com um previsto (mesmo valor ± 15%, data próxima, descrição parecida), o app pergunta **"É … (previsão de …)?"**. No Sim, o previsto vira o lançamento real, sem duplicar.
- **Revisar**: previstos que passaram da data perguntam **"Isso aconteceu?"** (Sim / Não / Adiar).

## M2.1 · Ajustes da carga inicial — 19/11/2026
- Corrigido: planilhas novas criavam caixinhas de marcar que enchiam a aba de "FALSE" e empurravam linhas novas para depois da linha 1000. Agora são listas TRUE/FALSE, e linhas só com FALSE são ignoradas.
- Texto livre reconhece apelidos com mais de uma palavra.

## M2 · Lançar e Extrato — 19/11/2026
**O que dá para testar no celular**
- Botão **+**: digite o valor no teclado do app (6890 = R$ 68,90), escreva "Onde?" e toque em **Salvar**. A categoria aparece sozinha ("Pela regra" ou "Sugestão"); conta e pessoa vêm da última vez.
- **Escrever tudo de uma vez**: `45 farmácia azul ontem` preenche valor, conta e data (o ditado por voz do teclado funciona).
- Depois de salvar: aviso **"Lançado · Desfazer"** por 5 segundos.
- Ao escolher a categoria à mão: opção **"Lembrar para…"** cria uma regra para as próximas vezes.
- **Extrato**: mês, busca, filtros (pessoa, conta, categoria, natureza, status, origem, não conciliados, sem categoria), total do filtro, lista por dia.
- Na lista: tocar abre o detalhe para editar; deslizar ← exclui (com desfazer); deslizar → duplica para hoje.
- **Mais detalhes › Projeto ou área**: vem da sua planilha-índice (Ajustes › Atualizar listas).

## M1.1 · Login Google ligado — 19/11/2026
- Client ID, chave do Picker (restrita ao site) e número do projeto configurados em `src/config.ts`. O botão **Ajustes › Entrar com Google** passa a aparecer.

## M1 · Conexão com o Google e a planilha — 19/11/2026
**O que dá para testar no celular**
- Sem configurar nada: o modo demonstração continua igual.
- Depois da Parte 3 do SETUP.md (Google Cloud): **Ajustes › Entrar com Google**, escolher a pasta de Finanças e ver a planilha "Finanças do Casal — Base" aparecer no seu Drive, com as 12 abas, as listas suspensas e as categorias padrão.
- Escrever uma linha à mão na planilha (ex.: em Lancamentos, valor `45,90`, data `19/11/2026`, conta pelo nome) e tocar em **Atualizar dados**: o app completa id, status e natureza na planilha.
- Escrever uma data errada de propósito: a linha aparece em **Ajustes › Linhas com problema** e o resto continua funcionando.
- Fechar e reabrir o app: abre direto com os seus dados (do cache), mesmo sem internet.

Por dentro: leitura por nome de coluna, referências por nome, fila offline (IndexedDB), cache, login com Google (escopo drive.file) e Picker.

## M0 · Base do app — 19/11/2026
**O que dá para testar no celular** (modo demonstração, com dados fictícios):
- Abrir o site no Safari e ver a tela **Semana** com "Ainda podemos gastar", a barra de progresso e o "por dia".
- Tocar em **"Como chegamos nesse número?"** e ver a conta passo a passo.
- Tocar nos 5 botões da barra de baixo (as outras telas mostram o que vem em cada marco).
- **Compartilhar › Adicionar à Tela de Início**: o app abre em tela cheia, com ícone próprio, e abre mesmo sem internet.

Por dentro: projeto Vite + TypeScript + Preact, PWA (manifesto, ícones, service worker com aviso de atualização), testes automáticos (Vitest) e publicação automática no GitHub Pages.
