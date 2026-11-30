import type { Color, ElementTable, RenderElement } from 'claude-code'

import type { Board, Decision, Field, FileEntry, Refresh, SectionId, Step, View } from '../types'
import {
  isReadable,
  kindOf,
  nameOf,
  pendingText,
  planText,
  progressText,
  whenText,
} from './board'

export type Scene = {
  ui: ElementTable
  board: Board
  view: View
  refresh: Refresh
  now: number
  cwd: string
  isWidget: boolean
  // O painel tem o foco do teclado: as teclas valem sem clicar.
  isFocused: boolean
  // A superfície desenha campo de texto no painel (o app de celular ainda não).
  canType: boolean
  draftOf: (id: string) => string
  onOpenFile: (path: string) => Promise<unknown>
  onResolve: (id: string) => Promise<unknown>
  // Um clique numa opção manda a resposta ao chat; "responder" só a começa.
  onAnswer: (open: Decision, label: string) => Promise<unknown>
  onReply: (open: Decision) => Promise<unknown>
  onSelect: (id: string) => Promise<unknown>
  onEdit: (id: string, field?: Field) => Promise<unknown>
  onDraft: (id: string, text: string) => void
  onSubmitText: (open: Decision, field: Field, text: string) => Promise<unknown>
  onDone: (open: Decision) => Promise<unknown>
  onToggleFiles: () => Promise<unknown>
  onToggleSettled: () => Promise<unknown>
  onPickTerm: (term: string) => Promise<unknown>
  onToggleSection: (id: SectionId) => Promise<unknown>
  // Relê a conversa por fora e acerta o painel, sem escrever no chat.
  onRefresh: () => Promise<unknown>
}

// A aba do app diz só "Plugin": o nome e a marca do painel vão no topo dele.
export const NAME = '◎ Situação'

const SETTLED_SHOWN = 4
const STEP_MARKS: Record<Step['status'], string> = {
  completed: '✓',
  in_progress: '●',
  pending: '○',
}
const SOURCES: Record<Decision['source'], string | undefined> = {
  anotada: undefined,
  opcoes: 'Perguntado no cartão de opções.',
  fecho: 'Perguntado no fim da resposta.',
}

type Section = {
  id: SectionId
  title: string
  // O resumo que continua à vista com a seção fechada.
  aside: string
  // A cor de quem pede atenção; sem ela, a moldura fica discreta.
  tone?: Color
  body: RenderElement
}

// A cor dos títulos: uma cor do tema, que acompanha o claro e o escuro.
const TITLE_COLOR: Color = 'suggestion'

/**
 * Um cartão com moldura e um botão que abre e fecha o conteúdo. Dentro de um
 * botão o app ignora tamanho, peso e cor do texto: o título fica fora dele.
 */
const section = (scene: Scene, { id, title, aside, tone, body }: Section) => {
  const { Box, Button, Text } = scene.ui
  const isClosed = scene.view.closed.includes(id)

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={tone}
      borderDimColor={tone === undefined}
      paddingX={1}
    >
      <Box
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
        gap={1}
        marginBottom={isClosed ? 0 : 1}
      >
        <Box flexDirection="column" flexShrink={1}>
          <Text size="heading" weight="bold" color={tone ?? TITLE_COLOR}>
            {title}
          </Text>
          <Text color={tone} dimColor={tone === undefined}>
            {aside}
          </Text>
        </Box>
        <Button
          key={`secao-${id}`}
          variant="secondary"
          label={isClosed ? '▸ Abrir' : '▾ Fechar'}
          onPress={() => scene.onToggleSection(id)}
        />
      </Box>
      {!isClosed && body}
    </Box>
  )
}

const field = ({ ui }: Scene, label: string, text: string, maxLines: number) => {
  const { Box, Text } = ui

  return (
    <Box flexDirection="column">
      <Text dimColor size="caption">
        {label.toUpperCase()}
      </Text>
      <Text maxLines={maxLines}>{text}</Text>
    </Box>
  )
}

