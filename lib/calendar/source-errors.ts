export class SourceConfigurationError extends Error {}

export class SourceUnavailableError extends Error {
  constructor(
    readonly code: 'NOTION_HTTP_ERROR' | 'NOTION_REQUEST_FAILED' | 'NOTION_INVALID_RESPONSE' | 'NOTION_INCOMPLETE',
    readonly status?: number,
    readonly retryAfter?: string,
  ) {
    super(code)
  }
}
