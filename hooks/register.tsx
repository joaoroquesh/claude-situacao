import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ToolSpec } from 'claude-code'

import type { Board, Decision, Field, Refresh, SectionId, View } from '../types'
import {
  EMPTY,
  TOOL,
  answerText,
  doneText,
  refusedText,
  statusText,
  typedText,
  noteOf,
  noteSummary,
  replyStart,
  withAnswers,
  withClosed,
  withMessage,
  withNote,
  withToolUses,
  withoutDecision,
} from './board'
import type { Note } from './board'
import { NAME, drawPane } from './draw'
import { MESSAGES_READ, SYSTEM, promptOf, reviewOf } from './refresh'

const PANE = 'situacao'
// Quem relê a conversa no Atualizar: Haiku, por decisão de João (30/11/2026),
// para o botão não gastar à toa. Se o painel passar a errar o que está aberto,
// este é o primeiro lugar a rever.
const REVIEWER = 'haiku'
const TITLE = NAME
const SHAPE = 'board-1'
const SAVED = 'conversas'
const SAVED_LIMIT = 30
const CLOSED = 'fechadas'
const SECTIONS: readonly SectionId[] = ['decisoes', 'agora', 'plano', 'arquivos', 'termos', 'decidido']
const FIRST_VIEW: View = {
  areAllFilesShown: false,
  areAllSettledShown: false,
  closed: ['decidido'],
}

// Mude a etiqueta quando o formato mudar: ela recusa o que uma versão
// anterior guardou, que sobrevive a uma recarga do mod.
const board = atom({ plugin: 'situacao', key: 'board' } as const, EMPTY, { shape: SHAPE })
const view = atom({ plugin: 'situacao', key: 'view' } as const, FIRST_VIEW, {
  shape: 'view-4',
})
const refresh = atom({ plugin: 'situacao', key: 'refresh' } as const, { status: 'parado' } as Refresh, {
  shape: 'refresh-1',
})

const TEXT = { type: 'string' } as const
const SPEC: ToolSpec = {
  name: 'anotar',
  isDeferred: false,
  description:
    'Atualiza o painel Situação, por onde o usuário acompanha esta conversa sem reler tudo. Chame ao abrir ou encerrar uma decisão dele, ao criar um termo próprio da conversa e ao definir ou trocar o arquivo de entrega. Mande só o que mudou; pode ir junto de outras chamadas.',
  inputSchema: {
    type: 'object',
    properties: {
      decisoes_abertas: {
        type: 'array',
        description: 'Decisões que esperam pelo usuário. Anote antes de perguntar.',
        items: {
          type: 'object',
          properties: {
            pergunta: { ...TEXT, description: 'A pergunta, nas mesmas palavras em que será feita.' },
            do_que_se_trata: {
              ...TEXT,
              description:
                'Uma ou duas frases simples para quem não leu a conversa: o assunto e o que muda com a escolha.',
            },
            opcoes: {
              type: 'array',
              minItems: 2,
              description: 'As respostas possíveis. Cada uma vira um botão que ele clica para responder.',
              items: {
                type: 'object',
                properties: {
                  rotulo: { ...TEXT, description: 'A resposta em poucas palavras, como num botão.' },
                  o_que_acontece: {
                    ...TEXT,
                    description: 'O que muda se ele escolher esta, em uma frase.',
                  },
                  recomendada: { type: 'boolean', description: 'Verdadeiro na opção que você recomenda.' },
                },
                required: ['rotulo', 'o_que_acontece'],
              },
            },
            recomendacao: { ...TEXT, description: 'Por que você recomenda a opção marcada, em uma frase.' },
            arquivo: {
              ...TEXT,
              description: 'Caminho absoluto do arquivo que ele deve ver antes de decidir.',
            },
          },
          required: ['pergunta', 'do_que_se_trata', 'opcoes'],
        },
      },
      passos_seus: {
        type: 'array',
        description:
          'O que o usuário precisa fazer com as próprias mãos para o trabalho seguir: abrir e avaliar algo, recarregar, autorizar, testar.',
        items: {
          type: 'object',
          properties: {
            o_que_fazer: { ...TEXT, description: 'A ação, no imperativo e com o comando ou o lugar exato.' },
            por_que: { ...TEXT, description: 'O que isso destrava, em uma frase.' },
            arquivo: { ...TEXT, description: 'Caminho absoluto do arquivo a abrir, se houver.' },
          },
          required: ['o_que_fazer'],
        },
      },
      decisoes_tomadas: {
        type: 'array',
        description: 'O que o usuário decidiu.',
        items: {
          type: 'object',
          properties: {
            decisao: { ...TEXT, description: 'O que ficou decidido, em uma frase.' },
            pergunta: {
              ...TEXT,
              description: 'A pergunta aberta que esta decisão encerra, nas mesmas palavras.',
            },
          },
          required: ['decisao'],
        },
      },
      termos: {
        type: 'array',
        description:
          'Nomes, siglas e códigos criados nesta conversa (fases, ondas, apelidos de arquivo ou de etapa).',
        items: {
          type: 'object',
          properties: {
            termo: TEXT,
            significado: { ...TEXT, description: 'O que quer dizer, em uma linha.' },
          },
          required: ['termo', 'significado'],
        },
      },
      arquivos_finais: {
        type: 'array',
        items: TEXT,
        description:
          'Caminhos absolutos dos arquivos que são a entrega atual. A lista substitui a anterior.',
      },
      arquivos_superados: {
        type: 'array',
        items: TEXT,
        description: 'Caminhos absolutos de arquivos que deixaram de valer.',
      },
      fase: {
        ...TEXT,
        description: 'Nome curto da fase atual do trabalho, quando ela não está na lista de tarefas.',
      },
    },
  },
}

