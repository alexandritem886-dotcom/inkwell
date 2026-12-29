import { useMemo, useState } from 'react';
import { Check, Download, FileText, FileType2, Hash } from 'lucide-react';
import type { Chapter, Project } from '../types';
import { chapterWordTotal, downloadBlob, exportProjectFile, type ExportFormat } from '../lib/export';
import { formatNumber } from '../lib/text';
import { useToast } from './Toast';
import { Button, Modal, cx } from './ui';

const FORMATS: { id: ExportFormat; label: string; ext: string; blurb: string }[] = [
  { id: 'txt', label: 'Plain text', ext: '.txt', blurb: 'Universal, clean manuscript with chapter headings.' },
  { id: 'md', label: 'Markdown', ext: '.md', blurb: 'Headings, emphasis, blockquotes and lists preserved.' },
  { id: 'docx', label: 'Word document', ext: '.docx', blurb: 'Formatted manuscript with title page and styles.' },
  { id: 'pdf', label: 'PDF', ext: '.pdf', blurb: 'Typeset pages with title page and page numbers.' },
];

export function ExportDialog({
  open,
  onClose,
  project,
  chapters,
  currentChapterId,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  chapters: Chapter[];
  currentChapterId?: string;
}) {
  const { success, error: toastError } = useToast();
  const [format, setFormat] = useState<ExportFormat>('docx');
  const [scope, setScope] = useState<'all' | 'chapter'>(currentChapterId ? 'chapter' : 'all');
  const [busy, setBusy] = useState(false);

  const currentChapter = currentChapterId ? chapters.find((c) => c.id === currentChapterId) : undefined;
  const selectedChapters = useMemo(() => {
    const ordered = [...chapters].sort((a, b) => a.order - b.order);
    if (scope === 'chapter' && currentChapterId) {
      const one = ordered.filter((c) => c.id === currentChapterId);
      if (one.length) return one;
    }
    return ordered;
  }, [chapters, scope, currentChapterId]);

  const writtenCount = selectedChapters.filter((c) => c.content.trim()).length;
  const words = chapterWordTotal(selectedChapters);

  const runExport = async () => {
    setBusy(true);
    try {
      const result = await exportProjectFile(project, chapters, format, scope === 'chapter' ? currentChapterId : undefined);
      downloadBlob(result.blob, result.filename);
      success(`Exported ${result.filename}`);
      onClose();
    } catch (err) {
      console.error(err);
      toastError(err instanceof Error ? err.message : 'Export failed. Try another format.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Export manuscript"
      subtitle={`${project.title} — generated entirely in your browser.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={<Download size={16} />} loading={busy} onClick={() => void runExport()}>
            Export {FORMATS.find((f) => f.id === format)?.ext}
          </Button>
        </>
      }
    >
      <div className="export-section">
        <div className="field-label">Scope</div>
        <div className="export-scope">
          <button
            type="button"
            className={cx('export-scope-btn', scope === 'all' && 'active')}
            onClick={() => setScope('all')}
          >
            <strong>Whole manuscript</strong>
            <span>
              {formatNumber(chapters.length)} sections · {formatNumber(chapterWordTotal(chapters))} words
            </span>
          </button>
          {currentChapter ? (
            <button
              type="button"
              className={cx('export-scope-btn', scope === 'chapter' && 'active')}
              onClick={() => setScope('chapter')}
            >
              <strong>Current chapter</strong>
              <span>{currentChapter.title}</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="export-section">
        <div className="field-label">Format</div>
        <div className="export-formats">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={cx('export-format', format === f.id && 'active')}
              onClick={() => setFormat(f.id)}
            >
              <span className="export-format-icon">
                {f.id === 'txt' ? <FileText size={19} /> : f.id === 'md' ? <Hash size={19} /> : <FileType2 size={19} />}
              </span>
              <span className="export-format-text">
                <strong>
                  {f.label} <em>{f.ext}</em>
                </strong>
                <span>{f.blurb}</span>
              </span>
              {format === f.id ? <Check size={17} className="export-check" /> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="export-summary">
        <span>
          {formatNumber(writtenCount)} written {writtenCount === 1 ? 'section' : 'sections'} · {formatNumber(words)} words
        </span>
        <span className="muted">
          {format === 'pdf'
            ? 'PDF uses built-in Latin fonts; non-Latin scripts are converted where possible.'
            : format === 'docx'
              ? 'Formatting such as bold, italics, headings, quotes and lists is preserved.'
              : 'Text is exported in manuscript order with chapter titles.'}
        </span>
      </div>
    </Modal>
  );
}
