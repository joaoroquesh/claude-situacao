import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const START = 1_700_000_000_000
const TOOL = 'mcp__situacao__anotar'
const PANE = {
  plugin: 'situacao',
  component: 'Pane',
  requestId: 'situacao',
  props: {
    title: '◎ Situação',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const
const SESSION = { cwd: '/projeto', surface: 'desktop', isInteractive: true } as const
const QUESTION = 'Com qual período o painel compara?'
const DECISION = {
  pergunta: QUESTION,
  do_que_se_trata: 'O painel mostra se cada indicador subiu ou caiu. Falta definir contra o quê.',
  opcoes: [
    { rotulo: 'Mês anterior', o_que_acontece: 'Mostra a tendência recente.', recomendada: true },
    { rotulo: 'Mesmo mês do ano passado', o_que_acontece: 'Tira o efeito das férias.' },
  ],
  recomendacao: 'A diretoria acompanha o resultado mês a mês.',
  arquivo: 'docs/comparativo.html',
}

// Nada fica abaixo do mod num teste: estes ganchos respondem pelo app.
const world = (on: On, stored = new Map<string, unknown>(), sysname = 'Darwin') => {
  const clock = mock.clock(on, { now: START })
  const opened: string[][] = []
  const sent: string[] = []
  const drafts: string[] = []
  on('command.register', () => ({ value: { command: 'situar' } }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  const panes: string[] = []
  on('ui.open', (_, e) => {
    panes.push(e.id)

    return { value: { isPlaced: true } }
  })
  const lines: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    lines.push(e.text)

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/projeto' }))
  on('session.machine', () => ({
    value: { sysname, release: '1', machine: 'arm64', packageManagers: [], runtimes: [] },
  }))
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => {
    stored.set(e.key, e.value)

    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    stored.delete(e.key)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    opened.push([...e.argv])

    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text }
  })
  on('prompt.fill', (_, e) => {
    drafts.push(e.text)

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })

  return { clock, stored, opened, sent, drafts, panes, lines }
}

type ToolUse = { name: string; input: unknown }

// O que o modelo pediu no passo: lido a cada passo, para o teste trocar no meio.
const stepOf = (uses: () => ToolUse[]) =>
  async function* (_: unknown, e: { turnId: string; index: number }) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: uses(),
      stopReason: 'tool_use' as const,
      usage: null,
    }
  }

const runStep = async ($: Parameters<TestBody>[0], index = 0) => {
  const step = $.turn.step({
    turnId: 't1',
    index,
    model: 'claude-fable-5-2',
    effort: 'medium',
    messageCount: 1,
  })
  for await (const chunk of step) void chunk
}

test('a decisão anotada aparece com contexto e opções, em toda superfície', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  const answer = await $.tool.call({
    tool: TOOL,
    decisoes_abertas: [DECISION],
    termos: [{ termo: 'TME', significado: 'Tempo médio de espera.' }],
    arquivos_finais: ['/projeto/painel.html'],
  })
  expect(answer.result).toBe('Anotado no painel: 1 decisão aberta, 1 termo, 1 arquivo final.')

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Falta definir contra o quê/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '● 1 decisão espera por você' })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: 'Mês anterior' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'recomendada' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Tira o efeito das férias.' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'POR QUE RECOMENDO' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '◎ Situação' })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: 'Abrir docs/comparativo.html' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'DECISÕES' })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: 'TME' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'FINAL' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'HTML' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'painel.html' })).toBeDefined()
    expect(await ui.find({ key: 'arquivo-/projeto/painel.html' })).toBeDefined()
    await ui.unmount()
  }
})