const choiceRow = (scene: Scene, open: Decision, index: number, hasKeys: boolean) => {
  const { Box, Button, Text } = scene.ui
  const choice = open.choices?.[index]
  if (choice === undefined) return undefined

  // A pergunta do cartão de opções só se responde no próprio cartão.
  const isAnswerable = open.source !== 'opcoes'

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        {isAnswerable ? (
          <Button
            key={`escolha-${open.id}-${index}`}
            variant={choice.isRecommended === true ? 'primary' : 'secondary'}
            label={choice.label}
            {...(hasKeys && index < 9 ? { hotkey: String(index + 1) } : {})}
            onPress={() => scene.onAnswer(open, choice.label)}
          />
        ) : (
          <Text weight="semibold">{`○ ${choice.label}`}</Text>
        )}
        {choice.isRecommended === true && <Text color="success">recomendada</Text>}
      </Box>
      {choice.effect !== undefined && (
        <Text dimColor maxLines={3}>
          {choice.effect}
        </Text>
      )}
    </Box>
  )
}

// O que espera pela pessoa, na ordem do painel: decisões, depois os passos dela.
const pendingOf = (board: Board) => [
  ...board.decisions.filter(open => open.isStep !== true),
  ...board.decisions.filter(open => open.isStep === true),
]

const selectedOf = ({ board, view }: Scene) => {
  const pending = pendingOf(board)

  return pending.find(open => open.id === view.selected) ?? pending[0]
}

const textField = (scene: Scene, open: Decision, field: Field) => {
  if (!('Input' in scene.ui)) return undefined
  const { Box, Button, Input } = scene.ui
  const isReason = field === 'motivo'

  return (
    <Box flexDirection="column" gap={1}>
      <Input
        key={`campo-${open.id}-${field}`}
        label={isReason ? 'Motivo (opcional) › ' : 'Resposta › '}
        placeholder={isReason ? 'Enter recusa o passo' : 'Enter manda ao chat. Não cole senhas nem chaves.'}
        submitLabel={isReason ? 'recusar' : 'enviar'}
        value={scene.draftOf(open.id)}
        autoFocus
        onInput={text => scene.onDraft(open.id, text)}
        onSubmit={text => scene.onSubmitText(open, field, text)}
      />
      <Button key={`cancelar-${open.id}`} plain dimColor label="Cancelar" onPress={() => scene.onEdit(open.id)} />
    </Box>
  )
}

// Responder escrevendo: no campo do painel, ou no campo de texto do chat onde
// o painel não desenha um.
const replyButton = (scene: Scene, open: Decision, label: string) => {
  const { Button } = scene.ui

  return (
    <Button
      key={`responder-${open.id}`}
      plain
      hotkey="r"
      label={label}
      onPress={() => (scene.canType ? scene.onEdit(open.id, 'resposta') : scene.onReply(open))}
    />
  )
}

