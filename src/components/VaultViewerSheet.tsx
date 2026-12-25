import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Link2,
  Loader2,
  PenLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getChapterById, getSubjectMeta } from '../data/ncertCatalog';
import { VAULT_RESOURCE_TAG_META, VaultResource } from '../types/models';
import { useStrike } from '../state/StrikeContext';
import { formatVaultFileSize } from '../utils/imageCompression';
import { RichMathMarkdown } from './RichMathMarkdown';

interface VaultViewerSheetProps {
  resource: VaultResource | null;
  chapterSiblings?: VaultResource[];
  onSelectResource?: (resource: VaultResource) => void;
  onEdit?: (resource: VaultResource) => void;
  onClose: () => void;
}

function getDisplayDomain(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const VaultViewerSheet: React.FC<VaultViewerSheetProps> = ({
  resource,
  chapterSiblings = [],
  onSelectResource,
  onEdit,
  onClose,
}) => {
  const {
    resolveVaultResourceBlobUrl,
    reattachVaultFile,
    deleteVaultResource,
    showToast,
  } = useStrike();

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [isLoadingBlob, setIsLoadingBlob] = useState(false);
  const [isReattaching, setIsReattaching] = useState(false);
  const [reattachError, setReattachError] = useState<string | null>(null);

  const reattachInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!resource || resource.resourceType === 'link' || resource.resourceType === 'markdown') {
      setResolvedUrl(null);
      setIsLoadingBlob(false);
      setReattachError(null);
      return;
    }

    let cancelled = false;
    let objectUrlToRevoke: string | null = null;
    setIsLoadingBlob(true);
    setReattachError(null);

    resolveVaultResourceBlobUrl(resource.id)
      .then((res) => {
        if (cancelled) {
          if (res?.isObjectUrl && typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(res.url);
          }
          return;
        }
        if (res) {
          if (res.isObjectUrl) {
            objectUrlToRevoke = res.url;
          }
          setResolvedUrl(res.url);
        } else {
          setResolvedUrl(null);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBlob(false);
      });

    return () => {
      cancelled = true;
      if (objectUrlToRevoke && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [resource, resolveVaultResourceBlobUrl]);

  if (!resource) return null;

  const chapter = getChapterById(resource.chapterId);
  const subjectMeta = getSubjectMeta(chapter?.subjectId ?? resource.subjectId);
  const tagMeta = VAULT_RESOURCE_TAG_META[resource.tag];

  const siblings =
    chapterSiblings.length > 0 ? chapterSiblings : [resource];
  const currentIdx = siblings.findIndex((r) => r.id === resource.id);
  const hasMultiple = siblings.length > 1 && currentIdx >= 0;
  const prevSibling = hasMultiple
    ? siblings[(currentIdx - 1 + siblings.length) % siblings.length]
    : null;
  const nextSibling = hasMultiple
    ? siblings[(currentIdx + 1) % siblings.length]
    : null;

  const handleOpenExternalTab = () => {
    if (!resolvedUrl) return;
    window.open(resolvedUrl, '_blank', 'noopener,noreferrer');
  };

  const handleDownload = () => {
    if (!resolvedUrl) return;
    const anchor = document.createElement('a');
    anchor.href = resolvedUrl;
    anchor.download =
      resource.fileName ||
      `${resource.title.replace(/[^a-z0-9-_]+/gi, '_')}.${
        resource.resourceType === 'pdf' ? 'pdf' : 'webp'
      }`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleCopyMarkdown = async () => {
    const content = resource.markdownContent ?? '';
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(content);
      showToast('Copied Markdown note', 'success');
    } catch {
      showToast('Could not copy Markdown to clipboard', 'error');
    }
  };

  const handleDownloadMarkdown = () => {
    const content = resource.markdownContent ?? '';
    const safeBase =
      resource.title
        .trim()
        .replace(/[^a-z0-9-_]+/gi, '_')
        .replace(/^_+|_+$/g, '') || 'vault-note';
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      showToast('Download is not supported in this browser', 'error');
      return;
    }
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = `${safeBase}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(blobUrl);
      }
    }, 1000);
  };

  const handleReattachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsReattaching(true);
    setReattachError(null);
    try {
      await reattachVaultFile(resource.id, file);
    } catch (err) {
      setReattachError(err instanceof Error ? err.message : 'Could not attach file.');
    } finally {
      setIsReattaching(false);
    }
  };

  const handleDelete = () => {
    deleteVaultResource(resource.id);
    showToast('Removed from Chapter Vault', 'info');
    if (hasMultiple && nextSibling && nextSibling.id !== resource.id && onSelectResource) {
      onSelectResource(nextSibling);
    } else {
      onClose();
    }
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-viewer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <div style={{ minWidth: 0 }}>
            <span className="page-kicker" style={{ fontSize: 11 }}>
              {subjectMeta.name}
              {chapter ? ` · Cl.${chapter.classLevel} · ${chapter.title}` : ''}
            </span>
            <h2 id="vault-viewer-title" className="sheet-title" style={{ marginTop: 2 }}>
              {resource.title}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close Vault viewer"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        {/* Metadata Badges + Sibling Flipper */}
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="row-gap" style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={`cat-pill cat-token--${tagMeta.colorToken}`}>{tagMeta.label}</span>
            <span
              className={`vault-sync-pill ${
                resource.syncState === 'cloud'
                  ? 'vault-sync-pill--cloud'
                  : 'vault-sync-pill--local'
              }`}
            >
              {resource.syncState === 'cloud' ? <Cloud size={11} /> : <HardDrive size={11} />}
              {resource.syncState === 'cloud' ? 'Cloud Synced' : 'On This Device'}
            </span>
            {resource.sizeBytes ? (
              <span className="log-meta-note">{formatVaultFileSize(resource.sizeBytes)}</span>
            ) : null}
          </div>

          {hasMultiple && onSelectResource && (
            <div className="vault-nav-bar" role="group" aria-label="Chapter Vault navigation">
              <button
                type="button"
                className="icon-btn"
                aria-label="Previous chapter item"
                onClick={() => prevSibling && onSelectResource(prevSibling)}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="log-meta-note">
                {currentIdx + 1}/{siblings.length}
              </span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Next chapter item"
                onClick={() => nextSibling && onSelectResource(nextSibling)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {/* Note Callout */}
        {resource.note && (
          <div className="ios-banner ios-banner--info" style={{ padding: '9px 12px' }}>
            <span>{resource.note}</span>
          </div>
        )}

        {/* Content Viewer Body */}
        {resource.resourceType === 'markdown' ? (
          <div className="stack-sm">
            <div className="vault-viewer-markdown">
              <RichMathMarkdown content={resource.markdownContent ?? ''} />
            </div>
            <div className="row-gap">
              <button
                type="button"
                className="btn btn--tinted btn--sm btn--full"
                onClick={() => void handleCopyMarkdown()}
              >
                <Copy size={14} />
                Copy Markdown
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm btn--full"
                onClick={handleDownloadMarkdown}
              >
                <Download size={14} />
                Download .md
              </button>
            </div>
          </div>
        ) : resource.resourceType === 'link' ? (
          <div className="study-coverage-box" style={{ gap: 12 }}>
            <div className="row-gap" style={{ gap: 10 }}>
              <span className="vault-type-badge vault-type-badge--link">
                <Link2 size={18} />
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {getDisplayDomain(resource.externalUrl)}
                </div>
                <div
                  className="field-hint"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {resource.externalUrl}
                </div>
              </div>
            </div>
            {resource.externalUrl && (
              <a
                href={resource.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn--primary btn--full"
              >
                <ExternalLink size={16} />
                Open Link
              </a>
            )}
          </div>
        ) : isLoadingBlob ? (
          <div className="study-coverage-box" style={{ alignItems: 'center', padding: '28px 16px' }}>
            <Loader2 size={22} className="spin" style={{ color: 'var(--accent-blue)' }} />
            <span className="field-hint">Loading file…</span>
          </div>
        ) : resolvedUrl ? (
          resource.resourceType === 'image' ? (
            <div className="stack-sm">
              <div className="vault-viewer-frame">
                <img
                  src={resolvedUrl}
                  alt={resource.title}
                  className="vault-viewer-image"
                />
              </div>
              <button
                type="button"
                className="btn btn--primary btn--full"
                onClick={handleOpenExternalTab}
              >
                <ExternalLink size={16} />
                Open Full Size
              </button>
            </div>
          ) : (
            <div className="stack-sm">
              <div className="vault-viewer-frame">
                <iframe
                  title={resource.title}
                  src={resolvedUrl}
                  className="vault-viewer-pdf"
                />
              </div>
              <div className="row-gap">
                <button
                  type="button"
                  className="btn btn--primary btn--full"
                  onClick={handleOpenExternalTab}
                >
                  <ExternalLink size={16} />
                  Open Full PDF
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={handleDownload}
                >
                  <Download size={16} />
                  Download PDF
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="study-coverage-box" style={{ gap: 12 }}>
            <div className="row-gap" style={{ alignItems: 'flex-start', gap: 10 }}>
              <span className="vault-type-badge vault-type-badge--pdf">
                <FileText size={18} />
              </span>
              <div className="stack-sm" style={{ gap: 4, flex: 1 }}>
                <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                  File stored on original device
                </strong>
                <span className="field-hint">
                  This PDF is stored locally on the device where you uploaded it. Attach a local
                  copy here to view it offline on this device too.
                </span>
              </div>
            </div>

            <input
              ref={reattachInputRef}
              type="file"
              accept={resource.resourceType === 'pdf' ? 'application/pdf' : 'image/*'}
              style={{ display: 'none' }}
              onChange={(e) => void handleReattachFile(e)}
            />
            <button
              type="button"
              className="btn btn--tinted btn--full"
              disabled={isReattaching}
              onClick={() => reattachInputRef.current?.click()}
            >
              {isReattaching ? (
                <>
                  <Loader2 size={15} className="spin" />
                  Attaching…
                </>
              ) : (
                <>
                  <Upload size={15} />
                  Attach PDF on This Device
                </>
              )}
            </button>
            {reattachError && (
              <div className="ios-banner ios-banner--error" role="alert">
                <span>{reattachError}</span>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions: Edit & Delete */}
        <div className="row-gap" style={{ paddingTop: 2 }}>
          {onEdit && (
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => onEdit(resource)}
            >
              <PenLine size={15} />
              Edit Details
            </button>
          )}
          <button
            type="button"
            className="btn btn--danger-soft"
            aria-label={`Delete "${resource.title}"`}
            onClick={handleDelete}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
