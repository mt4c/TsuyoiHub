export interface AgentRegistration {
  readonly agentId: string;
  readonly name: string;
  readonly role?: string;
  readonly repo?: string;
  readonly provider?: string;
  readonly capabilities: readonly string[];
  readonly registeredAt: string;
  readonly lastSeenAt: string;
}

export interface RegisterAgentInput {
  readonly agentId: string;
  readonly name: string;
  readonly role?: string;
  readonly repo?: string;
  readonly provider?: string;
  readonly capabilities?: readonly string[];
}

export interface BusMessage {
  readonly id: string;
  readonly topic: string;
  readonly senderId: string;
  readonly recipientId?: string;
  readonly correlationId?: string;
  readonly payload: unknown;
  readonly createdAt: string;
}

export interface PublishInput {
  readonly topic: string;
  readonly senderId: string;
  readonly recipientId?: string;
  readonly correlationId?: string;
  readonly payload: unknown;
}

export interface ConsumeOptions {
  readonly agentId: string;
  readonly topic?: string;
  readonly limit?: number;
  readonly autoAck?: boolean;
}

export interface WaitMessagesOptions extends ConsumeOptions {
  readonly timeoutMs?: number;
}

export type BusTaskStatus = "open" | "claimed" | "completed";

export interface BusTask {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly status: BusTaskStatus;
  readonly createdBy: string;
  readonly claimedBy?: string;
  readonly requiredCapabilities: readonly string[];
  readonly kbRefs: readonly string[];
  readonly resultSummary?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt?: string;
}

export interface CreateTaskInput {
  readonly title: string;
  readonly description: string;
  readonly createdBy: string;
  readonly requiredCapabilities?: readonly string[];
  readonly kbRefs?: readonly string[];
}

export interface CompleteTaskInput {
  readonly taskId: string;
  readonly agentId: string;
  readonly resultSummary?: string;
  readonly kbRefs?: readonly string[];
}

export type BusEvent =
  | { readonly type: "agent.registered"; readonly data: AgentRegistration }
  | { readonly type: "message.published"; readonly data: BusMessage }
  | { readonly type: "task.created"; readonly data: BusTask }
  | { readonly type: "task.claimed"; readonly data: BusTask }
  | { readonly type: "task.completed"; readonly data: BusTask };

/**
 * Local agent service bus enabling multi-agent discovery, messaging, and cooperation.
 */
export interface AgentServiceBus {
  registerAgent(agent: RegisterAgentInput): Promise<AgentRegistration>;
  heartbeat(agentId: string): Promise<boolean>;
  listAgents(): Promise<readonly AgentRegistration[]>;
  publish(input: PublishInput): Promise<BusMessage>;
  consume(options: ConsumeOptions): Promise<readonly BusMessage[]>;
  waitForMessages(options: WaitMessagesOptions): Promise<readonly BusMessage[]>;
  acknowledge(messageId: string, agentId: string): Promise<void>;
  createTask(input: CreateTaskInput): Promise<BusTask>;
  listTasks(status?: BusTaskStatus): Promise<readonly BusTask[]>;
  claimTask(taskId: string, agentId: string): Promise<BusTask | undefined>;
  completeTask(input: CompleteTaskInput): Promise<BusTask | undefined>;
  subscribe(listener: (event: BusEvent) => void): () => void;
}