const actionsOf = (scene: Scene, open: Decision) => {
  const { Box, Button, Text } = scene.ui
  const { file } = open
  const opener = file !== undefined && (
    <Button
      key={`ver-${open.id}`}
      plain
      hotkey="o"
      label={`Abrir ${nameOf(file, scene.cwd)}`}
      onPress={() => scene.onOpenFile(file)}
    />
  )
  const dismiss = (
    <Button key={`resolver-${open.id}`} plain hotkey="x" label="Dispensar" onPress={() => scene.onResolve(open.id)} />
  )

  if (open.isStep === true) {
    return (
      <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
        <Button key={`feito-${open.id}`} plain hotkey="d" label="Feito" onPress={() => scene.onDone(open)} />
        {replyButton(scene, open, 'Responder…')}
        <Button
          key={`recusar-${open.id}`}
          plain
          hotkey="x"
          label={scene.canType ? 'Recusar…' : 'Recusar'}
          onPress={() =>
            scene.canType ? scene.onEdit(open.id, 'motivo') : scene.onSubmitText(open, 'motivo', '')
          }
        />
        {opener}
      </Box>
    )
  }

  if (open.source === 'opcoes') {
    return (
      <Box flexDirection="column" gap={1}>
        <Text dimColor>Responda no cartão que está na conversa.</Text>
        <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
          {dismiss}
          {opener}
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
      {replyButton(scene, open, (open.choices ?? []).length > 0 ? 'Outra resposta…' : 'Responder…')}
      {dismiss}
      {opener}
    </Box>
  )
}

const decisionCard = (scene: Scene, open: Decision) => {
  const { Box, Text } = scene.ui
  const origin = SOURCES[open.source]
  const choices = open.choices ?? []
  const editing = scene.view.editing?.id === open.id ? scene.view.editing.field : undefined

  return (
    <Box key={`cartao-${open.id}`} flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Text weight="bold">{open.question}</Text>
        {open.about !== undefined && <Text maxLines={6}>{open.about}</Text>}
        {open.about === undefined && origin !== undefined && (
          <Text dimColor>{`${origin} Sem contexto anotado.`}</Text>
        )}
      </Box>
      {choices.length > 0 && (
        <Box flexDirection="column" gap={1}>
          {choices.map((_, index) => choiceRow(scene, open, index, editing === undefined))}
        </Box>
      )}
      {open.recommendation !== undefined &&
        field(scene, 'Por que recomendo', open.recommendation, 4)}
      {editing === undefined ? actionsOf(scene, open) : textField(scene, open, editing)}
    </Box>
  )
}

// Os outros ficam numa linha: um clique abre o item e passa as teclas para ele.
const pendingRow = (scene: Scene, open: Decision) => {
  const { Button } = scene.ui

  return (
    <Button
      key={`abrir-${open.id}`}
      plain
      dimColor
      label={`▸ ${open.question}`}
      onPress={() => scene.onSelect(open.id)}
    />
  )
}

/** Decisões e passos ficam em blocos próprios: pedem coisas diferentes da pessoa. */
const group = (scene: Scene, title: string, tone: Color, items: Decision[], selected?: Decision) => {
  const { Box, Text } = scene.ui
  if (items.length === 0) return undefined

  return (
    <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1} gap={1}>
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text color={tone} weight="bold">
          {title.toUpperCase()}
        </Text>
        <Text color={tone}>{String(items.length)}</Text>
      </Box>
      {items.map(open => (open === selected ? decisionCard(scene, open) : pendingRow(scene, open)))}
    </Box>
  )
}

const decisionsOf = (scene: Scene) => {
  const { Box, Text } = scene.ui
  const { decisions } = scene.board
  const selected = selectedOf(scene)

  return section(scene, {
    id: 'decisoes',
    title: 'Precisa de você',
    aside: String(decisions.length),
    tone: decisions.length === 0 ? undefined : 'warning',
    body:
      decisions.length === 0 ? (
        <Text dimColor>Nada espera por você agora.</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          {group(scene, 'Decisões', 'warning', decisions.filter(open => open.isStep !== true), selected)}
          {group(scene, 'Seus passos', 'suggestion', decisions.filter(open => open.isStep === true), selected)}
          <Text dimColor size="caption">
            {scene.isFocused ? 'Esc volta ao campo de texto' : 'Clique, ou ctrl+x tab para usar as teclas'}
          </Text>
        </Box>
      ),
  })
}

const nowOf = (scene: Scene) => {
  const { Box, Text } = scene.ui
  const { isBusy, since, doing, phase } = scene.board
  const state = isBusy ? 'Trabalhando' : 'Parado'

  return section(scene, {
    id: 'agora',
    title: 'Agora',
    aside: since === 0 ? '' : state,
    body: (
      <Box flexDirection="column">
        <Text weight="semibold">
          {since === 0 ? 'Ainda sem atividade.' : `${state} desde ${whenText(since, scene.now)}`}
        </Text>
        {phase !== undefined && <Text>{`Fase: ${phase}`}</Text>}
        {doing !== '' && (
          <Text dimColor wrap="truncate-end">
            {isBusy ? doing : `Último passo: ${doing}`}
          </Text>
        )}
      </Box>
    ),
  })
}

