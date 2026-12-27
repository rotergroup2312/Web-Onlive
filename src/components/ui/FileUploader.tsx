import { useRef, useState } from 'react';
import { UploadCloud, FileText, X } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface FileUploaderProps {
  label?: string;
  accept?: string;
  multiple?: boolean;
  onFilesChange: (files: File[]) => void;
  hint?: string;
}

export function FileUploader({
  label,
  accept,
  multiple = false,
  onFilesChange,
  hint = 'PNG, JPG, SVG, PDF (maks. 10MB)',
}: FileUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const handleSelect = (incoming: FileList | null) => {
    if (!incoming) return;
    const list = Array.from(incoming);
    const next = multiple ? [...files, ...list] : list.slice(0, 1);
    setFiles(next);
    onFilesChange(next);
  };

  const removeAt = (idx: number) => {
    const next = files.filter((_, i) => i !== idx);
    setFiles(next);
    onFilesChange(next);
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      {label && (
        <span className="text-xs font-semibold text-[var(--wo-text-secondary)]">{label}</span>
      )}
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleSelect(e.dataTransfer.files);
        }}
        className={cn(
          'w-full rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer',
          dragging
            ? 'border-[#FF4E00] bg-[#FF4E00]/10'
            : 'border-[var(--wo-glass-border-strong)] hover:border-[#FF4E00]/70 bg-[var(--wo-input-bg)]'
        )}
      >
        <UploadCloud className="w-7 h-7 text-[#FF4E00]" />
        <span className="text-sm font-semibold text-[var(--wo-text-primary)]">
          Fayl yükləmək üçün klikləyin və ya buraya sürükləyin
        </span>
        <span className="text-xs text-[var(--wo-text-muted)]">{hint}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(e) => handleSelect(e.target.files)}
      />
      {files.length > 0 && (
        <div className="flex flex-col gap-1.5 mt-1">
          {files.map((file, idx) => (
            <div
              key={`${file.name}-${idx}`}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl glass-surface-subtle text-xs"
            >
              <span className="flex items-center gap-2 truncate text-[var(--wo-text-primary)]">
                <FileText className="w-4 h-4 text-[#FF4E00] shrink-0" />
                <span className="truncate">{file.name}</span>
              </span>
              <button
                type="button"
                aria-label={`${file.name} faylını sil`}
                onClick={() => removeAt(idx)}
                className="text-[var(--wo-text-muted)] hover:text-red-500 p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