test('arquivos escritos e o plano saem dos passos do modelo', async ($, on) => {
  world(on)
  on(
    'turn.step',
    stepOf(() => [
      { name: 'Write', input: { file_path: '/projeto/relatorio.md', content: 'a' } },
      { name: 'Edit', input: { file_path: '/projeto/relatorio.md', old_string: 'a', new_string: 'b' } },
      { name: 'Write', input: { file_path: '/projeto/src/dados.ts', content: 'x' } },
      { name: 'Write', input: { file_path: '/projeto/docs/notas.csv', content: 'x' } },
      {
        name: 'mcp__ccd_turn__update_plan',
        input: {
          items: [
            { content: 'Levantar os dados', status: 'completed' },
            { content: 'Montar o painel', status: 'in_progress' },
            { content: 'Revisar os textos', status: 'pending' },
          ],
        },
      },
    ]),
  )
  await $.session.start(SESSION)
  await $.turn.start({ text: 'oi', turnId: 't1' })
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'Passo 2 de 3' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '● Montar o painel' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo-/projeto/relatorio.md' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^2 alterações · \d\d:\d\d$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Trabalhando desde \d\d:\d\d$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '1 para ler' })).toBeDefined()
  expect((await ui.find({ key: 'arquivo-/projeto/relatorio.md' }))?.text).toBe('Abrir')
  // Os de apoio ficam fechados: código e dados não são leitura da pessoa.
  expect(await ui.find({ type: 'Button', text: '▸ De apoio e superados (2)' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo-/projeto/src/dados.ts' })).toBeUndefined()
  await ui.press({ key: 'arquivos-todos' })
  expect(await ui.find({ key: 'arquivo-/projeto/src/dados.ts' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo-/projeto/docs/notas.csv' })).toBeDefined()
  await ui.unmount()
})

test('avançar o plano conclui o passo em curso e começa o próximo', async ($, on) => {
  world(on)
  let uses: ToolUse[] = [
    {
      name: 'TodoWrite',
      input: {
        todos: [
          { content: 'Primeiro', status: 'in_progress' },
          { content: 'Segundo', status: 'pending' },
        ],
      },
    },
  ]
  on('turn.step', stepOf(() => uses))
  await $.session.start(SESSION)
  await runStep($)
  uses = [{ name: 'mcp__ccd_turn__update_plan', input: { advance: true } }]
  await runStep($, 1)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '✓ Primeiro' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '● Segundo' })).toBeDefined()
  await ui.unmount()
})

test('a pergunta do cartão de opções sai quando é respondida', async ($, on) => {
  world(on)
  let uses: ToolUse[] = [
    {
      name: 'AskUserQuestion',
      input: {
        questions: [
          {
            question: QUESTION,
            options: [
              { label: 'Mês anterior (Recommended)', description: 'Mostra a tendência.' },
              { label: 'Ano passado' },
            ],
          },
        ],
      },
    },
  ]
  on('turn.step', stepOf(() => uses))
  await $.session.start(SESSION)
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Sem contexto anotado/ })).toBeDefined()
  // As opções aparecem para leitura: essa pergunta só se responde no cartão.
  expect(await ui.find({ type: 'Text', text: '○ Mês anterior' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Mostra a tendência.' })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: 'Mês anterior' })).toBeUndefined()
  expect(
    await ui.find({ type: 'Text', text: 'Responda no cartão que está na conversa.' }),
  ).toBeDefined()

  // O pedido seguinte ao modelo só acontece depois da resposta da pessoa.
  uses = []
  await runStep($, 1)
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Nada espera por você agora.' })).toBeDefined()
  await ui.unmount()
})

test('anotada e depois perguntada: o contexto fica e a resposta encerra', async ($, on) => {
  world(on)
  let uses: ToolUse[] = [
    { name: 'AskUserQuestion', input: { questions: [{ question: QUESTION, options: [] }] } },
  ]
  on('turn.step', stepOf(() => uses))
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Falta definir contra o quê/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^1$/ })).toBeDefined()

  uses = []
  await runStep($, 1)
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  await ui.unmount()
})

