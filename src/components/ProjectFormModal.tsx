import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { COVER_THEMES, GENRES, PROJECT_TYPES, type CoverTheme, type Project, type ProjectType } from '../types';
import { useApp } from '../context/AppContext';
import { useToast } from './Toast';
import { BookCover } from './BookCover';
import { Button, Field, Input, Modal, Select, Textarea, cx } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
  project?: Project | null;
  onSaved?: (project: Project) => void;
}

export function ProjectFormModal({ open, onClose, project, onSaved }: Props) {
  const { createNewProject, updateProject, settings } = useApp();
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const editing = Boolean(project);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [type, setType] = useState<ProjectType>('Novel');
  const [genre, setGenre] = useState('Literary Fiction');
  const [synopsis, setSynopsis] = useState('');
  const [targetWords, setTargetWords] = useState(30000);
  const [dailyTarget, setDailyTarget] = useState(500);
  const [deadline, setDeadline] = useState('');
  const [cover, setCover] = useState<CoverTheme>('forest');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (project) {
      setTitle(project.title);
      setAuthor(project.author);
      setType(project.type);
      setGenre(project.genre || 'Other');
      setSynopsis(project.synopsis);
      setTargetWords(project.targetWords);
      setDailyTarget(project.dailyTarget);
      setDeadline(project.deadline ?? '');
      setCover(project.cover);
    } else {
      setTitle('');
      setAuthor('');
      setType('Novel');
      setGenre('Literary Fiction');
      setSynopsis('');
      setTargetWords(30000);
      setDailyTarget(settings.dailyGoalDefault || 500);
      setDeadline('');
      setCover('forest');
    }
  }, [open, project, settings.dailyGoalDefault]);

  const submit = async () => {
    if (!title.trim()) {
      toastError('Give the manuscript a title first.');
      return;
    }
    setBusy(true);
    try {
      if (project) {
        await updateProject(project.id, {
          title: title.trim(),
          author: author.trim(),
          type,
          genre,
          synopsis: synopsis.trim(),
          targetWords: Math.max(0, Number(targetWords) || 0),
          dailyTarget: Math.max(0, Number(dailyTarget) || 0),
          deadline: deadline || null,
          cover,
        });
        success('Project details updated.');
        onSaved?.(project);
        onClose();
      } else {
        const created = await createNewProject({
          title: title.trim(),
          author: author.trim(),
          type,
          genre,
          synopsis: synopsis.trim(),
          targetWords: Math.max(0, Number(targetWords) || 0),
          dailyTarget: Math.max(0, Number(dailyTarget) || 0),
          deadline: deadline || null,
          cover,
        });
        success('Manuscript created. Your first page is ready.');
        onClose();
        onSaved?.(created);
        navigate(`/project/${created.id}/write`);
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not save the project.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Project details' : 'Start a new manuscript'}
      subtitle={editing ? 'Update the cover, targets and framing of this project.' : 'Everything stays on this device. You can change any of this later.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            {editing ? 'Save details' : 'Create manuscript'}
          </Button>
        </>
      }
    >
      <div className="project-form-grid">
        <div className="project-form-fields">
          <Field label="Title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. The Salt Lantern" autoFocus />
          </Field>
          <div className="form-row">
            <Field label="Author name">
              <Input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Optional" />
            </Field>
            <Field label="Form">
              <Select value={type} onChange={(e) => setType(e.target.value as ProjectType)}>
                {PROJECT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="form-row">
            <Field label="Genre">
              <Select value={genre} onChange={(e) => setGenre(e.target.value)}>
                {GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Target word count">
              <Input
                type="number"
                min={0}
                step={1000}
                value={targetWords}
                onChange={(e) => setTargetWords(Number(e.target.value))}
              />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Daily word goal">
              <Input
                type="number"
                min={0}
                step={50}
                value={dailyTarget}
                onChange={(e) => setDailyTarget(Number(e.target.value))}
              />
            </Field>
            <Field label="Target date" hint="Optional deadline for this draft.">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
          </div>
          <Field label="Synopsis" hint="A sentence or two about the heart of the project.">
            <Textarea
              rows={3}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="What is this story about, beneath the plot?"
            />
          </Field>
          <Field label="Cover palette">
            <div className="cover-picker">
              {COVER_THEMES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx('cover-swatch', `cover-${c.id}`, cover === c.id && 'active')}
                  onClick={() => setCover(c.id)}
                  title={c.label}
                  aria-label={c.label}
                  aria-pressed={cover === c.id}
                />
              ))}
            </div>
          </Field>
        </div>
        <div className="project-form-preview">
          <span className="preview-label">Cover preview</span>
          <BookCover title={title || 'Untitled Manuscript'} author={author} cover={cover} size="lg" />
          <span className="preview-meta">
            {type}
            {genre ? ` · ${genre}` : ''}
          </span>
        </div>
      </div>
    </Modal>
  );
}
