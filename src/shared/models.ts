import type { AgentDef, AgentId, ToolKind } from './agents'
import type { Profile, ProviderId } from './profiles'
import type { Skill, SkillDraft } from './skills'
import type { AutonomyLevel } from './autonomy'
import type { SynthResult, VoiceChoice, VoiceOption, VoiceSource, VoiceSourceStatus } from './voice'
import type { UsageDetail, UsageSettings, UsageSettingsPatch, UsageSnapshot } from './usage'
import type { RunEvent, RunStatus } from './events'

export interface Project { id: string; path: string; name: string; lastOpenedAt: number }
export interface Conversation { id: string; projectId: string; title: string; createdAt: number }
export interface RunRow {
  id: string; conversationId: string; agentId: AgentId; prompt: string; status: RunStatus
  sessionId: string | null; startedAt: number; finishedAt: number | null; hasCheckpoint: boolean
  parentRunId: string | null
}
export interface ToolStatus { tool: ToolKind; installed: boolean; loggedIn: boolean; version?: string; hint?: string }
export type UndoResult = { ok: true } | { ok: false; conflicts: string[] }
export interface StartRunInput {
  projectPath: string; conversationId: string; agentId: AgentId; prompt: string
  /** Só runs-filhos de um pedido de time. */
  parentRunId?: string; model?: string; mode?: 'work' | 'consult' | 'lead'
  /** Pedido do líder (terminal): perfil do time que recebe o trabalho e se está no modo só plano. */
  profileId?: string; planOnly?: boolean
  /** Passo da esteira: Codex escreve na pasta do projeto (sem rede). Só em `startChild`. */
  write?: boolean
}

export type SkillRunError = 'PAID_NEEDS_CONFIRM' | 'INVALID_SKILL' | 'AGENT_UNAVAILABLE' | 'CANCELED' | 'TIMEOUT' | 'EMPTY_ANSWER' | 'AGENT_ERROR' | 'FAILED'
export type SkillRunResult<T> = ({ ok: true } & T) | { ok: false; error: SkillRunError }

