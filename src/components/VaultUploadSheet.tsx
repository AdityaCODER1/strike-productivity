import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Cloud,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { StudySubjectId, getChaptersForSubject } from '../data/ncertCatalog';
import {
  VAULT_RESOURCE_TAGS,
  VAULT_RESOURCE_TAG_META,
  VaultResource,
  VaultResourceTag,
} from '../types/models';
import { useStrike } from '../state/StrikeContext';
import {
  MAX_CLOUD_INLINE_BYTES,
  MAX_VAULT_PDF_BYTES,
  formatVaultFileSize,
  prepareVaultImageFile,
} from '../utils/imageCompression';
import { ChapterPickerControl } from './ChapterPickerControl';

interface VaultUploadSheetProps {
  open: boolean;
  editingResource?: VaultResource | null;
  defaultSubjectId?: StudySubjectId;
  defaultChapterId?: string;
  onClose: () => void;
  onSaved?: (resource: VaultResource) => void;
  onDeleted?: (resourceId: string) => void;
}

type UploadMode = 'file' | 'link';

function cleanTitleFromFilename(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const VaultUploadSheet: React.FC<VaultUploadSheetProps> = ({
  open,
  editingResource = null,
  defaultSubjectId = 'physics',
  defaultChapterId,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const {
    studySettings,
    addVaultFileResource,
    addVaultLinkResource,
    updateVaultResource,
    deleteVaultResource,
    showToast,
  } = useStrike();

  const isEditing = Boolean(editingResource);
  const [mode, setMode] = useState<UploadMode>('file');
  const [subjectId, setSubjectId] = useState<StudySubjectId>(defaultSubjectId);
  const [chapterId, setChapterId] = useState<string>(() => {
    if (defaultChapterId) return defaultChapterId;
    return (
      getChaptersForSubject(defaultSubjectId, {
        includeArchived: studySettings.showArchivedNcert,
      })[0]?.id ?? ''
    );
  });
  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<VaultResourceTag>('trends');
  const [note, setNote] = useState('');
  const [externalUrl, setExternalUrl] = useState('');

  // Selected file preview metadata
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedKind, setSelectedKind] = useState<'image' | 'pdf' | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewSizeBytes, setPreviewSizeBytes] = useState<number>(0);
  const [willCloudSync, setWillCloudSync] = useState<boolean>(true);
  const [isInspectingFile, setIsInspectingFile] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSelectedFile(null);
    setSelectedKind(null);
    setPreviewImageUrl(null);
    setPreviewSizeBytes(0);
    setWillCloudSync(true);
    setIsInspectingFile(false);
    setIsSaving(false);

    if (editingResource) {
      setMode(editingResource.resourceType === 'link' ? 'link' : 'file');
      setSubjectId(editingResource.subjectId);
      setChapterId(editingResource.chapterId);
      setTitle(editingResource.title);
      setTag(editingResource.tag);
      setNote(editingResource.note ?? '');
      setExternalUrl(editingResource.externalUrl ?? '');
    } else {
      setMode('file');
      const subj = defaultSubjectId;
      setSubjectId(subj);
      const fallbackChap =
        defaultChapterId ||
        getChaptersForSubject(subj, {
          includeArchived: studySettings.showArchivedNcert,
        })[0]?.id ||
        '';
      setChapterId(fallbackChap);
      setTitle('');
      setTag('trends');
      setNote('');
      setExternalUrl('');
    }
  }, [open, editingResource, defaultSubjectId, defaultChapterId, studySettings.showArchivedNcert]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    const lowerName = (file.name || '').toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImage =
      file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(lowerName);

    if (!isPdf && !isImage) {
      setErrorMsg('Please select an image (PNG, JPG, WebP) or a PDF file.');
      return;
    }
    if (file.size > MAX_VAULT_PDF_BYTES) {
      setErrorMsg('File exceeds 30 MB. Upload larger PDFs to Google Drive and save as a Cloud Link.');
      return;
    }

    setSelectedFile(file);
    setSelectedKind(isPdf ? 'pdf' : 'image');

    if (!title.trim() && file.name) {
      setTitle(cleanTitleFromFilename(file.name));
    }
    if (isPdf && tag === 'trends') {
      setTag('ncert_pdf');
    }

    if (isImage) {
      setIsInspectingFile(true);
      try {
        const prepared = await prepareVaultImageFile(file);
        setPreviewImageUrl(prepared.dataUrl);
        setPreviewSizeBytes(prepared.sizeBytes);
        setWillCloudSync(prepared.sizeBytes <= MAX_CLOUD_INLINE_BYTES);
      } catch {
        setPreviewImageUrl(null);
        setPreviewSizeBytes(file.size);
        setWillCloudSync(file.size <= MAX_CLOUD_INLINE_BYTES);
      } finally {
        setIsInspectingFile(false);
      }
    } else {
      setPreviewImageUrl(null);
      setPreviewSizeBytes(file.size);
      setWillCloudSync(file.size <= MAX_CLOUD_INLINE_BYTES);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!chapterId) {
      setErrorMsg('Select an NCERT chapter first.');
      return;
    }

    if (editingResource) {
      try {
        setIsSaving(true);
        updateVaultResource(editingResource.id, {
          title: title.trim() || editingResource.title,
          tag,
          note,
          subjectId,
          chapterId,
          ...(editingResource.resourceType === 'link' ? { externalUrl } : {}),
        });
        showToast('Vault item updated', 'success');
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not update Vault item.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (mode === 'link') {
      try {
        setIsSaving(true);
        const created = addVaultLinkResource({
          subjectId,
          chapterId,
          title,
          tag,
          note,
          externalUrl,
        });
        onSaved?.(created);
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not save link.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (!selectedFile) {
      setErrorMsg('Choose a photo or PDF file first.');
      return;
    }

    try {
      setIsSaving(true);
      const created = await addVaultFileResource({
        subjectId,
        chapterId,
        title,
        tag,
        note,
        file: selectedFile,
      });
      onSaved?.(created);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save file to Vault.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editingResource) return;
    deleteVaultResource(editingResource.id);
    showToast('Removed from Chapter Vault', 'info');
    onDeleted?.(editingResource.id);
    onClose();
  };

  const canSubmit = isEditing
    ? Boolean(title.trim() && chapterId && (editingResource?.resourceType !== 'link' || externalUrl.trim()))
    : mode === 'file'
    ? Boolean(selectedFile && chapterId && !isInspectingFile)
    : Boolean(externalUrl.trim() && chapterId);

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-upload-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-panel" onSubmit={handleSubmit}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="vault-upload-sheet-title" className="sheet-title">
            {isEditing ? 'Edit Vault Item' : 'Add to Chapter Vault'}
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Mode Segmented Toggle (Create mode only) */}
        {!isEditing && (
          <div className="ios-segmented" role="tablist" aria-label="Vault item type">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'file'}
              className={`ios-segmented-btn ${mode === 'file' ? 'ios-segmented-btn--active' : ''}`}
              onClick={() => {
                setMode('file');
                setErrorMsg(null);
              }}
            >
              Photo / PDF
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'link'}
              className={`ios-segmented-btn ${mode === 'link' ? 'ios-segmented-btn--active' : ''}`}
              onClick={() => {
                setMode('link');
                setErrorMsg(null);
              }}
            >
              Cloud Link
            </button>
          </div>
        )}

        {/* File Picker Zone (Create -> Photo / PDF) */}
        {!isEditing && mode === 'file' && (
          <div className="doubt-photo-zone">
            <input
              ref={fileInputRef}
              id="vault-file-input"
              aria-label="Choose photo or PDF file"
              type="file"
              accept="image/*,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileChange(e)}
            />
            <button
              type="button"
              className="btn btn--tinted btn--full"
              disabled={isInspectingFile || isSaving}
              onClick={() => fileInputRef.current?.click()}
            >
              {isInspectingFile ? (
                <>
                  <Loader2 size={16} className="spin" />
                  Optimizing image for crisp zoom…
                </>
              ) : (
                <>
                  <Upload size={16} />
                  {selectedFile ? 'Replace Photo or PDF' : 'Choose Photo or PDF'}
                </>
              )}
            </button>

            {selectedFile ? (
              <div className="stack-sm" style={{ paddingTop: 4 }}>
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span className="row-gap" style={{ gap: 6, fontSize: 13, color: 'var(--text-primary)' }}>
                    {selectedKind === 'pdf' ? (
                      <FileText size={14} style={{ color: 'var(--accent-coral)' }} />
                    ) : (
                      <ImageIcon size={14} style={{ color: 'var(--accent-blue)' }} />
                    )}
                    <strong style={{ wordBreak: 'break-all' }}>{selectedFile.name}</strong>
                    {previewSizeBytes > 0 && (
                      <span className="log-meta-note">({formatVaultFileSize(previewSizeBytes)})</span>
                    )}
                  </span>
                  <span
                    className={`vault-sync-pill ${
                      willCloudSync ? 'vault-sync-pill--cloud' : 'vault-sync-pill--local'
                    }`}
                  >
                    {willCloudSync ? <Cloud size={11} /> : <HardDrive size={11} />}
                    {willCloudSync ? 'Syncs across devices' : 'Saved offline on this device'}
                  </span>
                </div>

                {previewImageUrl && (
                  <div className="doubt-image-preview-wrap">
                    <img
                      src={previewImageUrl}
                      alt="Selected Vault image preview"
                      className="doubt-image-preview"
                    />
                  </div>
                )}
              </div>
            ) : (
              <span className="field-hint">
                Photos &amp; PDFs ≤ 450 KB sync across all devices automatically. Larger PDFs (up to
                30 MB) save offline on this device.
              </span>
            )}
          </div>
        )}

        {/* Cloud Link Input */}
        {((!isEditing && mode === 'link') || (isEditing && editingResource?.resourceType === 'link')) && (
          <label className="field-label">
            Link URL (Google Drive, NCERT PDF, Notes)
            <div style={{ position: 'relative' }}>
              <Link2
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-tertiary)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="vault-url-input"
                type="url"
                className="ios-input"
                style={{ paddingLeft: 36 }}
                placeholder="https://drive.google.com/file/d/…"
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                required
              />
            </div>
          </label>
        )}

        {/* Title */}
        <label className="field-label">
          Title
          <input
            id="vault-title-input"
            type="text"
            className="ios-input"
            placeholder="e.g. d-Block Oxidation States & Color Table"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        {/* Subject & Chapter Picker */}
        <div className="field-label">
          Subject &amp; NCERT Chapter
          <ChapterPickerControl
            subjectId={subjectId}
            chapterId={chapterId}
            includeArchived={studySettings.showArchivedNcert}
            allowEmpty={false}
            compact
            onChange={({ subjectId: nextSub, chapterId: nextChap }) => {
              if (nextSub) setSubjectId(nextSub);
              if (nextChap) setChapterId(nextChap);
            }}
          />
        </div>

        {/* Tag Radio Pills */}
        <div className="field-label">
          Resource Tag
          <div className="filter-strip" role="radiogroup" aria-label="Vault resource tag">
            {VAULT_RESOURCE_TAGS.map((tagKey) => {
              const meta = VAULT_RESOURCE_TAG_META[tagKey];
              const active = tag === tagKey;
              return (
                <button
                  key={tagKey}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`filter-pill ${active ? 'filter-pill--active' : ''}`}
                  onClick={() => setTag(tagKey)}
                >
                  <span
                    className={`cat-dot cat-swatch--${meta.colorToken}`}
                    style={active ? { background: '#ffffff' } : undefined}
                  />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Short Note */}
        <label className="field-label">
          Short Note / Page Reference (opt.)
          <input
            id="vault-note-input"
            type="text"
            className="ios-input"
            placeholder="e.g. Revise pages 2–3 before mock tests"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        {errorMsg && (
          <div className="ios-banner ios-banner--error" role="alert">
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="row-gap" style={{ paddingTop: 2 }}>
          <button
            id="vault-save-submit"
            type="submit"
            className="btn btn--primary btn--full"
            disabled={!canSubmit || isSaving}
          >
            {isSaving ? (
              <>
                <Loader2 size={16} className="spin" />
                Saving…
              </>
            ) : isEditing ? (
              <>
                <Save size={16} />
                Save Changes
              </>
            ) : (
              <>
                <Plus size={16} />
                Save to Vault
              </>
            )}
          </button>

          {isEditing && (
            <button
              type="button"
              className="btn btn--danger-soft"
              aria-label="Delete Vault item"
              onClick={handleDelete}
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
