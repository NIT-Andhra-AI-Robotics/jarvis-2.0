import { useState, type FormEvent } from 'react'
import { Folder, FolderOpen } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { TextField } from '@/components/ui/TextField'
import { toFriendlyError } from '@/lib/errors'
import { cn } from '@/lib/utils'
import type { KbFolder } from '../types'

// The dialogs' contents unmount when closed, so each opening starts from fresh state.

interface BaseProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface NameDialogProps extends BaseProps {
  title: string
  label: string
  initialValue?: string
  actionLabel: string
  /** Resolves when saved; a thrown error is shown in the dialog. */
  onSubmit: (name: string) => Promise<unknown>
}

/** Asks for a name: new folder, rename folder, rename document. */
export function NameDialog({ open, onOpenChange, title, label, initialValue = '', actionLabel, onSubmit }: NameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm
          title={title}
          label={label}
          initialValue={initialValue}
          actionLabel={actionLabel}
          onSubmit={onSubmit}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function NameForm({
  title,
  label,
  initialValue,
  actionLabel,
  onSubmit,
  onDone,
}: Omit<NameDialogProps, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const [value, setValue] = useState(initialValue ?? '')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = value.trim()
    if (!name) {
      setError('Enter a name.')
      return
    }
    setSaving(true)
    try {
      await onSubmit(name)
      onDone()
    } catch (err) {
      setError(toFriendlyError(err).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{label}</DialogDescription>
      </DialogHeader>
      <TextField
        label={label}
        value={value}
        maxLength={200}
        autoComplete="off"
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the dialog exists only to type this name
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setValue(event.target.value)
          setError(undefined)
        }}
        error={error}
      />
      <DialogFooter>
        <Button type="submit" loading={saving} className="h-10 w-auto px-5">
          {actionLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

interface MoveDialogProps extends BaseProps {
  title: string
  folders: KbFolder[]
  currentFolderId: string | null
  /** Folders that can't be chosen, e.g. a folder and its own subfolders. */
  excluded?: Set<string>
  onSubmit: (folderId: string | null) => Promise<unknown>
}

/** Picks a destination folder from the whole folder tree. */
export function MoveDialog({ open, onOpenChange, title, folders, currentFolderId, excluded, onSubmit }: MoveDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <MoveForm
          title={title}
          folders={folders}
          currentFolderId={currentFolderId}
          excluded={excluded}
          onSubmit={onSubmit}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function MoveForm({
  title,
  folders,
  currentFolderId,
  excluded = new Set(),
  onSubmit,
  onDone,
}: Omit<MoveDialogProps, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const [chosen, setChosen] = useState<string | null>(currentFolderId)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  const options: { id: string | null; name: string; depth: number }[] = [{ id: null, name: 'All documents', depth: 0 }]
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of folders
      .filter((f) => f.parent_id === parentId && !excluded.has(f.id))
      .sort((a, b) => a.name.localeCompare(b.name))) {
      options.push({ id: folder.id, name: folder.name, depth })
      walk(folder.id, depth + 1)
    }
  }
  walk(null, 1)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (chosen === currentFolderId) {
      onDone()
      return
    }
    setSaving(true)
    try {
      await onSubmit(chosen)
      onDone()
    } catch (err) {
      setError(toFriendlyError(err).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Choose a folder.</DialogDescription>
      </DialogHeader>
      {error && <Alert>{error}</Alert>}
      <div role="radiogroup" aria-label="Destination folder" className="-mx-1 max-h-64 overflow-y-auto">
        {options.map((option) => {
          const selected = chosen === option.id
          const Icon = selected ? FolderOpen : Folder
          return (
            <button
              key={option.id ?? 'root'}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setChosen(option.id)}
              style={{ paddingLeft: `${0.5 + option.depth * 1}rem` }}
              className={cn(
                'flex w-full items-center gap-2 rounded-[8px] py-2 pr-2 text-left text-[14px] transition-colors',
                selected ? 'bg-arc/12 text-arc' : 'text-ink hover:bg-hull',
              )}
            >
              <Icon className={cn('size-4 shrink-0', selected ? 'text-arc' : 'text-amber')} aria-hidden="true" />
              <span className="truncate">{option.name}</span>
              {option.id === currentFolderId && <span className="ml-auto text-[12px] text-muted">current</span>}
            </button>
          )
        })}
      </div>
      <DialogFooter>
        <Button type="submit" loading={saving} className="h-10 w-auto px-5">
          Move here
        </Button>
      </DialogFooter>
    </form>
  )
}

interface ConfirmDialogProps extends BaseProps {
  title: string
  description: string
  actionLabel: string
  onConfirm: () => Promise<unknown>
}

/** Confirms a destructive action and shows the error if it fails. */
export function ConfirmDialog({ open, onOpenChange, title, description, actionLabel, onConfirm }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <ConfirmBody
          title={title}
          description={description}
          actionLabel={actionLabel}
          onConfirm={onConfirm}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function ConfirmBody({
  title,
  description,
  actionLabel,
  onConfirm,
  onDone,
}: Omit<ConfirmDialogProps, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const [error, setError] = useState<string>()
  const [working, setWorking] = useState(false)

  async function confirm() {
    setWorking(true)
    try {
      await onConfirm()
      onDone()
    } catch (err) {
      setError(toFriendlyError(err).message)
      setWorking(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {error && <Alert>{error}</Alert>}
      <DialogFooter>
        <Button variant="secondary" className="h-10 w-auto px-4" onClick={onDone}>
          Cancel
        </Button>
        <Button
          loading={working}
          onClick={() => void confirm()}
          className="h-10 w-auto bg-danger px-5 text-hull hover:bg-danger/85 disabled:bg-danger/60"
        >
          {actionLabel}
        </Button>
      </DialogFooter>
    </>
  )
}
