import { APICallError, RetryError } from "ai";

import { mapOpenAiTimeout, openAiHttpError } from "./openai-errors";

/**
 * The AI SDK's failures as the shared OpenAI failures. After `maxRetries` the SDK wraps the
 * attempts in a `RetryError`; the last attempt says why it finally failed.
 */
export function mapSdkError(error: unknown, timeout: AbortSignal): unknown {
  const last = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(last) && last.statusCode !== undefined) {
    return openAiHttpError("parse", last.statusCode, last.responseBody, last);
  }
  // The SDK never retries an abort, so a timeout always arrives unwrapped.
  return mapOpenAiTimeout("parse", error, timeout);
}
