export interface DocChunk {
  id: string;
  path: string;
  content: string;
  imagePaths?: string[];
}

export interface RetrievedDocChunk extends DocChunk {
  score: number;
}

export interface IngestionMetadata {
  lastSuccessAt?: string;
  sourceRevision?: string;
  lastError?: string;
}