test('a pergunta do fim da resposta sai quando a pessoa fala; a anotada fica', async ($, on) => {
  const { clock } = world(on)
  on(
    'turn.step',
    stepOf(() => [
      { name: 'mcp__ccd_turn__wrap_up', input: { recap: 'Feito.', ask: 'Sigo com a etapa 2?' } },
    ]),
  )
  await $.session.start(SESSION)
  // Anotada num turno anterior: a pergunta do fecho deste turno é outra.
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })
  await clock.advance(60_000)
  await $.turn.start({ text: 'oi', turnId: 't1' })
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // A anotada está aberta; a do fecho fica numa linha que se abre no clique.
  expect(await ui.find({ type: 'Button', text: '▸ Sigo com a etapa 2?' })).toBeDefined()

  await $.prompt.submit({ text: 'Sim.', wait: false, origin: { kind: 'composer' } })
  expect(await ui.find({ type: 'Button', text: '▸ Sigo com a etapa 2?' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  await ui.unmount()
})

test('a decisão tomada encerra a aberta e entra em Já decidido', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })
  await $.tool.call({
    tool: TOOL,
    decisoes_tomadas: [{ decisao: 'O painel compara com o mês anterior.', pergunta: QUESTION }],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  // Já decidido começa fechado: só o título e a contagem ficam à vista.
  expect(await ui.find({ key: 'secao-decidido', text: '▸ Abrir' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /mês anterior\.$/ })).toBeUndefined()
  await ui.press({ key: 'secao-decidido' })
  expect(
    await ui.find({ type: 'Text', text: 'O painel compara com o mês anterior.' }),
  ).toBeDefined()
  await ui.unmount()
})

test('os botões abrem o arquivo e dão a decisão por resolvida', async ($, on) => {
  const { opened } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const open = await ui.find({ type: 'Button', text: 'Abrir docs/comparativo.html' })
  expect(open).toBeDefined()
  await ui.press({ key: open?.key ?? '' })
  expect(opened).toEqual([['open', '/projeto/docs/comparativo.html']])

  const resolve = await ui.find({ type: 'Button', text: 'Dispensar' })
  await ui.press({ key: resolve?.key ?? '' })
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  await ui.unmount()
})

test('cada anotação guarda o quadro da conversa', async ($, on) => {
  const { stored } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION], fase: 'Montagem' })
  expect(stored.get('conversas')).toEqual(['s1'])

  const saved = stored.get('quadro:s1') as { shape: string; board: { phase?: string } }
  expect(saved.shape).toBe('board-1')
  expect(saved.board.phase).toBe('Montagem')
})

test('uma conversa reaberta lê o que ficou guardado', async ($, on) => {
  const board = {
    decisions: [{ id: 'd1', question: QUESTION, source: 'anotada', at: START }],
    settled: [],
    files: [],
    terms: [],
    steps: [],
    isBusy: true,
    since: START - 3_600_000,
    doing: 'Edit · painel.html',
  }
  world(on, new Map<string, unknown>([['quadro:s1', { shape: 'board-1', board }]]))
  await $.session.start(SESSION)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  // Ninguém trabalha numa conversa que acabou de ser reaberta.
  expect(await ui.find({ type: 'Text', text: /^Parado desde/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Último passo: Edit · painel.html' })).toBeDefined()
  await ui.unmount()
})

test('um quadro guardado em outro formato é ignorado', async ($, on) => {
  world(on, new Map<string, unknown>([['quadro:s1', { shape: 'board-0', board: { x: 1 } }]]))
  await $.session.start(SESSION)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'Ainda sem atividade.' })).toBeDefined()
  await ui.unmount()
})

test('a miniatura mostra o que espera e onde o plano está', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION], fase: 'Montagem' })

  const ui = await $.ui.mount({
    ...PANE,
    props: { ...PANE.props, placement: 'widget' },
    surface: 'desktop',
  })
  expect(await ui.find({ type: 'Text', text: '1 decisão espera por você' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'fase: Montagem' })).toBeDefined()
  await ui.unmount()
})

test('/situar abre o painel sem escrever na conversa', async ($, on) => {
  const { panes } = world(on)
  await $.session.start(SESSION)

  const ran = await $.command.run({
    command: 'situar',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  })
  expect(ran.text).toBeUndefined()
  expect(panes.at(-1)).toBe('situacao')
})

test('a linha abaixo do campo de texto conta o que espera pela pessoa', async ($, on) => {
  const { lines } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })
  expect(lines.at(-1)).toBe('● 1 decisão espera por você · /situar')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const dismiss = await ui.find({ type: 'Button', text: 'Dispensar' })
  await ui.press({ key: dismiss?.key ?? '' })
  expect(lines.at(-1)).toBeUndefined()
  await ui.unmount()
})