/** API exposta ao renderer pelo preload como `window.time`. */
export interface TimeApi {
  pickFolder(): Promise<string | null>
  openProject(path: string): Promise<{ project: Project }>
  recentProjects(): Promise<Project[]>
  newConversation(projectId: string, title: string): Promise<Conversation>
  listConversations(projectId: string): Promise<Conversation[]>
  loadConversation(id: string): Promise<{ runs: RunRow[]; events: Record<string, RunEvent[]> }>
  startRun(input: StartRunInput): Promise<string>
  startTeam(input: { projectPath: string; conversationId: string; prompt: string; fullRound?: boolean; forcePlan?: boolean }): Promise<string>
  respondPlan(id: string, approved: boolean): Promise<void>
  respondLimit(id: string, pass: boolean): Promise<void>
  respondApproval(id: string, allowed: boolean): Promise<void>
  answerQuestion(id: string, answer: string): Promise<void>
  cancelRun(runId: string): Promise<void>
  undo(runId: string, paths?: string[]): Promise<UndoResult>
  patch(runId: string, path?: string): Promise<string>
  toolStatus(): Promise<Record<ToolKind, ToolStatus>>
  usageSnapshot(): Promise<UsageSnapshot>
  usageDetail(conversationId: string | null): Promise<UsageDetail>
  profiles(): Promise<Profile[]>
  removedAgents(): Promise<AgentDef[]>
  saveProfile(p: Profile): Promise<{ ok: true; profile: Profile } | { ok: false; errors: string[] }>
  deleteProfile(id: string): Promise<void>
  duplicateProfile(id: string, nome?: string): Promise<Profile>
  activeProfile(projectId: string): Promise<Profile>
  setActiveProfile(projectId: string, profileId: string): Promise<void>
  onProfiles(cb: (profiles: Profile[]) => void): () => void
  /** Nível de autonomia do projeto (padrão: Aceitar edições). */
  autonomy(projectPath: string): Promise<AutonomyLevel>
  setAutonomy(projectPath: string, level: AutonomyLevel): Promise<void>
  /** Parar tudo: cancela todo pedido ativo (todos os projetos e a fila) e as execuções de skill. */
  stopAll(): Promise<void>
  /** Quantos pedidos estão ativos agora. */
  activity(): Promise<number>
  onActivity(cb: (active: number) => void): () => void
  skills(): Promise<Skill[]>
  mcps(): Promise<import('./mcp').McpServerDef[]>
  saveMcp(input: { def: unknown; secrets?: Record<string, string> }): Promise<{ ok: true; def: import('./mcp').McpServerDef } | { ok: false; errors: string[] }>
  removeMcp(id: string): Promise<void>
  setMcpTool(input: { id: string; tool: string; read: boolean }): Promise<void>
  setMcpEnabled(input: { id: string; enabled: boolean }): Promise<void>
  setMcpAccess(input: { id: string; mode: 'read' | 'write'; agents: 'all' | string[] }): Promise<void>
  mcpImportable(): Promise<{ nome: string; transport: import('./mcp').McpTransport }[]>
  importMcp(nome: string): Promise<{ ok: true; def: import('./mcp').McpServerDef } | { ok: false; errors: string[] }>
  retestMcp(id: string): Promise<{ ok: true; def: import('./mcp').McpServerDef } | { ok: false; errors: string[] }>
  saveSkill(s: Skill): Promise<{ ok: true; skill: Skill } | { ok: false; errors: string[] }>
  deleteSkill(id: string): Promise<void>
  createSkill(i: { draftId: string; request: string; creatorId: AgentId; confirmPaid?: boolean }): Promise<SkillRunResult<{ skill: SkillDraft }>>
  testSkill(i: { draftId: string; skill: SkillDraft; agentId: AgentId; task: string; projectPath?: string; confirmPaid?: boolean }): Promise<SkillRunResult<{ answer: string }>>
  improveSkill(i: { draftId: string; skill: SkillDraft; creatorId: AgentId; task: string; answer: string; feedback?: string; confirmPaid?: boolean }): Promise<SkillRunResult<{ skill: SkillDraft }>>
  cancelSkill(draftId: string): Promise<void>
  providerKeys(): Promise<Record<ProviderId, boolean>>
  providerModels(provider: ProviderId): Promise<{ id: string; name: string }[]>
  agentStatus(projectId: string): Promise<Record<AgentId, { ok: boolean; hint?: string }>>
  /** Aparência dos mascotes por agente. */
  browserState(): Promise<import('./browser').BrowserState>
  browserBounds(b: import('./browser').BrowserBounds | null): Promise<void>
  browserSelect(id: AgentId): Promise<void>
  browserTakeover(id: AgentId): Promise<void>
  browserRelease(): Promise<void>
  browserNavigate(url: string): Promise<void>
  browserBack(): Promise<void>
  browserReload(): Promise<void>
  browserClose(id: AgentId): Promise<void>
  browserReset(): Promise<void>
  onBrowser(cb: (s: import('./browser').BrowserState) => void): () => void
  looks(): Promise<Record<string, import('./look').Look>>
  setLook(i: { agentId: AgentId; look: import('./look').Look | null }): Promise<Record<string, import('./look').Look>>
  /** Vozes (design §6). */
  voiceStatus(): Promise<VoiceSourceStatus>
  voiceList(i: { source: VoiceSource; all?: boolean }): Promise<{ voices: VoiceOption[]; error?: string }>
  voiceChoice(agentId: AgentId): Promise<VoiceChoice>
  setVoice(i: { agentId: AgentId; choice: VoiceChoice }): Promise<void>
  synthesize(i: { agentId: AgentId; text: string; name?: string }): Promise<SynthResult>
  setVoiceKey(key: string): Promise<void>
  removeVoiceKey(): Promise<void>
  voiceMuted(): Promise<boolean>
  setVoiceMuted(muted: boolean): Promise<void>
  setProviderKey(provider: ProviderId, key: string): Promise<void>
  removeProviderKey(provider: ProviderId): Promise<void>
  updateInfo(): Promise<{ version: string; url: string } | null>
  onUpdate(cb: (u: { version: string; url: string }) => void): () => void
  openUpdate(): Promise<void>
  usageSettings(): Promise<UsageSettings>
  updateUsageSettings(s: UsageSettingsPatch): Promise<void>
  onUsage(cb: (s: UsageSnapshot) => void): () => void
  onRunEvent(cb: (runId: string, ev: RunEvent) => void): () => void
}
