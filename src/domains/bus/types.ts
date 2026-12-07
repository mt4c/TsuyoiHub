export interface AgentRegistration {
  readonly agentId: string;
  readonly name: string;
  readonly provider?: string;
  readonly capabilities: readonly string[];
  readonly registeredAt: string;
  readonly lastSeenAt: string;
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
}

/**
 * Local agent service bus enabling multi-agent discovery, messaging, and cooperation.
 */
export interface AgentServiceBus {
  registerAgent(agent: Omit<AgentRegistration, "registeredAt" | "lastSeenAt">): Promise<AgentRegistration>;
  listAgents(): Promise<readonly AgentRegistration[]>;
  publish(input: PublishInput): Promise<BusMessage>;
  consume(options: ConsumeOptions): Promise<readonly BusMessage[]>;
  acknowledge(messageId: string, agentId: string): Promise<void>;
}
