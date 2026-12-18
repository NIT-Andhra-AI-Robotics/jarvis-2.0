import { useDropzone } from 'react-dropzone'
import { Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { extLabel } from '../format'

interface UploadDropzoneProps {
  extensions: string[]
  maxMb: number
  /** Where new files go, shown under the drop area. */
  targetLabel: string
  onFiles: (files: File[]) => void
}

/**
 * Compact drag-and-drop area that also opens the file picker on click, Enter or Space.
 * Every dropped file is passed on, including unsupported ones, so the upload list can
 * say exactly why a file was refused.
 */
export function UploadDropzone({ extensions, maxMb, targetLabel, onFiles }: UploadDropzoneProps) {
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    multiple: true,
    onDrop: (accepted, rejected) => onFiles([...accepted, ...rejected.map((r) => r.file)]),
  })

  return (
    <div>
      <div
        {...getRootProps({
          'aria-label': 'Upload documents: drop files here or press Enter to choose files',
          className: cn(
            'group flex cursor-pointer items-center gap-3 rounded-[12px] border border-dashed px-4 py-3.5 transition-colors',
            isDragActive ? 'border-arc bg-arc/10' : 'border-line bg-field hover:border-arc/60 hover:bg-arc/5',
          ),
        })}
      >
        <input {...getInputProps()} accept={extensions.join(',')} />
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-arc/12 text-arc">
          <Upload className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] text-ink">
            {isDragActive ? (
              'Drop to upload'
            ) : (
              <>
                <span className="font-medium">Drop files</span> or{' '}
                <span className="text-arc underline underline-offset-2">browse</span>
              </>
            )}
          </span>
          <span className="block text-[12.5px] text-muted">
            {extensions.map(extLabel).join(', ')} · up to {maxMb} MB
          </span>
        </span>
      </div>
      <p className="mt-1.5 truncate px-1 text-[12.5px] text-muted">
        Uploading to <span className="text-ink/90">{targetLabel}</span>
      </p>
    </div>
  )
}
