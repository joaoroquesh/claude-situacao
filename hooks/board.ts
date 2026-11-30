import type { Board, Choice, Decision, FileEntry, Step, Term } from '../types'

export const TOOL = 'mcp__situacao__anotar'

export const EMPTY: Board = {
  decisions: [],
  settled: [],
  files: [],
  terms: [],
  steps: [],
  isBusy: false,
  since: 0,
  doing: '',
}

const TEXT_LIMIT = 400
const FILE_LIMIT = 200
const TERM_LIMIT = 40
const SETTLED_LIMIT = 30
// Os formatos que a pessoa abre para ler; o resto é apoio do trabalho.
const READABLE = /\.(md|html?|pdf|docx|pptx|xlsx)$/i
const SCRATCH = /(^|\/)(tmp|scratchpad|node_modules|\.git)\//
const RECOMMENDED = /\s*\((recommended|recomendad[oa])\)\s*$/i
const STATUSES: readonly string[] = ['pending', 'in_progress', 'completed']

type Input = Record<string, unknown>
export type ToolUse = { name: string; input: unknown }

/** O que uma chamada da ferramenta de anotação pede, já conferido. */
export type Note = {
  open: {
    question: string
    about: string
    choices: Choice[]
    recommendation?: string
    file?: string
  }[]
  steps: { question: string; about?: string; file?: string }[]
  settled: { text: string; question?: string }[]
  terms: Term[]
  finals?: string[]
  superseded: string[]
  phase?: string
}

