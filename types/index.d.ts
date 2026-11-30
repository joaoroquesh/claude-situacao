/** Uma resposta possível a uma decisão, e o que acontece se for a escolhida. */
export type Choice = { label: string; effect?: string; isRecommended?: true }

/** Algo que espera pela pessoa: uma decisão a tomar ou um passo que é dela. */
export type Decision = {
  id: string
  question: string
  // Quem a trouxe: o agente anotou, perguntou com opções, ou perguntou na
  // caixa de fim de resposta. As duas últimas se encerram sozinhas.
  source: 'anotada' | 'opcoes' | 'fecho'
  about?: string
  // As respostas possíveis; sem elas, a pessoa responde no chat.
  choices?: Choice[]
  // Por que o agente recomenda a opção marcada.
  recommendation?: string
  file?: string
  // Um passo que a pessoa faz, e não uma escolha entre opções.
  isStep?: true
  at: number
}

export type Settled = { text: string; at: number }

export type FileEntry = {
  path: string
  // Quantas vezes foi escrito nesta conversa; zero se só foi anotado.
  writes: number
  at: number
  mark?: 'final' | 'superado'
}

export type Term = { term: string; meaning: string }

export type Step = { text: string; status: 'pending' | 'in_progress' | 'completed' }

/** Tudo o que o painel mostra de uma conversa. */
export type Board = {
  decisions: Decision[]
  settled: Settled[]
  files: FileEntry[]
  terms: Term[]
  steps: Step[]
  phase?: string
  isBusy: boolean
  since: number
  doing: string
}

export type SectionId = 'decisoes' | 'agora' | 'plano' | 'arquivos' | 'termos' | 'decidido'

export type View = {
  areAllFilesShown: boolean
  areAllSettledShown: boolean
  // O termo cujo significado está aberto.
  term?: string
  // As seções que a pessoa deixou fechadas; vale para todas as conversas.
  closed: SectionId[]
  // O que espera pela pessoa e está aberto, com as teclas; sem ele, o primeiro.
  selected?: string
  // O campo aberto no painel: a resposta escrita ali ou o motivo de recusar um passo.
  editing?: { id: string; field: Field }
}

export type Field = 'resposta' | 'motivo'

/** Onde está o Atualizar: a releitura da conversa que acerta o painel. */
export type Refresh = {
  status: 'parado' | 'lendo' | 'falhou'
  // Quando terminou a última releitura que deu certo.
  at?: number
  reason?: string
}

declare module 'claude-code' {
  // O que o modelo manda à ferramenta de anotação. Chega sem garantia de
  // formato: `noteOf` confere campo a campo.
  interface McpToolInputs {
    mcp__situacao__anotar: {
      decisoes_abertas?: unknown
      passos_seus?: unknown
      decisoes_tomadas?: unknown
      termos?: unknown
      arquivos_finais?: unknown
      arquivos_superados?: unknown
      fase?: unknown
    }
  }

  interface PluginState {
    situacao: {
      board: Shaped<Board>
      view: Shaped<View>
      refresh: Shaped<Refresh>
    }
  }
}