const GUIDE = `# Painel Situação

O usuário acompanha esta conversa por um painel lateral que mostra o que espera por ele, os arquivos, os termos e o que já foi decidido. Mantenha o painel em dia com a ferramenta ${TOOL}:

- antes de perguntar algo a ele, anote a decisão aberta: a pergunta, do que se trata em uma ou duas frases simples, as opções de resposta com o que acontece em cada uma, qual você recomenda e o arquivo que ele deve ver. Ele responde clicando numa opção, e a resposta chega a você como mensagem dele;
- quando o próximo passo for dele (avaliar um arquivo, recarregar, testar), anote o passo dele com a ação exata;
- quando ele decidir, anote a decisão tomada;
- ao criar um nome, sigla ou código próprio desta conversa, anote o termo com o significado em uma linha;
- ao definir ou trocar o arquivo que é a entrega, anote os arquivos finais e os superados.

Anote só o que mudou, de preferência junto de outra chamada de ferramenta, e não anuncie as anotações na resposta.`

type Saved = { shape: string; board: Board }

const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' &&
  value !== null &&
  (value as Saved).shape === SHAPE &&
  typeof (value as Saved).board === 'object'

const keyOf = (id: string) => `quadro:${id}`

// Toda mudança do quadro passa por aqui: a linha abaixo do campo de texto
// acompanha o que espera pela pessoa.
const setBoard = async ($: EngineInterface, apply: (now: Board) => Board) => {
  const next = await update($, board, apply)
  $.ui.status(statusText(next))
}

// Sem mudança não há escrita: cada escrita redesenha o painel.
const change = async ($: EngineInterface, apply: (now: Board) => Board) => {
  const now = await read($, board)
  if (apply(now) !== now) await setBoard($, apply)
}

const show = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE, focus: true })

// O quadro fica guardado por conversa, para voltar igual quando ela é
// reaberta. As conversas mais antigas saem quando passam do limite.
const save = async ($: EngineInterface) => {
  const id = await $.session.id()
  const saved: Saved = { shape: SHAPE, board: await read($, board) }
  await $.store.set(keyOf(id), saved)

  const listed = await $.store.get(SAVED)
  const known = Array.isArray(listed) ? listed.filter(item => typeof item === 'string') : []
  const recent = [id, ...known.filter(other => other !== id)]
  await Promise.all(recent.slice(SAVED_LIMIT).map(old => $.store.delete(keyOf(old))))
  await $.store.set(SAVED, recent.slice(0, SAVED_LIMIT))
}

const restore = async ($: EngineInterface) => {
  if ((await read($, board)).since !== 0) return

  const saved = await $.store.get(keyOf(await $.session.id()))
  if (isSaved(saved)) await setBoard($, () => ({ ...EMPTY, ...saved.board, isBusy: false }))
}

