export interface PaginationParams {
  page?: number;
  limit?: number;
  cursor?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total?: number;
  page?: number;
  limit?: number;
  nextCursor?: string;
  hasMore: boolean;
}

export interface QueryParams extends PaginationParams {
  updatedFrom?: string;
  updatedTo?: string;
}