test('a instrução entra no prompt só de quem recebe a ferramenta', async ($, on) => {
  world(on)
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'x', scope: 'shared' }] }))
  const request = {
    model: 'claude-fable-5-2',
    promptModel: 'claude-fable-5-2',
    surfaces: ['desktop'],
    outputStyle: null,
    traits: [],
  } as const

  const withTool = await $.prompt.compose({ ...request, tools: ['Read', TOOL] })
  expect(withTool.sections.map(section => section.id)).toEqual(['intro', 'situacao:anotar'])

  const without = await $.prompt.compose({ ...request, tools: ['Read'] })
  expect(without.sections.map(section => section.id)).toEqual(['intro'])
})

test('fechar uma seção esconde o conteúdo e vale para as próximas conversas', async ($, on) => {
  const { stored } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, termos: [{ termo: 'TME', significado: 'Tempo médio de espera.' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', text: 'TME' })).toBeDefined()
  await ui.press({ key: 'secao-termos' })
  expect(await ui.find({ type: 'Button', text: 'TME' })).toBeUndefined()
  expect(await ui.find({ key: 'secao-termos', text: '▸ Abrir' })).toBeDefined()
  expect(stored.get('fechadas')).toEqual(['decidido', 'termos'])
  await ui.unmount()
})

test('uma conversa nova abre com as seções que a pessoa deixou fechadas', async ($, on) => {
  world(on, new Map<string, unknown>([['fechadas', ['agora', 'inexistente']]]))
  await $.session.start(SESSION)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'secao-agora', text: '▸ Abrir' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Ainda sem atividade.' })).toBeUndefined()
  await ui.unmount()
})

test('clicar numa opção manda a resposta ao chat e tira a decisão do painel', async ($, on) => {
  const { sent } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const choice = await ui.find({ type: 'Button', text: 'Mesmo mês do ano passado' })
  await ui.press({ key: choice?.key ?? '' })

  expect(sent).toEqual([`Sobre "${QUESTION}", escolho: Mesmo mês do ano passado.`])
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  await ui.unmount()
})

test('Outra resposta abre um campo no painel e Enter manda ao chat', async ($, on) => {
  const { drafts, sent } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const other = await ui.find({ type: 'Button', text: 'Outra resposta…' })
  expect(other?.props.hotkey).toBe('r')
  await ui.press({ key: other?.key ?? '' })

  const field = await ui.find({ type: 'Input' })
  expect(field).toBeDefined()
  await ui.input({ key: field?.key ?? '', text: 'Os dois, lado a lado', kind: 'submit' })

  expect(sent).toEqual([`Sobre "${QUESTION}": Os dois, lado a lado`])
  expect(drafts).toEqual([])
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  await ui.unmount()
})

test('onde o painel não desenha campo, responder começa a resposta no chat', async ($, on) => {
  const { drafts, sent } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
  const reply = await ui.find({ type: 'Button', text: 'Outra resposta…' })
  await ui.press({ key: reply?.key ?? '' })

  expect(drafts).toEqual([`Sobre "${QUESTION}": `])
  expect(sent).toEqual([])
  // A decisão continua aberta até a pessoa mandar a resposta.
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  await ui.unmount()
})

test('a pergunta do fecho não repete a decisão anotada no mesmo turno', async ($, on) => {
  world(on)
  on(
    'turn.step',
    stepOf(() => [
      {
        name: 'mcp__ccd_turn__wrap_up',
        input: { recap: 'Feito.', ask: 'Qual período?', actions: [{ label: 'Mês anterior' }] },
      },
    ]),
  )
  await $.session.start(SESSION)
  await $.turn.start({ text: 'oi', turnId: 't1' })
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Qual período?' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '● 1 decisão espera por você' })).toBeDefined()
  await ui.unmount()
})

test('sem anotação, os botões do fecho viram opções de resposta', async ($, on) => {
  const { sent } = world(on)
  on(
    'turn.step',
    stepOf(() => [
      {
        name: 'mcp__ccd_turn__wrap_up',
        input: {
          recap: 'Feito.',
          ask: 'Sigo com a etapa 2?',
          actions: [{ label: 'Sim, etapa 2' }, { action: 'commit' }],
        },
      },
    ]),
  )
  await $.session.start(SESSION)
  await runStep($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // A ação do app (commit) não é uma resposta: só o botão de texto entra.
  expect(await ui.find({ type: 'Button', text: 'commit' })).toBeUndefined()
  const yes = await ui.find({ type: 'Button', text: 'Sim, etapa 2' })
  await ui.press({ key: yes?.key ?? '' })
  expect(sent).toEqual(['Sobre "Sigo com a etapa 2?", escolho: Sim, etapa 2.'])
  await ui.unmount()
})

test('um passo que é da pessoa aparece como Seu passo e sai com Feito', async ($, on) => {
  const { sent } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({
    tool: TOOL,
    passos_seus: [{ o_que_fazer: 'Digite /reload-plugins e veja o painel.', por_que: 'Carrega a versão nova.' }],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'SEUS PASSOS' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'DECISÕES' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '● 1 passo seu espera por você' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Carrega a versão nova.' })).toBeDefined()

  const done = await ui.find({ type: 'Button', text: 'Feito' })
  expect(done?.props.hotkey).toBe('d')
  await ui.press({ key: done?.key ?? '' })
  expect(await ui.find({ type: 'Text', text: 'SEUS PASSOS' })).toBeUndefined()
  expect(sent).toEqual(['Feito: Digite /reload-plugins e veja o painel.'])
  await ui.unmount()
})

test('recusar um passo pede o motivo e avisa o agente', async ($, on) => {
  const { sent } = world(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, passos_seus: [{ o_que_fazer: 'Coloque a chave no .env.' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const refuse = await ui.find({ type: 'Button', text: 'Recusar…' })
  expect(refuse?.props.hotkey).toBe('x')
  await ui.press({ key: refuse?.key ?? '' })
  const field = await ui.find({ type: 'Input' })
  await ui.input({ key: field?.key ?? '', text: 'Não vou pagar a API', kind: 'submit' })

  expect(sent).toEqual(['Não vou fazer: Coloque a chave no .env.. Motivo: Não vou pagar a API'])
  await ui.unmount()
})

test('só o item aberto tem teclas; clicar em outro passa as teclas para ele', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  await $.tool.call({
    tool: TOOL,
    decisoes_abertas: [DECISION],
    passos_seus: [{ o_que_fazer: 'Recarregue o app.' }],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', text: 'Mês anterior' })).toMatchObject({ props: { hotkey: '1' } })
  expect(await ui.find({ type: 'Button', text: 'Feito' })).toBeUndefined()

  const step = await ui.find({ type: 'Button', text: '▸ Recarregue o app.' })
  await ui.press({ key: step?.key ?? '' })
  expect(await ui.find({ type: 'Button', text: 'Feito' })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: 'Mês anterior' })).toBeUndefined()
  await ui.unmount()
})

test('os termos são pílulas: o significado abre e fecha no clique', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  await $.tool.call({
    tool: TOOL,
    termos: [
      { termo: 'TME', significado: 'Tempo médio de espera.' },
      { termo: 'Base limpa', significado: 'A planilha sem duplicadas.' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: 'Tempo médio de espera.' })).toBeUndefined()
  await ui.press({ key: 'termo-0' })
  expect(await ui.find({ type: 'Text', text: 'Tempo médio de espera.' })).toBeDefined()
  await ui.press({ key: 'termo-1' })
  expect(await ui.find({ type: 'Text', text: 'Tempo médio de espera.' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'A planilha sem duplicadas.' })).toBeDefined()
  await ui.press({ key: 'termo-1' })
  expect(await ui.find({ type: 'Text', text: 'A planilha sem duplicadas.' })).toBeUndefined()
  await ui.unmount()
})

test('Já decidido mostra as mais recentes e guarda o resto atrás de um botão', async ($, on) => {
  world(on)
  await $.session.start(SESSION)
  await $.tool.call({
    tool: TOOL,
    decisoes_tomadas: [1, 2, 3, 4, 5, 6].map(n => ({ decisao: `Decisão ${n}.` })),
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'secao-decidido' })
  expect(await ui.find({ type: 'Text', text: 'Decisão 6.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Decisão 2.' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', text: 'Mostrar mais 2' })).toBeDefined()
  await ui.press({ key: 'decidido-todos' })
  expect(await ui.find({ type: 'Text', text: 'Decisão 1.' })).toBeDefined()
  await ui.unmount()
})

test('o arquivo final abre a lista de leitura, e o superado vai para os de apoio', async ($, on) => {
  const { opened } = world(on)
  on(
    'turn.step',
    stepOf(() => [
      { name: 'Write', input: { file_path: '/projeto/docs/rascunho.html', content: 'a' } },
      { name: 'Write', input: { file_path: '/projeto/docs/guia.pptx', content: 'a' } },
    ]),
  )
  await $.session.start(SESSION)
  await runStep($)
  await $.tool.call({
    tool: TOOL,
    arquivos_finais: ['/projeto/saida/painel.html'],
    arquivos_superados: ['/projeto/docs/rascunho.html'],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '2 para ler' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'PPTX' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^em saida · \d\d:\d\d$/ })).toBeDefined()
  // O superado sai da leitura mesmo sendo HTML.
  expect(await ui.find({ key: 'arquivo-/projeto/docs/rascunho.html' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', text: '▸ De apoio e superados (1)' })).toBeDefined()

  await ui.press({ key: 'arquivo-/projeto/saida/painel.html' })
  expect(opened).toEqual([['open', '/projeto/saida/painel.html']])
  await ui.unmount()
})

test('fora do Mac, o arquivo abre com o comando do sistema', async ($, on) => {
  const { opened } = world(on, new Map(), 'Linux')
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, arquivos_finais: ['/projeto/painel.html'] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'arquivo-/projeto/painel.html' })
  expect(opened).toEqual([['xdg-open', '/projeto/painel.html']])
  await ui.unmount()
})

const RELIDA = JSON.stringify({
  decisoes_abertas: [
    {
      pergunta: 'Publica a versão nova hoje?',
      do_que_se_trata: 'A versão está pronta e testada.',
      opcoes: [{ rotulo: 'Sim', o_que_acontece: 'Sai hoje.', recomendada: true }, { rotulo: 'Depois', o_que_acontece: 'Fica para amanhã.' }],
    },
  ],
  decisoes_encerradas: [QUESTION],
  fase: 'Revisão',
})

const reviewer = (on: On, text: string) => {
  const asked: { model: string; system?: string; prompt: string }[] = []
  on('session.messages', () => ({
    value: [
      { role: 'user', text: 'Pode comparar com o mês anterior.', toolUses: [] },
      { role: 'assistant', text: 'Feito. Publico hoje?', toolUses: [] },
    ],
  }))
  on('model.complete', (_, e) => {
    asked.push({ model: e.model, system: e.system, prompt: e.prompt })

    return {
      value: {
        isAnswered: true,
        text,
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })

  return asked
}

test('Atualizar relê a conversa por fora e acerta o painel sem escrever no chat', async ($, on) => {
  const { sent, drafts, stored } = world(on)
  const asked = reviewer(on, `Aqui está:\n${RELIDA}`)
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const refresh = await ui.find({ type: 'Button', text: '↻ Atualizar' })
  await ui.press({ key: refresh?.key ?? '' })

  expect(asked).toHaveLength(1)
  expect(asked[0]?.prompt).toContain(QUESTION)
  expect(asked[0]?.prompt).toContain('Publico hoje?')
  expect(await ui.find({ type: 'Text', text: 'Publica a versão nova hoje?' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Atualizado às' })).toBeDefined()
  expect((stored.get('quadro:s1') as { board: { phase?: string } }).board.phase).toBe('Revisão')
  expect(sent).toEqual([])
  expect(drafts).toEqual([])
  await ui.unmount()
})

test('uma resposta fora do formato não mexe no painel e diz que falhou', async ($, on) => {
  world(on)
  reviewer(on, 'Não sei.')
  await $.session.start(SESSION)
  await $.tool.call({ tool: TOOL, decisoes_abertas: [DECISION] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const refresh = await ui.find({ type: 'Button', text: '↻ Atualizar' })
  await ui.press({ key: refresh?.key ?? '' })

  expect(await ui.find({ type: 'Text', text: QUESTION })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Não consegui atualizar' })).toBeDefined()
  await ui.unmount()
})
