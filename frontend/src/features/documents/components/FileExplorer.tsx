import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  Eye,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { downloadUrl } from '../api'
import { STAGE_LABEL, extLabel, folderAndDescendants, folderPath, formatDate, formatSize } from '../format'
import {
  useCancelProcessing,
  useCreateFolder,
  useDeleteDocument,
  useDeleteFolder,
  useMoveDocument,
  useMoveFolder,
  useRenameDocument,
  useRenameFolder,
} from '../hooks'
import type { KbDocument, KbFolder } from '../types'
import { DocumentViewer } from './DocumentViewer'
import { ConfirmDialog, MoveDialog, NameDialog } from './ExplorerDialogs'
import { FileTypeIcon } from './FileTypeIcon'

/** Which dialog is open, and for what. */
type Pending =
  | { kind: 'new-folder'; parentId: string | null }
  | { kind: 'rename-folder'; folder: KbFolder }
  | { kind: 'move-folder'; folder: KbFolder }
  | { kind: 'delete-folder'; folder: KbFolder }
  | { kind: 'rename-document'; doc: KbDocument }
  | { kind: 'move-document'; doc: KbDocument }
  | { kind: 'delete-document'; doc: KbDocument }

const DRAG_TYPE = 'application/x-jarvis-document'

interface FileExplorerProps {
  folders: KbFolder[]
  documents: KbDocument[]
  /** The selected folder; new uploads go here. null = top level ("All documents"). */
  selectedFolderId: string | null
  onSelectFolder: (folderId: string | null) => void
}

/**
 * Folder tree with the documents inside each folder, like a lightweight file explorer.
 * Folders expand and collapse; documents can be dragged onto a folder or moved from their menu.
 */
