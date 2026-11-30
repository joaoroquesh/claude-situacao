# Situação

Mod do Claude Code que abre um painel lateral para você não se perder numa conversa longa. Ele mostra, sempre à mão:

- **Precisa de você:** as decisões que esperam por você, cada uma com uma frase de contexto, as opções de resposta e a recomendada. Os passos que são seus (abrir e avaliar algo, recarregar, testar) ficam num bloco separado. Um item fica aberto por vez, com as teclas; os outros ficam numa linha e abrem no clique.
- **Agora:** se a conversa está trabalhando ou parada, desde quando e qual foi o último passo.
- **Plano:** os passos da lista de tarefas, com o atual marcado.
- **Arquivos:** o que é para você ler (md, html, pdf, docx, pptx, xlsx e o arquivo final) em destaque, com botão de abrir. Os de apoio e os superados ficam fechados numa linha.
- **Termos:** cada nome, sigla ou código que a conversa criou vira uma pílula. Clicar mostra o significado.
- **Já decidido:** o que ficou combinado, do mais recente ao mais antigo.

Cada bloco abre e fecha no clique do título, e o que você deixar fechado vale para as próximas conversas. Enquanto algo espera por você, a linha abaixo do campo de texto avisa, por exemplo "● 1 decisão espera por você · /situar". O painel abre sozinho no início de cada conversa, e o comando `/situar` o reabre sem escrever nada na conversa.

### Responder pelo painel

Clique nos botões ou use as teclas. Para as teclas valerem sem clicar, aperte ctrl+x tab; Esc volta ao campo de texto.

| Tecla | Numa decisão | Num passo seu |
| --- | --- | --- |
| `1` a `9` | escolhe a opção e manda a resposta ao chat | |
| `d` | | Feito: avisa o agente que o passo foi feito |
| `r` | Outra resposta: abre um campo no painel; Enter manda ao chat | Responder: idem, para contar um resultado ou colar uma mensagem de erro |
| `x` | Dispensar: tira do painel sem avisar ninguém | Recusar: pede um motivo (opcional) e avisa o agente que você não vai fazer |
| `o` | abre o arquivo para avaliar | abre o arquivo |
| `a` | Atualizar: relê a conversa e acerta o painel | |

O que você manda pelo painel entra no chat como mensagem sua. Se o agente estiver trabalhando, a mensagem espera a vez. No app de celular o campo ainda não aparece; lá, responder começa a frase no campo de texto do chat. Não cole senhas ou chaves no campo: coloque-as onde devem ficar e use Feito.

O botão **↻ Atualizar**, no topo do painel (atalho `a`), relê a conversa e acerta o painel sem escrever nada no chat. Serve para quando o agente esqueceu de anotar algo ou para limpar uma pergunta que já não espera por você.

Os textos do painel e as instruções ao agente estão em português.

## Instalar

No terminal:

```bash
claude plugin install situacao --marketplace joaoroquesh/claude-situacao
```

Ou no prompt de uma sessão do Claude Code no terminal:

```text
/plugin install situacao --marketplace joaoroquesh/claude-situacao
```

No app de desktop: clique em + ao lado da caixa de mensagem, depois em Plugins, adicione o marketplace `joaoroquesh/claude-situacao` e então o plugin.

Feito e testado no Claude Code 2.1.330. Versões anteriores podem não carregar o mod.

Para atualizar depois: `claude plugin update situacao`. Para tirar: `claude plugin uninstall situacao`.

## De onde vem cada informação

- **Observado, sem custo:** arquivos escritos (Write, Edit, NotebookEdit), o plano da lista de tarefas, as perguntas do cartão de opções e da caixa de fim de resposta, e se a conversa está trabalhando ou parada.
- **Anotado pelo agente:** o mod dá ao Claude a ferramenta `mcp__situacao__anotar` e uma instrução curta no prompt. Com ela o agente registra decisões abertas com contexto e opções, passos que são seus, decisões tomadas, termos, arquivos finais e superados, e a fase.

- **Relido no Atualizar:** um modelo à parte (Haiku, o mais barato) recebe o painel atual e as mensagens mais recentes da conversa (até 200 mensagens ou cerca de 120 mil caracteres) e devolve o que faltou: decisões abertas e tomadas, passos seus, termos, arquivos finais, a fase e as perguntas que já se encerraram. A conversa não fica sabendo e o chat não muda. Cada clique é uma chamada ao modelo, que entra no seu uso do Claude como qualquer outra.

Sem o Atualizar, o que o agente não anotar não aparece. Uma pergunta feita sem anotação entra no painel marcada como "Sem contexto anotado".

Quando cada pergunta sai do painel:

- a do cartão de opções, quando é respondida (e só se responde no próprio cartão);
- a da caixa de fim de resposta, na sua próxima mensagem;
- a anotada pelo agente, quando você responde pelo painel (opção, resposta escrita, Feito ou Recusar), quando ele registra a decisão ou quando você aperta "Dispensar";
- qualquer uma, quando o Atualizar conclui que ela já não espera por você.

O quadro de cada conversa fica guardado no seu computador e volta quando ela é reaberta. São mantidas as 30 conversas mais recentes. Nada sai da sua máquina além do que o próprio Claude Code já envia ao modelo.

## Limites

- A ferramenta e a instrução ocupam um pouco do contexto de cada conversa.
- O plano é lido de `update_plan` (app de desktop) e de `TodoWrite`. As tarefas criadas com `TaskCreate` no terminal ainda não entram.
- Arquivos criados por comando de terminal não são vistos; só os escritos pelas ferramentas de edição ou marcados pelo agente como finais.
- No app de desktop, a aba onde o painel aparece se chama "Plugin", com ícone genérico, e junta os painéis de todos os mods. O mod não tem como mudar isso; por isso o nome fica no topo do painel.

## Para mexer no código

```bash
./verificar.sh
```

Roda tipos, testes e validação. A pasta `.claude-plugin/types/` traz os tipos da API na versão do app em que o mod foi escrito e fica fora do git.

- `hooks/register.tsx`: eventos, a ferramenta de anotação, a instrução ao agente e a guarda do quadro.
- `hooks/board.ts`: as regras do quadro, sem depender do app. É onde se decide o que entra e o que sai.
- `hooks/draw.tsx`: o desenho do painel e da miniatura.
- `types/index.d.ts`: o formato do que o mod guarda.

Para rodar a partir de uma pasta local, sem instalar pelo GitHub:

```bash
claude plugin marketplace add /caminho/da/pasta
claude plugin install situacao@mods-situacao --scope user
```

Depois de editar, `/reload-plugins` na conversa aplica a mudança.

## O que falta

- Um resumo "Desde que você saiu", para quando se volta à conversa depois de horas.
- Um cartão de contexto junto das perguntas com opções.
- Mostrar, na conversa que abriu outras, a situação de cada uma.
