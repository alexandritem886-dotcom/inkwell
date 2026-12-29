import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Download,
  Feather,
  FlaskConical,
  History,
  LayoutList,
  Menu,
  MessageSquareText,
  Palette,
  Settings,
  ShieldCheck,
  Target,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { nextTheme, resolveTheme, themeMeta } from '../lib/themes';
import type { Project } from '../types';
import { BookCover } from './BookCover';
import { Button, cx, EmptyState } from './ui';

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="INKWELL home">
      <span className="brand-mark">
        <Feather size={19} strokeWidth={2.1} />
      </span>
      <span className="brand-text">
        <span className="brand-name">INKWELL</span>
        <span className="brand-sub">Private writing studio</span>
      </span>
    </Link>
  );
}

function ThemeToggle() {
  const { settings, updateSettings } = useApp();
  const [systemDark, setSystemDark] = useState(
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  const current = themeMeta(resolveTheme(settings.theme, systemDark));
  const next = nextTheme(settings.theme, systemDark);
  const nextMeta = themeMeta(next);
  return (
    <button
      type="button"
      className="sidebar-action theme-shuffle"
      onClick={() => void updateSettings({ theme: next })}
      title={`Theme: ${current.label}. Click to shuffle to ${nextMeta.label}.`}
      aria-label={`Shuffle theme. Current: ${current.label}. Next: ${nextMeta.label}.`}
    >
      <Palette size={17} />
      <span className="theme-shuffle-label">
        {current.label}
        <i className="theme-shuffle-next">{nextMeta.label}</i>
      </span>
    </button>
  );
}

function InstallButton() {
  const { installAvailable, installApp } = useApp();
  if (!installAvailable) return null;
  return (
    <button type="button" className="sidebar-action" onClick={() => void installApp()}>
      <Download size={17} />
      <span>Install INKWELL</span>
    </button>
  );
}

const PROJECT_NAV: { to: string; label: string; icon: ReactNode; ai?: boolean }[] = [
  { to: 'write', label: 'Editor', icon: <Feather size={17} /> },
  { to: 'chat', label: 'AI Chat', icon: <MessageSquareText size={17} />, ai: true },
  { to: 'chapters', label: 'Chapters', icon: <LayoutList size={17} /> },
  { to: 'story', label: 'Story Architect', icon: <Compass size={17} /> },
  { to: 'continuity', label: 'Continuity', icon: <ShieldCheck size={17} /> },
  { to: 'lab', label: 'Story Lab', icon: <FlaskConical size={17} /> },
  { to: 'research', label: 'Research', icon: <BookOpen size={17} /> },
  { to: 'goals', label: 'Goals & Sessions', icon: <Target size={17} /> },
  { to: 'history', label: 'Revision History', icon: <History size={17} /> },
];

export function AppSidebar({ active }: { active: 'library' | 'settings' }) {
  return (
    <aside className="sidebar">
      <Brand />
      <nav className="sidebar-nav" aria-label="Primary">
        <Link to="/" className={cx('sidebar-link', active === 'library' && 'active')}>
          <BookOpen size={17} />
          <span>Library</span>
        </Link>
        <Link to="/settings" className={cx('sidebar-link', active === 'settings' && 'active')}>
          <Settings size={17} />
          <span>Settings</span>
        </Link>
      </nav>
      <div className="sidebar-foot">
        <ThemeToggle />
        <InstallButton />
        <p className="sidebar-note">Your manuscripts stay in this browser. Nothing leaves your device unless you explicitly ask a configured AI provider.</p>
      </div>
    </aside>
  );
}

export function SimpleShell({ active, children }: { active: 'library' | 'settings'; children: ReactNode }) {
  return (
    <div className="app-shell">
      <AppSidebar active={active} />
      <div className="app-main">
        <header className="mobile-topbar">
          <Brand />
          <Link to={active === 'library' ? '/settings' : '/'} className="icon-btn" aria-label={active === 'library' ? 'Settings' : 'Library'}>
            {active === 'library' ? <Settings size={19} /> : <BookOpen size={19} />}
          </Link>
        </header>
        <main className="page-wrap">{children}</main>
      </div>
    </div>
  );
}

export function useCurrentProject(): Project | undefined {
  const { projectId } = useParams();
  const { projects } = useApp();
  return projects.find((p) => p.id === projectId);
}

export function ProjectLayout() {
  const { projectId } = useParams();
  const { projects, status } = useApp();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const project = projects.find((p) => p.id === projectId);

  useEffect(() => {
    setDrawerOpen(false);
  }, [projectId]);

  if (status === 'loading') {
    return (
      <div className="full-center">
        <div className="spinner-ring" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="full-center">
        <EmptyState
          icon={<BookOpen size={26} />}
          title="Project not found"
          text="This manuscript may have been deleted, or the link is out of date."
          action={
            <Button variant="primary" onClick={() => navigate('/')}>
              Back to library
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="project-shell">
      <SidebarBody project={project} />
      <div className="project-main">
        <header className="mobile-topbar project-mobile-topbar">
          <Link to="/" className="icon-btn" aria-label="Back to library">
            <ArrowLeft size={19} />
          </Link>
          <div className="mobile-project-title">
            <BookCover title={project.title} cover={project.cover} size="xs" />
            <div>
              <strong>{project.title}</strong>
              <span>{project.type}</span>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="Open project menu" onClick={() => setDrawerOpen(true)}>
            <Menu size={20} />
          </button>
        </header>

        <ProjectTabs />

        <Outlet context={project} />

        {drawerOpen ? (
          <div className="drawer-root">
            <div className="modal-backdrop" onMouseDown={() => setDrawerOpen(false)} />
            <aside className="drawer" aria-label="Project navigation">
              <div className="drawer-head">
                <div className="project-mini">
                  <BookCover title={project.title} cover={project.cover} size="xs" />
                  <div>
                    <strong>{project.title}</strong>
                    <span>{project.type}{project.genre ? ` · ${project.genre}` : ''}</span>
                  </div>
                </div>
                <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setDrawerOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <ProjectNavLinks onNavigate={() => setDrawerOpen(false)} />
              <div className="drawer-foot">
                <Link to="/" className="sidebar-action" onClick={() => setDrawerOpen(false)}>
                  <ArrowLeft size={17} />
                  <span>Back to Library</span>
                </Link>
                <Link to="/settings" className="sidebar-action" onClick={() => setDrawerOpen(false)}>
                  <Settings size={17} />
                  <span>Settings</span>
                </Link>
                <ThemeToggle />
                <InstallButton />
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ProjectNavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="sidebar-nav project-nav" aria-label="Project sections">
      <div className="sidebar-label">Manuscript</div>
      {PROJECT_NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          className={({ isActive }) => cx('sidebar-link', item.ai && 'ai-link', isActive && 'active')}
        >
          {item.icon}
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function SidebarBody({ project }: { project: Project }) {
  return (
    <aside className="sidebar project-sidebar">
      <Brand />
      <Link to="/" className="sidebar-back">
        <ArrowLeft size={15} />
        <span>All projects</span>
      </Link>
      <div className="project-mini">
        <BookCover title={project.title} cover={project.cover} size="sm" />
        <div className="project-mini-text">
          <strong>{project.title}</strong>
          <span>{project.type}{project.genre ? ` · ${project.genre}` : ''}</span>
        </div>
      </div>
      <ProjectNavLinks />
      <div className="sidebar-foot">
        <Link to="/settings" className="sidebar-action">
          <Settings size={17} />
          <span>Settings</span>
        </Link>
        <ThemeToggle />
        <InstallButton />
      </div>
    </aside>
  );
}

function ProjectTabs() {
  return (
    <nav className="project-tabs" aria-label="Project sections">
      {PROJECT_NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => cx('project-tab', item.ai && 'ai-tab', isActive && 'active')}
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