export function FileExplorer({ folders, documents, selectedFolderId, onSelectFolder }: FileExplorerProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined)
  const [openDocId, setOpenDocId] = useState<string | null>(null)
  // Look the document up on every render so the viewer follows live status and renames.
  const openDoc = openDocId ? documents.find((d) => d.id === openDocId) : undefined

  const createFolder = useCreateFolder()
  const renameFolder = useRenameFolder()
  const moveFolder = useMoveFolder()
  const deleteFolder = useDeleteFolder()
  const renameDocument = useRenameDocument()
  const moveDocument = useMoveDocument()
  const deleteDocument = useDeleteDocument()
  const cancelProcessing = useCancelProcessing()

  const childFolders = useMemo(() => {
    const map = new Map<string | null, KbFolder[]>()
    for (const folder of [...folders].sort((a, b) => a.name.localeCompare(b.name))) {
      const list = map.get(folder.parent_id) ?? []
      list.push(folder)
      map.set(folder.parent_id, list)
    }
    return map
  }, [folders])

  const docsIn = useMemo(() => {
    const map = new Map<string | null, KbDocument[]>()
    for (const doc of [...documents].sort((a, b) => a.name.localeCompare(b.name))) {
      const list = map.get(doc.folder_id) ?? []
      list.push(doc)
      map.set(doc.folder_id, list)
    }
    return map
  }, [documents])

  /** Documents in a folder and all its subfolders. */
  const countIn = (folderId: string) => {
    const ids = folderAndDescendants(folders, folderId)
    return documents.filter((d) => d.folder_id && ids.has(d.folder_id)).length
  }

  function toggle(folderId: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      return next
    })
  }

  function select(folderId: string | null) {
    onSelectFolder(folderId)
    if (folderId) setExpanded((prev) => new Set(prev).add(folderId))
  }

  // ---- drag a document onto a folder ------------------------------------------------
  function dropProps(folderId: string | null) {
    return {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDropTarget(folderId)
      },
      onDragLeave: () => setDropTarget(undefined),
      onDrop: (event: DragEvent) => {
        const id = event.dataTransfer.getData(DRAG_TYPE)
        setDropTarget(undefined)
        if (!id) return
        event.preventDefault()
        event.stopPropagation()
        const doc = documents.find((d) => d.id === id)
        if (doc && doc.folder_id !== folderId) moveDocument.mutate({ id, folderId })
      },
    }
  }

  // ---- rows ------------------------------------------------------------------------
  function folderRow(folder: KbFolder, depth: number): ReactNode {
    const open = expanded.has(folder.id)
    const selected = selectedFolderId === folder.id
    const count = countIn(folder.id)
    const FolderIcon = open ? FolderOpen : Folder
    return (
      <li key={folder.id}>
        <div
          {...dropProps(folder.id)}
          className={cn(
            'group flex items-center gap-1 rounded-[8px] pr-1 transition-colors',
            selected ? 'bg-arc/10' : 'hover:bg-field',
            dropTarget === folder.id && 'bg-arc/15 outline-1 outline-arc outline-dashed',
          )}
          style={{ paddingLeft: `${depth * 1.1}rem` }}
        >
          <button
            type="button"
            onClick={() => toggle(folder.id)}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${folder.name}`}
            aria-expanded={open}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:text-ink"
          >
            <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => select(folder.id)}
            aria-current={selected ? 'true' : undefined}
            className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <FolderIcon className="size-[18px] shrink-0 text-amber" aria-hidden="true" />
            <span className={cn('truncate text-[14px]', selected && 'text-arc')}>{folder.name}</span>
            {count > 0 && <span className="ml-auto pl-2 text-[12px] text-muted tabular-nums">{count}</span>}
          </button>
          <RowMenu label={`Actions for folder ${folder.name}`}>
            <DropdownMenuItem onSelect={() => setPending({ kind: 'new-folder', parentId: folder.id })}>
              <FolderPlus /> New subfolder
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPending({ kind: 'rename-folder', folder })}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPending({ kind: 'move-folder', folder })}>
              <FolderInput /> Move to…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setPending({ kind: 'delete-folder', folder })}>
              <Trash2 /> Delete folder
            </DropdownMenuItem>
          </RowMenu>
        </div>
        {open && <ul>{treeLevel(folder.id, depth + 1)}</ul>}
      </li>
    )
  }

  function documentRow(doc: KbDocument, depth: number, showPath = false): ReactNode {
    const path = showPath ? folderPath(folders, doc.folder_id).join(' / ') : ''
    return (
      <li key={doc.id}>
        <div
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(DRAG_TYPE, doc.id)
            event.dataTransfer.effectAllowed = 'move'
          }}
          title={doc.status === 'failed' ? (doc.error ?? undefined) : doc.name}
          className="group flex cursor-grab items-center gap-2.5 rounded-[8px] py-1.5 pr-1 transition-colors hover:bg-field active:cursor-grabbing"
          style={{ paddingLeft: `${depth * 1.1 + 0.35}rem` }}
        >
          <FileTypeIcon ext={doc.ext} />
          <button
            type="button"
            onClick={() => setOpenDocId(doc.id)}
            aria-label={`Open ${doc.name}`}
            className="min-w-0 flex-1 text-left"
          >
            <span className="block truncate text-[14px] text-ink group-hover:text-arc">{doc.name}</span>
            <span className="block truncate text-[12px] text-muted">
              {extLabel(doc.ext)} · {formatSize(doc.size)} · {formatDate(doc.created_at)}
              {path && ` · ${path}`}
            </span>
          </button>
          <StatusBadge doc={doc} />
          <RowMenu label={`Actions for ${doc.name}`}>
            <DropdownMenuItem onSelect={() => setOpenDocId(doc.id)}>
              <Eye /> Open
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPending({ kind: 'rename-document', doc })}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPending({ kind: 'move-document', doc })}>
              <FolderInput /> Move to…
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={downloadUrl(doc.id)} download>
                <Download /> Download original
              </a>
            </DropdownMenuItem>
            {doc.status === 'processing' && (
              <DropdownMenuItem onSelect={() => cancelProcessing.mutate(doc.id)}>
                <X /> Cancel processing
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setPending({ kind: 'delete-document', doc })}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </RowMenu>
        </div>
      </li>
    )
  }

  function treeLevel(parentId: string | null, depth: number): ReactNode[] {
    return [
      ...(childFolders.get(parentId) ?? []).map((folder) => folderRow(folder, depth)),
      ...(docsIn.get(parentId) ?? []).map((doc) => documentRow(doc, depth)),
    ]
  }

  // ---- search ----------------------------------------------------------------------
  const needle = query.trim().toLowerCase()
  const results = needle
    ? documents.filter(
        (d) =>
          d.name.toLowerCase().includes(needle) ||
          folderPath(folders, d.folder_id).join(' ').toLowerCase().includes(needle),
      )
    : []

  const rootSelected = selectedFolderId === null
  const empty = !documents.length && !folders.length

  return (
    <section aria-labelledby="explorer-title" className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 id="explorer-title" className="flex items-center gap-2 font-display text-[17px] font-semibold">
          Files
          <span className="rounded-full bg-arc/12 px-2 py-px font-sans text-[12px] font-semibold text-arc tabular-nums">
            {documents.length}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => setPending({ kind: 'new-folder', parentId: selectedFolderId })}
          className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-[13px] text-ink transition-colors hover:border-muted hover:bg-field"
        >
          <FolderPlus className="size-4 text-muted" aria-hidden="true" />
          New folder
        </button>
      </div>

      <label className="mt-3 flex h-10 items-center gap-2 rounded-[10px] border border-line bg-field px-3 focus-within:border-arc">
        <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
        <span className="sr-only">Search documents</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search documents"
          className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/70 focus-visible:outline-none"
        />
      </label>

      <div className="mt-3 -mx-1 min-h-40 flex-1 overflow-y-auto px-1 pb-2">
        {needle ? (
          results.length ? (
            <ul aria-label="Search results">{results.map((doc) => documentRow(doc, 0, true))}</ul>
          ) : (
            <p className="px-2 py-8 text-center text-[14px] text-muted">No documents match “{query.trim()}”.</p>
          )
        ) : (
          <ul aria-label="Folders and documents">
            <li>
              <button
                type="button"
                {...dropProps(null)}
                onClick={() => select(null)}
                aria-current={rootSelected ? 'true' : undefined}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2.5 rounded-[8px] px-2 text-left transition-colors',
                  rootSelected ? 'bg-arc/10 text-arc' : 'hover:bg-field',
                  dropTarget === null && 'bg-arc/15 outline-1 outline-arc outline-dashed',
                )}
              >
                <Folder className="size-[18px] shrink-0 text-amber" aria-hidden="true" />
                <span className="text-[14px]">All documents</span>
                <span className="ml-auto text-[12px] text-muted tabular-nums">{documents.length}</span>
              </button>
            </li>
            {treeLevel(null, 0)}
          </ul>
        )}
        {empty && (
          <p className="px-4 py-8 text-center text-[14px] leading-relaxed text-muted">
            No documents yet. Upload a PDF, Word, PowerPoint or text file to start your knowledge base.
          </p>
        )}
      </div>

      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDocId(null)} />}

      <ExplorerDialog
        pending={pending}
        folders={folders}
        onClose={() => setPending(null)}
        actions={{
          createFolder: async (name, parentId) => {
            const folder = await createFolder.mutateAsync({ name, parentId })
            if (parentId) setExpanded((prev) => new Set(prev).add(parentId))
            onSelectFolder(folder.id)
          },
          renameFolder: (id, name) => renameFolder.mutateAsync({ id, name }),
          moveFolder: (id, parentId) => moveFolder.mutateAsync({ id, parentId }),
          deleteFolder: async (id) => {
            await deleteFolder.mutateAsync(id)
            if (selectedFolderId && folderAndDescendants(folders, id).has(selectedFolderId)) onSelectFolder(null)
          },
          renameDocument: (id, name) => renameDocument.mutateAsync({ id, name }),
          moveDocument: (id, folderId) => moveDocument.mutateAsync({ id, folderId }),
          deleteDocument: (id) => deleteDocument.mutateAsync(id),
        }}
      />
    </section>
  )
}

function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted opacity-100 transition-opacity hover:bg-panel hover:text-ink data-[state=open]:opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

function StatusBadge({ doc }: { doc: KbDocument }) {
  if (doc.status === 'processing') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber/12 px-2 py-0.5 text-[11.5px] text-amber">
        <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
        {STAGE_LABEL[doc.stage]} {Math.round(doc.progress * 100)}%
      </span>
    )
  }
  if (doc.status === 'failed') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger/12 px-2 py-0.5 text-[11.5px] text-danger">
        <CircleAlert className="size-3" aria-hidden="true" />
        Failed
      </span>
    )
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#6fdcaa]/10 px-2 py-0.5 text-[11.5px] text-[#6fdcaa]"
      title={`${doc.chunk_count} passages indexed`}
    >
      <CircleCheck className="size-3" aria-hidden="true" />
      Indexed
    </span>
  )
}

interface ExplorerActions {
  createFolder: (name: string, parentId: string | null) => Promise<unknown>
  renameFolder: (id: string, name: string) => Promise<unknown>
  moveFolder: (id: string, parentId: string | null) => Promise<unknown>
  deleteFolder: (id: string) => Promise<unknown>
  renameDocument: (id: string, name: string) => Promise<unknown>
  moveDocument: (id: string, folderId: string | null) => Promise<unknown>
  deleteDocument: (id: string) => Promise<unknown>
}

function ExplorerDialog({
  pending,
  folders,
  onClose,
  actions,
}: {
  pending: Pending | null
  folders: KbFolder[]
  onClose: () => void
  actions: ExplorerActions
}) {
  const common = { open: true, onOpenChange: (open: boolean) => !open && onClose() }
  if (!pending) return null

  switch (pending.kind) {
    case 'new-folder': {
      const parent = pending.parentId ? folders.find((f) => f.id === pending.parentId) : undefined
      return (
        <NameDialog
          {...common}
          title={parent ? `New folder in ${parent.name}` : 'New folder'}
          label="Folder name"
          actionLabel="Create"
          onSubmit={(name) => actions.createFolder(name, pending.parentId)}
        />
      )
    }
    case 'rename-folder':
      return (
        <NameDialog
          {...common}
          title="Rename folder"
          label="Folder name"
          initialValue={pending.folder.name}
          actionLabel="Rename"
          onSubmit={(name) => actions.renameFolder(pending.folder.id, name)}
        />
      )
    case 'move-folder':
      return (
        <MoveDialog
          {...common}
          title={`Move “${pending.folder.name}”`}
          folders={folders}
          currentFolderId={pending.folder.parent_id}
          excluded={folderAndDescendants(folders, pending.folder.id)}
          onSubmit={(parentId) => actions.moveFolder(pending.folder.id, parentId)}
        />
      )
    case 'delete-folder':
      return (
        <ConfirmDialog
          {...common}
          title="Delete folder?"
          description={`“${pending.folder.name}” will be removed. Its documents and subfolders move up one level; nothing inside is deleted.`}
          actionLabel="Delete folder"
          onConfirm={() => actions.deleteFolder(pending.folder.id)}
        />
      )
    case 'rename-document': {
      const { doc } = pending
      const stem = doc.name.toLowerCase().endsWith(doc.ext) ? doc.name.slice(0, -doc.ext.length) : doc.name
      return (
        <NameDialog
          {...common}
          title="Rename document"
          label={`Name (${extLabel(doc.ext)} is kept)`}
          initialValue={stem}
          actionLabel="Rename"
          onSubmit={(name) => actions.renameDocument(doc.id, name)}
        />
      )
    }
    case 'move-document':
      return (
        <MoveDialog
          {...common}
          title={`Move “${pending.doc.name}”`}
          folders={folders}
          currentFolderId={pending.doc.folder_id}
          onSubmit={(folderId) => actions.moveDocument(pending.doc.id, folderId)}
        />
      )
    case 'delete-document':
      return (
        <ConfirmDialog
          {...common}
          title="Delete document?"
          description={`“${pending.doc.name}” and everything indexed from it will be removed from the knowledge base. This can't be undone.`}
          actionLabel="Delete"
          onConfirm={() => actions.deleteDocument(pending.doc.id)}
        />
      )
  }
}
