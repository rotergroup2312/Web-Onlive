export type MediaSourceType = 'upload' | 'link';
export type MediaItemStatus = 'active' | 'pending' | 'completed' | 'draft';

export interface MediaLibraryItemDto {
  id: string;
  externalId: string;
  organizationId: string;
  websiteId: string;
  title: string;
  subtitle: string;
  category: string;
  status: MediaItemStatus;
  sourceType: MediaSourceType;
  url: string;
  assetId: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFileUploadResult {
  assetId: string;
  url: string;
  fileName: string;
  mimeType: string;
  ext: string;
  sizeBytes: number;
  sha256: string;
}
