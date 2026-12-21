export type ContractOverheadReport = {
  seededTurns: number;
  contractTurns: number;
  addedEngineMsPerTurn: number;
  typicalEditTurnMs: number;
  addedPctOfTypicalEditTurn: number;
  over20Pct: boolean;
  tokenMethod: string;
  promptDeltaChars: number;
  averageContractBlockChars: number;
  tokensPerTurnEstimate: { methodPromptTokens: number; contractOutputTokens: number; total: number };
  warning?: string;
};

export function measureContractOverhead(): Promise<ContractOverheadReport>;
