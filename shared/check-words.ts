const FAILED: Record<string, boolean> = { VERIFIED: false, CHECKED: false, FAILED: true, CHECK_FAILED: true };

/** Whether the check behind the result of a run failed. Undefined when it says nothing of one that ran, or when all it was
 *  about has been put back. */
export const checkFailed = (result: { word?: unknown; undo?: unknown }): boolean | undefined => {
  const undo = result.undo as { ready?: boolean; done?: unknown } | undefined;
  return undo?.done && !undo.ready ? undefined : FAILED[String(result.word)];
};