export const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`

const isRecord = (value: unknown): value is Input =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? clip(value.trim(), TEXT_LIMIT) : undefined

const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])

const texts = (value: unknown) =>
  Array.isArray(value) ? value.flatMap(item => textOf(item) ?? []) : []

const isSame = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const choicesOf = (value: unknown, label: string, effect: string): Choice[] =>
  records(value).flatMap(item => {
    const named = textOf(item[label])
    if (named === undefined) return []

    const isRecommended = item.recomendada === true || RECOMMENDED.test(named)

    return [
      {
        label: named.replace(RECOMMENDED, ''),
        effect: textOf(item[effect]),
        ...(isRecommended ? { isRecommended } : {}),
      },
    ]
  })

export const noteOf = (input: Input): Note => ({
  open: records(input.decisoes_abertas).flatMap(item => {
    const question = textOf(item.pergunta)
    const about = textOf(item.do_que_se_trata)

    return question === undefined || about === undefined
      ? []
      : [
          {
            question,
            about,
            choices: choicesOf(item.opcoes, 'rotulo', 'o_que_acontece'),
            recommendation: textOf(item.recomendacao),
            file: textOf(item.arquivo),
          },
        ]
  }),
  steps: records(input.passos_seus).flatMap(item => {
    const question = textOf(item.o_que_fazer)

    return question === undefined
      ? []
      : [{ question, about: textOf(item.por_que), file: textOf(item.arquivo) }]
  }),
  settled: records(input.decisoes_tomadas).flatMap(item => {
    const text = textOf(item.decisao)

    return text === undefined ? [] : [{ text, question: textOf(item.pergunta) }]
  }),
  terms: records(input.termos).flatMap(item => {
    const term = textOf(item.termo)
    const meaning = textOf(item.significado)

    return term === undefined || meaning === undefined ? [] : [{ term, meaning }]
  }),
  finals: Array.isArray(input.arquivos_finais) ? texts(input.arquivos_finais) : undefined,
  superseded: texts(input.arquivos_superados),
  phase: textOf(input.fase),
})

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** O que foi anotado, em palavras, para a resposta que o agente lê. */
export const noteSummary = (note: Note) => {
  const parts = [
    note.open.length > 0 && count(note.open.length, 'decisão aberta', 'decisões abertas'),
    note.steps.length > 0 && count(note.steps.length, 'passo do usuário', 'passos do usuário'),
    note.settled.length > 0 && count(note.settled.length, 'decisão tomada', 'decisões tomadas'),
    note.terms.length > 0 && count(note.terms.length, 'termo', 'termos'),
    note.finals !== undefined && count(note.finals.length, 'arquivo final', 'arquivos finais'),
    note.superseded.length > 0 &&
      count(note.superseded.length, 'arquivo superado', 'arquivos superados'),
    note.phase !== undefined && 'fase',
  ].filter(part => part !== false)

  return parts.length === 0
    ? 'Nada foi anotado: confira os campos obrigatórios de cada item.'
    : `Anotado no painel: ${parts.join(', ')}.`
}

const withDecision = (decisions: Decision[], asked: Decision) => {
  const index = decisions.findIndex(open => isSame(open.question, asked.question))
  if (index === -1) return [...decisions, asked]

  // A mesma pergunta por outro canal: fica o contexto já anotado e vale o
  // canal mais recente, que é o que diz quando ela se encerra.
  return decisions.map((open, at) =>
    at === index
      ? {
          ...open,
          source: asked.source,
          about: asked.about ?? open.about,
          choices: asked.choices?.length ? asked.choices : open.choices,
          recommendation: asked.recommendation ?? open.recommendation,
          file: asked.file ?? open.file,
        }
      : open,
  )
}

const withMark = (files: FileEntry[], path: string, mark: FileEntry['mark'], at: number) =>
  files.some(file => file.path === path)
    ? files.map(file => (file.path === path ? { ...file, mark } : file))
    : [...files, { path, writes: 0, at, mark }]

const withTerm = (terms: Term[], added: Term) =>
  [...terms.filter(known => !isSame(known.term, added.term)), added].slice(-TERM_LIMIT)

const withFiles = (files: FileEntry[], note: Note, at: number) => {
  const cleared =
    note.finals === undefined
      ? files
      : files.map(file => (file.mark === 'final' ? { ...file, mark: undefined } : file))
  const marked = (note.finals ?? []).reduce(
    (all, path) => withMark(all, path, 'final', at),
    cleared,
  )

  return note.superseded.reduce((all, path) => withMark(all, path, 'superado', at), marked)
}

export const withNote = (board: Board, note: Note, at: number): Board => {
  const closed = note.settled.flatMap(item => item.question ?? [])
  const stillOpen = board.decisions.filter(
    open => !closed.some(question => isSame(question, open.question)),
  )

  return {
    ...board,
    decisions: [
      ...note.open,
      ...note.steps.map(item => ({ ...item, isStep: true as const })),
    ].reduce(
      (all, item, index) =>
        withDecision(all, { ...item, id: `d${at}-${index}`, source: 'anotada', at }),
      stillOpen,
    ),
    settled: [...board.settled, ...note.settled.map(item => ({ text: item.text, at }))].slice(
      -SETTLED_LIMIT,
    ),
    terms: note.terms.reduce(withTerm, board.terms),
    files: withFiles(board.files, note, at),
    phase: note.phase ?? board.phase,
  }
}

const withWrite = (files: FileEntry[], path: string, at: number) => {
  const next = files.some(file => file.path === path)
    ? files.map(file => (file.path === path ? { ...file, writes: file.writes + 1, at } : file))
    : [...files, { path, writes: 1, at }]
  if (next.length <= FILE_LIMIT) return next

  // Passou do limite: sai o arquivo sem marca que está há mais tempo parado.
  const oldest = next
    .filter(file => file.mark === undefined)
    .reduce((a, b) => (a.at <= b.at ? a : b))

  return next.filter(file => file !== oldest)
}

const stepsOf = (value: unknown): Step[] | undefined => {
  const steps = records(value).flatMap(item => {
    const text = textOf(item.content)
    const status = STATUSES.find(known => known === item.status) as Step['status'] | undefined

    return text === undefined || status === undefined ? [] : [{ text, status }]
  })

  return steps.length === 0 ? undefined : steps
}

const advanced = (steps: Step[]): Step[] => {
  const next = steps.findIndex(step => step.status === 'pending')

  return steps.map((step, index) => {
    if (step.status === 'in_progress') return { ...step, status: 'completed' }

    return index === next ? { ...step, status: 'in_progress' } : step
  })
}

const planOf = (steps: Step[], input: Input): Step[] => {
  const replaced = stepsOf(input.items)
  if (replaced !== undefined) return replaced
  if (input.advance === true) return advanced(steps)

  const done = Array.isArray(input.done) ? input.done : []

  return steps.map((step, index): Step => {
    if (done.includes(index + 1)) return { ...step, status: 'completed' }

    return input.start === index + 1 ? { ...step, status: 'in_progress' } : step
  })
}

const withAsked = (board: Board, input: Input, at: number): Board => ({
  ...board,
  decisions: records(input.questions).reduce((all, item, index) => {
    const question = textOf(item.question)
    if (question === undefined) return all

    return withDecision(all, {
      id: `p${at}-${index}`,
      question,
      source: 'opcoes',
      choices: choicesOf(item.options, 'label', 'description'),
      at,
    })
  }, board.decisions),
})

const withWrapUp = (board: Board, input: Input, at: number): Board => {
  // O que o agente anotou neste turno já é a pergunta do fecho, com contexto:
  // a do fecho vem com outras palavras e apareceria em dobro.
  const isAnnotated = board.decisions.some(
    open => open.source === 'anotada' && open.at >= board.since,
  )
  const question = isAnnotated ? undefined : textOf(input.ask)
  // Os botões do fecho que são respostas; os que são ações do app ficam de fora.
  const replies = records(input.actions).filter(action => action.action === undefined)

  return {
    ...board,
    // O fecho da resposta dá por feito o passo que estava em curso.
    steps: board.steps.map(step =>
      step.status === 'in_progress' ? { ...step, status: 'completed' } : step,
    ),
    decisions:
      question === undefined
        ? board.decisions
        : withDecision(board.decisions, {
            id: `f${at}`,
            question,
            source: 'fecho',
            choices: choicesOf(replies, 'label', 'description'),
            at,
          }),
  }
}

// O que cada ferramenta da conversa principal conta ao painel.
const MAIN_TOOLS: Record<string, (board: Board, input: Input, at: number) => Board> = {
  AskUserQuestion: withAsked,
  TodoWrite: (board, input) => ({ ...board, steps: stepsOf(input.todos) ?? board.steps }),
  mcp__ccd_turn__update_plan: (board, input) => ({ ...board, steps: planOf(board.steps, input) }),
  mcp__ccd_turn__wrap_up: withWrapUp,
}

const WRITERS: Record<string, string> = {
  Write: 'file_path',
  Edit: 'file_path',
  NotebookEdit: 'notebook_path',
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

const lineOf = (use: ToolUse) => {
  const input = isRecord(use.input) ? use.input : {}
  const path = textOf(input.file_path)
  const detail =
    path === undefined ? (textOf(input.description) ?? textOf(input.command)) : baseName(path)
  const name = use.name.slice(use.name.lastIndexOf('__') + 1).replace(/^_+/, '')

  return clip(detail === undefined ? name : `${name} · ${detail}`, 80)
}

/**
 * O que um passo do modelo pediu: arquivos escritos contam de qualquer laço;
 * plano, perguntas e a atividade, só da conversa principal.
 */
export const withToolUses = (
  board: Board,
  uses: readonly ToolUse[],
  at: number,
  isMain: boolean,
): Board =>
  uses.reduce((now, use) => {
    const input = isRecord(use.input) ? use.input : {}
    const path = textOf(input[WRITERS[use.name] ?? ''])
    const written = path === undefined ? now : { ...now, files: withWrite(now.files, path, at) }
    if (!isMain || use.name === TOOL) return written

    const read = MAIN_TOOLS[use.name]

    return { ...(read === undefined ? written : read(written, input, at)), doing: lineOf(use) }
  }, board)

/** A pessoa respondeu no cartão de opções: aquelas perguntas saem. */
export const withAnswers = (board: Board): Board =>
  board.decisions.some(open => open.source === 'opcoes')
    ? { ...board, decisions: board.decisions.filter(open => open.source !== 'opcoes') }
    : board

/** A pessoa mandou uma mensagem: saem as perguntas que só o app fez. */
export const withMessage = (board: Board): Board =>
  board.decisions.some(open => open.source !== 'anotada')
    ? { ...board, decisions: board.decisions.filter(open => open.source === 'anotada') }
    : board

/** A releitura da conversa deu estas perguntas por encerradas. */
export const withClosed = (board: Board, questions: readonly string[]): Board =>
  questions.length === 0
    ? board
    : {
        ...board,
        decisions: board.decisions.filter(
          open => !questions.some(question => isSame(question, open.question)),
        ),
      }

export const withoutDecision = (board: Board, id: string): Board => ({
  ...board,
  decisions: board.decisions.filter(open => open.id !== id),
})

export const isReadable = (path: string) => READABLE.test(path) && !SCRATCH.test(path)

/** O tipo do arquivo, como etiqueta: HTML, MD, PPTX. */
export const kindOf = (path: string) => {
  const dot = path.lastIndexOf('.')
  const kind = dot > path.lastIndexOf('/') ? path.slice(dot + 1).toUpperCase() : ''

  return kind === 'HTM' ? 'HTML' : kind
}

/** O caminho como a pessoa o reconhece: a partir da pasta da conversa. */
export const nameOf = (path: string, cwd: string) => {
  if (path.startsWith(`${cwd}/`)) return path.slice(cwd.length + 1)

  const parts = path.split('/')

  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : path
}

const two = (n: number) => String(n).padStart(2, '0')

/** A hora de um acontecimento; com a data, quando não foi hoje. */
export const whenText = (at: number, now: number) => {
  const then = new Date(at)
  const hour = `${two(then.getHours())}:${two(then.getMinutes())}`

  return then.toDateString() === new Date(now).toDateString()
    ? hour
    : `${two(then.getDate())}/${two(then.getMonth() + 1)} ${hour}`
}

export const pendingText = ({ decisions }: Board) => {
  const steps = decisions.filter(open => open.isStep === true).length
  const parts = [
    decisions.length > steps && count(decisions.length - steps, 'decisão', 'decisões'),
    steps > 0 && count(steps, 'passo seu', 'passos seus'),
  ].filter(part => part !== false)

  return parts.length === 0
    ? 'Nada espera por você'
    : `${parts.join(' e ')} ${decisions.length === 1 ? 'espera' : 'esperam'} por você`
}

/** A resposta que um clique numa opção manda ao chat, nas palavras da pessoa. */
export const answerText = (question: string, label: string) =>
  `Sobre "${question}", escolho: ${label}.`

/** O começo da resposta que a pessoa completa no campo de texto. */
export const replyStart = (question: string) => `Sobre "${question}": `

/** A resposta escrita no painel, que vai ao chat como fala da pessoa. */
export const typedText = (question: string, text: string) => `${replyStart(question)}${text.trim()}`

/** Um passo da pessoa dado por feito. */
export const doneText = (question: string) => `Feito: ${question}`

/** Um passo que a pessoa não vai fazer, com o motivo quando ela der. */
export const refusedText = (question: string, reason: string) =>
  reason.trim() === ''
    ? `Não vou fazer: ${question}`
    : `Não vou fazer: ${question}. Motivo: ${reason.trim()}`

/** A linha abaixo do campo de texto; nada quando nada espera pela pessoa. */
export const statusText = (board: Board) =>
  board.decisions.length === 0 ? undefined : `● ${pendingText(board)} · /situar`

/** Onde o plano está: o passo em curso, ou quantos já foram feitos. */
export const planText = (steps: readonly Step[]) => {
  if (steps.length === 0) return undefined

  const current = steps.findIndex(step => step.status === 'in_progress')
  const done = steps.filter(step => step.status === 'completed').length

  return current === -1
    ? `${done} de ${steps.length} feitos`
    : `Passo ${current + 1} de ${steps.length}`
}

/** Fase, plano e arquivo final em uma linha; vazia quando não há nenhum. */
export const progressText = (board: Board) => {
  const final = board.files.find(file => file.mark === 'final')

  return [
    board.phase !== undefined && `fase: ${board.phase}`,
    planText(board.steps),
    final !== undefined && `arquivo final: ${baseName(final.path)}`,
  ]
    .filter(part => part !== false && part !== undefined)
    .join(' · ')
}
