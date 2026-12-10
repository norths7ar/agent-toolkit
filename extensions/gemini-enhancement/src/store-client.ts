import type {
  StoreMutationRequest,
  StoreMutationResponse,
  StoreMutationResult,
  StoreOperation,
} from "./store-operations.ts";

/** Sends deltas to the shared background writer instead of writing a tab-local snapshot. */
export async function mutateStore(operations: StoreOperation[]): Promise<StoreMutationResult> {
  const request: StoreMutationRequest = { type: "gnd-mutate-store", operations };
  const response = await chrome.runtime.sendMessage<StoreMutationRequest, StoreMutationResponse>(
    request,
  );
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.result;
}