// Quais seções ficam fechadas é gosto da pessoa: vale para toda conversa.
const restoreClosed = async ($: EngineInterface) => {
  const kept = await $.store.get(CLOSED)
  if (!Array.isArray(kept)) return

  const closed = SECTIONS.filter(id => kept.includes(id))
  await update($, view, now => ({ ...now, closed }))
}

const toggleSection = async ($: EngineInterface, id: SectionId) => {
  await update($, view, now => ({
    ...now,
    closed: now.closed.includes(id)
      ? now.closed.filter(other => other !== id)
      : [...now.closed, id],
  }))
  await $.store.set(CLOSED, (await read($, view)).closed)
}

// O que a pessoa escreveu no painel e ainda não mandou, por item.
const drafts = new Map<string, string>()

// A resposta entra como fala da pessoa; com a conversa ocupada, espera a vez.
const send = async ($: EngineInterface, open: Decision, text: string) => {
  drafts.delete(open.id)
  await update($, view, (was): View => ({ ...was, editing: undefined, selected: undefined }))
  await setBoard($, now => withoutDecision(now, open.id))
  await save($)
  await $.prompt
    .submit({ text, asUser: true })
    .catch(() => $.ui.toast('Não consegui mandar a resposta. Escreva no chat.'))
}

const answer = ($: EngineInterface, open: Decision, label: string) =>
  send($, open, answerText(open.question, label))

const submitText = async ($: EngineInterface, open: Decision, field: Field, text: string) => {
  if (field === 'motivo') return send($, open, refusedText(open.question, text))
  if (text.trim() === '') return $.ui.toast('Escreva a resposta antes de mandar.')

  return send($, open, typedText(open.question, text))
}

const edit = ($: EngineInterface, id: string, field?: Field) =>
  update($, view, (was): View => ({
    ...was,
    selected: id,
    editing: field === undefined ? undefined : { id, field },
  }))

const reply = async ($: EngineInterface, open: Decision) => {
  const filled = await $.prompt.fill({ text: replyStart(open.question) }).catch(() => undefined)
  if (filled?.isFilled !== true) $.ui.toast('Clique no campo de texto e responda por lá.')
}

// Relê a conversa com um modelo à parte e acerta o painel. Nada entra no chat.
const reread = async ($: EngineInterface) => {
  if ((await read($, refresh)).status === 'lendo') return

  await update($, refresh, (was): Refresh => ({ ...was, status: 'lendo', reason: undefined }))
  const id = await $.session.id()
  const failed = (reason: string) =>
    update($, refresh, (was): Refresh => ({ ...was, status: 'falhou', reason }))

  try {
    const messages = await $.session.messages({ last: MESSAGES_READ })
    if (!Array.isArray(messages)) return await failed(messages.deny)
    if (messages.length === 0) return await failed('a conversa ainda não tem mensagens')

    const reply = await $.model.complete({
      model: REVIEWER,
      system: SYSTEM,
      prompt: promptOf(await read($, board), messages),
      maxTokens: 4000,
    })
    if (!reply.isAnswered) return await failed(reply.reason)
    // /clear ou /resume trocaram de conversa enquanto o modelo lia.
    if ((await $.session.id()) !== id) return await failed('a conversa mudou durante a leitura')

    const review = reviewOf(reply.text)
    if (review === undefined) return await failed('a resposta não veio no formato esperado')

    const [at, cwd] = await Promise.all([$.clock.now(), $.session.cwd()])
    await setBoard($, now => withClosed(withNote(now, located(review.note, cwd), at), review.closed))
    await save($)
    await update($, refresh, (): Refresh => ({ status: 'parado', at }))
  } catch (error) {
    await failed(error instanceof Error ? error.message : String(error))
  }
}

const absolute = (path: string, cwd: string) => (path.startsWith('/') ? path : `${cwd}/${path}`)

// O comando que abre um arquivo no programa padrão de cada sistema.
const OPENERS: Record<string, readonly string[]> = {
  Darwin: ['open'],
  Windows_NT: ['cmd', '/c', 'start', ''],
}

// Os caminhos relativos de uma anotação, a partir da pasta da conversa.
const located = (note: Note, cwd: string): Note => {
  const fileOf = (file?: string) => (file === undefined ? undefined : absolute(file, cwd))

  return {
    ...note,
    open: note.open.map(item => ({ ...item, file: fileOf(item.file) })),
    steps: note.steps.map(item => ({ ...item, file: fileOf(item.file) })),
    finals: note.finals?.map(path => absolute(path, cwd)),
    superseded: note.superseded.map(path => absolute(path, cwd)),
  }
}

