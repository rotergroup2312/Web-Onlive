export type SiteModuleStatus = 'active' | 'pending' | 'completed' | 'draft';
export type ModuleInputMode = 'editor' | 'zip';
export type ModuleCodeTab = 'html' | 'css' | 'js' | 'ts';

export interface ModuleZipFileMeta {
  path: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export interface SiteModuleItem {
  id: string;
  externalId: string;
  organizationId: string;
  websiteId: string;
  title: string;
  subtitle: string;
  category: string;
  status: SiteModuleStatus;
  notes: string;
  inputMode: ModuleInputMode;
  htmlCode: string | null;
  cssCode: string | null;
  jsCode: string | null;
  tsCode: string | null;
  compiledJs: string | null;
  entryPath: string | null;
  zipFiles: ModuleZipFileMeta[];
  currentVersion: number;
  updatedAt: string;
  createdAt: string;
}

export interface SiteModuleVersionItem {
  id: string;
  moduleId: string;
  versionNumber: number;
  inputMode: ModuleInputMode;
  htmlCode: string | null;
  cssCode: string | null;
  jsCode: string | null;
  tsCode: string | null;
  compiledJs: string | null;
  entryPath: string | null;
  zipFiles: ModuleZipFileMeta[];
  commitNote: string;
  createdBy: string;
  createdAt: string;
}

export interface TsCompileDiagnostic {
  line: number;
  column: number;
  text: string;
}

export interface TsCompileResult {
  ok: boolean;
  compiledJs: string;
  errors: TsCompileDiagnostic[];
}

export interface ModuleZipUploadResult {
  entryPath: string;
  htmlCode: string;
  cssCode: string;
  jsCode: string;
  tsCode: string;
  compiledJs: string;
  files: ModuleZipFileMeta[];
  warnings: string[];
  totalBytes: number;
}

export interface ModuleConsoleEntry {
  id: string;
  level: 'error' | 'warn';
  message: string;
  timestamp: string;
}