const planOf = (scene: Scene) => {
  const { Box, Text } = scene.ui
  const { steps } = scene.board

  return section(scene, {
    id: 'plano',
    title: 'Plano',
    aside: planText(steps) ?? '',
    body: (
      <Box flexDirection="column">
        {steps.map(step => (
          <Text
            dimColor={step.status === 'completed'}
            weight={step.status === 'in_progress' ? 'bold' : undefined}
          >
            {`${STEP_MARKS[step.status]} ${step.text}`}
          </Text>
        ))}
      </Box>
    ),
  })
}

const fileFacts = (file: FileEntry, scene: Scene) => {
  const name = nameOf(file.path, scene.cwd)
  const folder = name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : undefined

  return [
    file.mark === 'superado' && 'superado',
    folder !== undefined && `em ${folder}`,
    file.writes > 1 && `${file.writes} alterações`,
    whenText(file.at, scene.now),
  ]
    .filter(fact => fact !== false)
    .join(' · ')
}

const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Um arquivo que a pessoa abre para ler: nome em destaque e botão de abrir. */
const readingRow = (scene: Scene, file: FileEntry) => {
  const { Box, Button, Text } = scene.ui
  const isFinal = file.mark === 'final'

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
      <Box flexDirection="column" flexShrink={1}>
        <Box flexDirection="row" gap={1}>
          <Text mono size="caption" color="suggestion">
            {kindOf(file.path)}
          </Text>
          {isFinal && (
            <Text size="caption" weight="bold" color="success">
              FINAL
            </Text>
          )}
        </Box>
        <Text weight="bold" wrap="truncate-middle">
          {baseOf(file.path)}
        </Text>
        <Text dimColor size="caption">
          {fileFacts(file, scene)}
        </Text>
      </Box>
      <Button
        key={`arquivo-${file.path}`}
        variant={isFinal ? 'primary' : 'secondary'}
        label="Abrir"
        onPress={() => scene.onOpenFile(file.path)}
      />
    </Box>
  )
}

const supportRow = (scene: Scene, file: FileEntry) => {
  const { Box, Button, Text } = scene.ui

  return (
    <Box flexDirection="row" justifyContent="space-between" gap={1}>
      <Button key={`arquivo-${file.path}`} plain dimColor onPress={() => scene.onOpenFile(file.path)}>
        {nameOf(file.path, scene.cwd)}
      </Button>
      <Text dimColor size="caption">
        {file.mark === 'superado' ? `superado · ${whenText(file.at, scene.now)}` : whenText(file.at, scene.now)}
      </Text>
    </Box>
  )
}

const byRecent = (a: FileEntry, b: FileEntry) => b.at - a.at

const isForReading = (file: FileEntry) =>
  file.mark === 'final' || (file.mark === undefined && isReadable(file.path))

// O arquivo final vem primeiro; depois, o que foi mexido por último.
const byReadingOrder = (a: FileEntry, b: FileEntry) =>
  Number(b.mark === 'final') - Number(a.mark === 'final') || byRecent(a, b)

const filesOf = (scene: Scene) => {
  const { Box, Button, Text } = scene.ui
  const { files } = scene.board
  const reading = files.filter(isForReading).sort(byReadingOrder)
  const support = files.filter(file => !isForReading(file)).sort(byRecent)
  const isOpen = scene.view.areAllFilesShown

  return section(scene, {
    id: 'arquivos',
    title: 'Arquivos',
    aside: `${reading.length} para ler`,
    body: (
      <Box flexDirection="column" gap={1}>
        {reading.length === 0 && <Text dimColor>Nenhum arquivo para ler ainda.</Text>}
        {reading.map(file => readingRow(scene, file))}
        {support.length > 0 && (
          <Box flexDirection="column">
            <Button key="arquivos-todos" plain dimColor onPress={scene.onToggleFiles}>
              {`${isOpen ? '▾' : '▸'} De apoio e superados (${support.length})`}
            </Button>
            {isOpen && support.map(file => supportRow(scene, file))}
          </Box>
        )}
      </Box>
    ),
  })
}