const openFile = async ($: EngineInterface, path: string) => {
  const opener = OPENERS[(await $.session.machine()).sysname] ?? ['xdg-open']
  const opened = await $.process.run([...opener, path]).catch(() => undefined)
  if (opened?.exitCode !== 0) $.ui.toast(`Não consegui abrir ${path}`)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'situar',
      description: 'Abre o painel Situação',
      immediate: true,
    })
    await $.tool.register(SPEC)
    void $.ui.open({ id: PANE, title: TITLE })
    await restore($)
    await restoreClosed($)
    $.ui.status(statusText(await read($, board)))
    // Uma recarga do mod no meio da leitura deixaria o botão preso em "lendo".
    if ((await read($, refresh)).status === 'lendo') {
      await update($, refresh, (was): Refresh => ({ ...was, status: 'parado' }))
    }

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await save($)

    return next(e)
  })

  // Só abre o painel: nada entra na conversa.
  on('command.run', { command: 'situar' }, async $ => {
    await show($)

    return {}
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    return e.tools.includes(TOOL)
      ? {
          sections: [
            ...composed.sections,
            { id: 'situacao:anotar', text: GUIDE, scope: 'session' },
          ],
        }
      : composed
  })

  // Responder aqui, e não em tool.run, dispensa o pedido de permissão: a
  // ferramenta só escreve no painel.
  on('tool.call', { tool: 'mcp__situacao__anotar' }, async ($, e) => {
    const cwd = await $.session.cwd()
    const note = noteOf(e)
    const at = await $.clock.now()
    await setBoard($, now => withNote(now, located(note, cwd), at))
    await save($)

    return { result: noteSummary(note) }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.isMeta !== true && e.text.trim() !== '') await change($, withMessage)

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const since = await $.clock.now()
      await setBoard($, now => ({ ...now, isBusy: true, since }))
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const since = await $.clock.now()
      await setBoard($, now => ({ ...now, isBusy: false, since }))
      await save($)
    }

    return next(e)
  })

  // As ferramentas saem da resposta do modelo, não de um gancho em tool.call:
  // embrulhar todas as chamadas desligaria a ida para segundo plano. Um novo
  // pedido da conversa principal quer dizer que o cartão de opções foi respondido.
  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (isMain) await change($, withAnswers)

    const step = yield* next(e)
    if (step.toolUses.length > 0) {
      const at = await $.clock.now()
      await setBoard($, now => withToolUses(now, step.toolUses, at, isMain))
    }

    return step
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const [now, seen, reading, at, cwd] = await Promise.all([
      read($, board),
      read($, view),
      read($, refresh),
      $.clock.now(),
      $.session.cwd(),
    ])

    return drawPane({
      ui,
      board: now,
      view: seen,
      refresh: reading,
      now: at,
      cwd,
      isWidget: e.props.placement === 'widget',
      isFocused: e.props.isFocused,
      // O app de celular ainda não desenha o campo: lá a resposta começa no chat.
      canType: e.surface !== 'mobile' && 'Input' in ui,
      draftOf: id => drafts.get(id) ?? '',
      onOpenFile: path => openFile($, path),
      onResolve: async id => {
        await setBoard($, open => withoutDecision(open, id))
        await save($)
      },
      onAnswer: (open, label) => answer($, open, label),
      onReply: open => reply($, open),
      onSelect: id => edit($, id),
      onEdit: (id, field) => edit($, id, field),
      onDraft: (id, text) => void drafts.set(id, text),
      onSubmitText: (open, field, text) => submitText($, open, field, text),
      onDone: open => send($, open, doneText(open.question)),
      onToggleFiles: () =>
        update($, view, was => ({ ...was, areAllFilesShown: !was.areAllFilesShown })),
      onToggleSettled: () =>
        update($, view, was => ({ ...was, areAllSettledShown: !was.areAllSettledShown })),
      // Clicar no termo aberto fecha o significado.
      onPickTerm: term =>
        update($, view, was => ({ ...was, term: was.term === term ? undefined : term })),
      onToggleSection: id => toggleSection($, id),
      onRefresh: () => reread($),
    })
  })
}
