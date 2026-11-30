import type { SessionMessage } from 'claude-code'

import type { Board } from '../types'
import { clip, noteOf } from './board'
import type { Note } from './board'

// Quantas mensagens recentes e quantos caracteres delas vão ao modelo.
export const MESSAGES_READ = 200
const CHARS_READ = 120_000

/** O que a releitura da conversa pede ao painel, já conferido. */
export type Review = { note: Note; closed: string[] }

export const SYSTEM = `Você revisa o painel Situação de uma conversa do Claude Code. O painel mostra à pessoa o que espera por ela (decisões e passos dela), a fase do trabalho, os arquivos que são a entrega, os termos criados na conversa e o que já foi decidido.

Você recebe o painel atual e as mensagens mais recentes da conversa. Encontre o que o painel deixou de anotar ou que ficou velho, e responda só com um objeto JSON, sem texto antes ou depois, com estes campos (todos opcionais; deixe de fora o que não mudou):

- "decisoes_abertas": decisões que esperam pela pessoa e não estão no painel. Cada uma: {"pergunta", "do_que_se_trata" (uma ou duas frases simples), "opcoes": [{"rotulo", "o_que_acontece", "recomendada": true na recomendada}], "recomendacao", "arquivo" (caminho absoluto, se houver)}.
- "passos_seus": o que a pessoa precisa fazer com as próprias mãos e não está no painel. Cada um: {"o_que_fazer", "por_que", "arquivo"}.
- "decisoes_tomadas": o que a pessoa decidiu e o painel não registrou. Cada uma: {"decisao", "pergunta" (a pergunta aberta do painel que ela encerra, nas mesmas palavras)}.
- "decisoes_encerradas": perguntas abertas no painel, nas mesmas palavras, que já não esperam pela pessoa: respondidas, abandonadas ou superadas.
- "termos": nomes, siglas e códigos criados na conversa que faltam no painel. Cada um: {"termo", "significado"}.
- "arquivos_finais": caminhos absolutos dos arquivos que são a entrega atual, quando mudaram. A lista substitui a anterior.
- "arquivos_superados": caminhos absolutos de arquivos que deixaram de valer.
- "fase": nome curto da fase atual, quando mudou.

Anote só o que as mensagens mostram; não invente decisões. Escreva em português do Brasil. Se nada mudou, responda {}.`

// O Claude Code junta lembretes de sistema às mensagens; não são palavras de ninguém.
const unremind = (text: string) => text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()

const messageText = (message: SessionMessage) => {
  const text = unremind(message.text)
  const lines = text === '' ? [] : [`${message.role === 'user' ? 'PESSOA' : 'ASSISTENTE'}: ${clip(text, 4000)}`]
  const uses = message.toolUses.map(use => `  [ferramenta ${use.tool}] ${clip(JSON.stringify(use.input), 600)}`)

  return [...lines, ...uses].join('\n')
}

// As mais recentes primeiro, até o limite; depois de volta à ordem da conversa.
const recentText = (messages: readonly SessionMessage[]) => {
  const kept: string[] = []
  let size = 0
  for (const message of [...messages].reverse()) {
    const text = messageText(message)
    if (text === '') continue
    if (size + text.length > CHARS_READ) break
    kept.push(text)
    size += text.length
  }

  return kept.reverse().join('\n\n')
}

const boardText = (board: Board) =>
  JSON.stringify(
    {
      decisoes_abertas: board.decisions.map(open => open.question),
      ja_decidido: board.settled.map(item => item.text),
      termos: board.terms.map(item => item.term),
      arquivos_finais: board.files.filter(file => file.mark === 'final').map(file => file.path),
      fase: board.phase,
    },
    null,
    1,
  )

export const promptOf = (board: Board, messages: readonly SessionMessage[]) =>
  `<painel_atual>\n${boardText(board)}\n</painel_atual>\n\n<mensagens_recentes>\n${recentText(messages)}\n</mensagens_recentes>`

/** A resposta do modelo, conferida como uma anotação; undefined se não for JSON. */
export const reviewOf = (reply: string): Review | undefined => {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start === -1 || end < start) return undefined

  try {
    const input: unknown = JSON.parse(reply.slice(start, end + 1))
    if (typeof input !== 'object' || input === null || Array.isArray(input)) return undefined

    const fields = input as Record<string, unknown>
    const closed = Array.isArray(fields.decisoes_encerradas)
      ? fields.decisoes_encerradas.filter((item): item is string => typeof item === 'string')
      : []

    return { note: noteOf(fields), closed }
  } catch {
    return undefined
  }
}