// Um termo por pílula: o painel fica leve e o significado abre no clique.
const termsOf = (scene: Scene) => {
  const { Box, Button, Text } = scene.ui
  const { terms } = scene.board
  const picked = terms.find(known => known.term === scene.view.term)

  return section(scene, {
    id: 'termos',
    title: 'Termos',
    aside: String(terms.length),
    body: (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {terms.map((known, index) => (
            <Button
              key={`termo-${index}`}
              variant={known === picked ? 'primary' : 'secondary'}
              label={known.term}
              onPress={() => scene.onPickTerm(known.term)}
            />
          ))}
        </Box>
        {picked === undefined ? (
          <Text dimColor>Clique num termo para ver o que significa.</Text>
        ) : (
          <Box flexDirection="column">
            <Text weight="bold">{picked.term}</Text>
            <Text>{picked.meaning}</Text>
          </Box>
        )}
      </Box>
    ),
  })
}

const settledOf = (scene: Scene) => {
  const { Box, Button, Text } = scene.ui
  const { settled } = scene.board
  const isOpen = scene.view.areAllSettledShown
  const recent = [...settled].reverse()
  const hidden = settled.length - SETTLED_SHOWN

  return section(scene, {
    id: 'decidido',
    title: 'Já decidido',
    aside: String(settled.length),
    body: (
      <Box flexDirection="column" gap={1}>
        {(isOpen ? recent : recent.slice(0, SETTLED_SHOWN)).map(item => (
          <Box flexDirection="row" gap={1}>
            <Text color="success">✓</Text>
            <Box flexShrink={1}>
              <Text maxLines={3}>{item.text}</Text>
            </Box>
          </Box>
        ))}
        {hidden > 0 && (
          <Button
            key="decidido-todos"
            label={isOpen ? 'Mostrar menos' : `Mostrar mais ${hidden}`}
            onPress={scene.onToggleSettled}
          />
        )}
      </Box>
    ),
  })
}

/** O painel inteiro, ou a miniatura quando o app o mostra reduzido. */
const refreshText = ({ refresh, now }: Scene) => {
  if (refresh.status === 'lendo') return 'Lendo a conversa…'
  if (refresh.status === 'falhou') return `Não consegui atualizar: ${refresh.reason ?? 'erro'}`

  return refresh.at === undefined ? 'Relê a conversa e acerta o painel' : `Atualizado às ${whenText(refresh.at, now)}`
}

const refreshRow = (scene: Scene) => {
  const { Box, Button, Text } = scene.ui

  return (
    <Box flexDirection="row" alignItems="center" columnGap={2}>
      <Button
        key="atualizar"
        variant="secondary"
        label={scene.refresh.status === 'lendo' ? 'Atualizando…' : '↻ Atualizar'}
        hotkey="a"
        onPress={scene.onRefresh}
      />
      <Text dimColor color={scene.refresh.status === 'falhou' ? 'error' : undefined} wrap="truncate-end">
        {refreshText(scene)}
      </Text>
    </Box>
  )
}

export const drawPane = (scene: Scene): RenderElement => {
  const { Box, Text } = scene.ui
  const { board } = scene

  if (scene.isWidget) {
    return (
      <Box flexDirection="column">
        <Text weight="semibold">{pendingText(board)}</Text>
        <Text dimColor wrap="truncate-end">
          {progressText(board)}
        </Text>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column" gap={1} marginBottom={1}>
        <Text size="title" weight="bold">
          {NAME}
        </Text>
        {refreshRow(scene)}
        {board.decisions.length > 0 && (
          <Text color="warning" weight="bold">{`● ${pendingText(board)}`}</Text>
        )}
      </Box>
      {decisionsOf(scene)}
      {nowOf(scene)}
      {board.steps.length > 0 && planOf(scene)}
      {board.files.length > 0 && filesOf(scene)}
      {board.terms.length > 0 && termsOf(scene)}
      {board.settled.length > 0 && settledOf(scene)}
    </Box>
  )
}
