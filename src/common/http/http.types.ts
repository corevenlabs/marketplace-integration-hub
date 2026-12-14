export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';

export type HttpBodyType = 'json' | 'form' | 'xml' | 'multipart';

export interface HttpRequestOptions {
  url: string;

  method?: HttpMethod;

  headers?: Record<string, string>;

  query?: Record<string, string | number | boolean | undefined>;

  body?: unknown;

  bodyType?: HttpBodyType;

  timeout?: number;

  provider?: string;
}

export interface HttpResponse<T = unknown> {
  status: number;

  headers: Record<string, string>;

  data: T;
}
